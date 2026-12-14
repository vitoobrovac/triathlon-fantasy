import { fantasyRaceScoring } from './race-tiers.js';
export const tradeFee = 10;

export function placePayout(scoring, place) {
  if (place < 1) return 0;
  if (scoring.payouts) return scoring.payouts[place - 1] ?? 0;
  if (!scoring.winner) return 0;
  const reward = scoring.winner * scoring.retention ** (place - 1);
  return Math.max(scoring.finishMinimum, Math.ceil(Number(reward.toFixed(8))));
}

export function createGame(data, clock = Date.now) {
  const { rules } = data;
  const athletes = Object.fromEntries(data.athletes.map(athlete => [athlete.id, athlete]));
  function priceAt(rank) {
    const curve = rules.priceCurve;
    if (!curve) {
      return Math.max(rules.minimumPrice, rules.topPrice -
        rules.rankedStep * Math.min(rank - 1, rules.fullRateRanks - 1) -
        rules.tailStep * Math.max(0, rank - rules.fullRateRanks));
    }
    const next = curve.findIndex(([limit]) => rank <= limit);
    if (next === 0) return rules.topPrice;
    if (next === -1) return rules.minimumPrice;
    const [lowerRank, lowerShare] = curve[next - 1];
    const [upperRank, upperShare] = curve[next];
    const progress = (rank - lowerRank) / (upperRank - lowerRank);
    const share = lowerShare + (upperShare - lowerShare) * progress;
    return rules.minimumPrice + (rules.topPrice - rules.minimumPrice) * share;
  }
  function rankedPrice(rank, points) {
    const base = priceAt(rank);
    if ((rank === 1 && rules.priceCurve) || !data.ptoSync || !Number.isFinite(points)) return Math.round(base);
    const performance = rules.minimumPrice + (rules.topPrice - rules.minimumPrice) * Math.max(0, Math.min(1, points / 100));
    return Math.round(base * 0.95 + performance * 0.05);
  }
  const rank = (_state, athlete) => athlete.rank;
  const price = (state, athlete) => rankedPrice(rank(state, athlete), athlete.points);
  function history(state, athlete, archive = []) {
    const dated = athlete.history ?? [];
    const lastDate = dated.at(-1)?.date;
    const records = new Map(archive.filter(record => !lastDate || record.date < lastDate).map(record => [record.date, record]));
    for (const record of dated) records.set(record.date, record);
    return [...records.values()].sort((a, b) => a.date.localeCompare(b.date)).map(record => ({
      ...record, carbs: rankedPrice(record.rank, record.points ?? athlete.points)
    }));
  }
  function marketChange(state, athlete) {
    const records = history(state, athlete);
    const current = records.at(-1);
    const previous = records.at(-2);
    const places = athlete.rankChange ?? (previous ? previous.rank - current.rank : null);
    return { places, carbs: previous ? current.carbs - previous.carbs : null };
  }
  const roster = state => state.proAthleteId
    ? [...state.owned, { athleteId: state.proAthleteId, paid: 0, locked: true }]
    : state.owned;
  const owned = (state, id) => roster(state).find(item => item.athleteId === id);
  const rosterValue = state => roster(state).reduce((total, item) => total + price(state, athletes[item.athleteId]), 0);
  const totalValue = state => state.carbs + rosterValue(state);
  const day = 86400000;
  const raceState = (state, race) => {
    if (state.settlements[race.id]) return 'Final';
    if (race.archived && !race.resultsConfirmed) return 'Archived';
    if (race.calendarSource && race.calendarSource !== 'practice' &&
      (race.ptoStatus === 'unconfirmed' || !race.tier || race.lineupSource !== 'official' || !race.officialStartListUrl ||
        !race.startConfirmed || race.entrants.length === 0)) return 'Awaiting start list';
    const start = Date.parse(race.start);
    const now = clock();
    if (now >= start && race.resultsConfirmed) return 'Final';
    if (now >= start) return 'Locked';
    return now >= start - rules.raceWindowDays * day ? 'Open' : 'Upcoming';
  };
  const revealed = (state, race) => ['Locked', 'Final'].includes(raceState(state, race));
  const canSettleOfficial = (state, race) => Boolean(race.resultsConfirmed && race.lineupSource === 'official' &&
    !state.settlements[race.id] && raceState(state, race) === 'Final');
  function raceScoring(state, race) {
    const result = state.settlements[race.id];
    if (!result) return { ...fantasyRaceScoring, winner: rules.raceTiers[race.tier]?.winner ?? 0 };
    if (result.scoring) return result.scoring;
    if (result.payouts) return { payouts: result.payouts };
    const scores = result.scores ?? [];
    const original = rules.originalPayouts;
    const payouts = original && scores.some(score => score.carbs !== (rules.legacyPayouts[score.place - 1] ?? 0)) &&
      scores.every(score => score.carbs === (original[score.place - 1] ?? 0)) ? original : rules.legacyPayouts;
    return { payouts };
  }
  function scorePicks(race, ids, scoring) {
    const scores = ids.map(id => {
      const place = (race.results[athletes[id].division] ?? []).indexOf(id) + 1;
      return { id, place, carbs: placePayout(scoring, place) };
    });
    const total = scoreTotal(scores);
    if (!scoring.lineupCap || total <= scoring.lineupCap) return scores;

    // Keep every finisher's minimum and protect winner payouts when the cap allows it.
    const finishers = scores.filter(score => score.carbs > 0);
    const minimum = scoring.finishMinimum;
    const winnerExtras = finishers.reduce((sum, score) => sum + (score.place === 1 ? score.carbs - minimum : 0), 0);
    const protectWinners = finishers.length * minimum + winnerExtras <= scoring.lineupCap;
    const shares = finishers.map(score => ({
      score, floor: protectWinners && score.place === 1 ? score.carbs : minimum
    }));
    const floorTotal = shares.reduce((sum, share) => sum + share.floor, 0);
    const distributable = scoring.lineupCap - floorTotal;
    const extras = total - floorTotal;
    let remaining = distributable;
    for (const share of shares) {
      const numerator = distributable * (share.score.carbs - share.floor);
      const whole = Math.floor(numerator / extras);
      share.remainder = numerator % extras;
      share.score.carbs = share.floor + whole;
      remaining -= whole;
    }
    // Allocate whole grams left after division without depending on pick order.
    shares.sort((a, b) => b.remainder - a.remainder || a.score.place - b.score.place || a.score.id.localeCompare(b.score.id));
    for (const { score } of shares.slice(0, remaining)) score.carbs++;
    return scores;
  }
  const scoreTotal = scores => scores.reduce((sum, score) => sum + score.carbs, 0);
  function topLineups(race, lineups) {
    const scoring = raceScoring({ settlements: {} }, race);
    const entrants = new Set(race.entrants);
    const candidates = [...lineups].filter(([, picks]) => Array.isArray(picks) && picks.length &&
      new Set(picks).size === picks.length && picks.every(id => entrants.has(id) && athletes[id]) &&
      race.divisions.every(division => picks.filter(id => athletes[id].division === division).length <= rules.lineupPerDivision))
      .map(([id, picks]) => ({ id, picks, score: scoreTotal(scorePicks(race, picks, scoring)) }))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    const distinct = new Map();
    for (const entry of candidates) {
      const key = [...entry.picks].sort().join('/');
      if (!distinct.has(key)) distinct.set(key, entry);
      if (distinct.size === 3) break;
    }
    return [...distinct.values()];
  }
  function revealedPicks(state, race, managerIds) {
    if (!revealed(state, race)) return [];
    return managerIds.map(id => ({
      id,
      picks: id === state.id ? lineup(state, race).athleteIds : (state.revealedLineups?.[race.id]?.[id] ?? [])
    }));
  }
  const rental = (state, race, athlete) => {
    const field = race.entrants.map(id => athletes[id]).filter(item => item.division === athlete.division);
    const ptoRank = rank(state, athlete);
    const fieldRank = field.filter(item => rank(state, item) < ptoRank).length;
    const winner = rules.raceTiers[race.tier]?.winner ?? 70;
    return Math.max(7, Math.round(winner * (0.46 * 0.64 ** fieldRank + 0.27 * 0.91 ** (ptoRank - 1))));
  };
  const lineup = (state, race) => state.lineups[race.id] ?? { athleteIds: [], rentalCost: 0, fees: {} };
  function athleteStats(state, id) {
    const position = owned(state, id);
    const tradeChange = position && !position.locked ? price(state, athletes[id]) - position.paid : null;
    const raceEarned = Object.values(state.settlements).flatMap(result => result?.scores ?? [])
      .filter(score => score.id === id).reduce((total, score) => total + score.carbs, 0);
    const rentalSpent = data.races.filter(race => revealed(state, race))
      .reduce((total, race) => total + (lineup(state, race).fees?.[id] ?? 0), 0);
    return { tradeChange, raceEarned, rentalSpent, net: (tradeChange ?? 0) + raceEarned - rentalSpent };
  }
  const allRentalLineup = (race, entry) =>
    entry.athleteIds.length === race.divisions.length * rules.lineupPerDivision &&
    entry.athleteIds.every(id => entry.fees?.[id] > 0);
  const quote = (state, race, ids) => {
    const previous = lineup(state, race);
    const fees = Object.fromEntries(ids.filter(id => !owned(state, id)).map(id => [
      id, previous.fees?.[id] ?? rental(state, race, athletes[id])
    ]));
    return { athleteIds: ids, fees, rentalCost: Object.values(fees).reduce((sum, fee) => sum + fee, 0) };
  };
  function trade(state, id, type) {
    const athlete = athletes[id];
    if (!athlete) throw Error('Athlete unavailable.');
    const cost = price(state, athlete);
    if (type === 'buy') {
      if (owned(state, id)) throw Error('This athlete is already on your team.');
      const count = state.owned.filter(item => athletes[item.athleteId].division === athlete.division).length;
      if (count >= rules.rosterPerDivision) throw Error('Your roster is full in this division.');
      if (state.carbs < cost + tradeFee) throw Error('Your available carbs do not cover the athlete and the trade fee.');
      state.carbs -= cost + tradeFee;
      state.owned.push({ athleteId: id, paid: cost + tradeFee });
      state.signings = [...new Set([...(state.signings ?? []), id])];
      releaseOpenRental(state, id);
    } else {
      if (!owned(state, id)) throw Error('This athlete is already off your team.');
      if (owned(state, id).locked) throw Error('Your verified pro spot stays with your team.');
      if (data.races.some(race => !race.archived && !revealed(state, race) && lineup(state, race).athleteIds.includes(id))) {
        throw Error('Remove this athlete from their active lineup before selling.');
      }
      if (state.carbs + cost < tradeFee) throw Error('Your available carbs do not cover the trade fee.');
      state.carbs += cost - tradeFee;
      state.owned = state.owned.filter(item => item.athleteId !== id);
    }
    return type === 'buy' ? cost + tradeFee : cost - tradeFee;
  }
  function releaseOpenRental(state, id) {
    for (const [raceId, entry] of Object.entries(state.lineups)) {
      const race = data.races.find(item => item.id === raceId);
      const fee = entry.fees?.[id];
      if (fee && race && raceState(state, race) === 'Open') {
        state.carbs += fee;
        entry.rentalCost -= fee;
        delete entry.fees[id];
      }
    }
  }
  function saveLineup(state, race, ids) {
    if (raceState(state, race) !== 'Open') throw Error('This lineup is locked.');
    if (new Set(ids).size !== ids.length || ids.some(id => !race.entrants.includes(id) || !race.divisions.includes(athletes[id]?.division))) {
      throw Error('Choose unique athletes from the race start list.');
    }
    if (race.divisions.some(division => ids.filter(id => athletes[id].division === division).length > rules.lineupPerDivision)) {
      throw Error('Choose up to ' + rules.lineupPerDivision + ' athletes per division.');
    }
    const next = quote(state, race, ids);
    const delta = next.rentalCost - lineup(state, race).rentalCost;
    if (state.carbs < delta) throw Error('Your available carbs are too low for these rentals.');
    state.carbs -= delta;
    state.lineups[race.id] = next;
    return delta;
  }
  function settle(state, race) {
    if (state.settlements[race.id]) throw Error('This race has already paid out.');
    if (!revealed(state, race)) throw Error('Start the race before scoring it.');
    if (race.calendarSource && race.calendarSource !== 'practice' && !canSettleOfficial(state, race)) {
      throw Error('Publish the verified race results before scoring this race.');
    }
    const entry = lineup(state, race);
    const scoring = raceScoring(state, race);
    const scores = scorePicks(race, entry.athleteIds, scoring);
    const total = scoreTotal(scores);
    state.carbs += total;
    state.settlements[race.id] = { total, scores, rentalCost: entry.rentalCost, rentalOnly: allRentalLineup(race, entry), scoring };
    return total;
  }
  return {
    athletes, priceAt, price, rank, history, marketChange, roster, owned, rosterValue, totalValue, athleteStats,
    raceState, revealed, raceScoring, revealedPicks, topLineups, rental, lineup,
    quote, trade, saveLineup, settle, canSettleOfficial, allRentalLineup
  };
}
