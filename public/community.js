import { proRoom } from './cloud-community.js';

export function createCommunity(data, game) {
  const groups = state => state.groups ?? [proRoom];
  const group = (state, id) => groups(state).find(item => item.id === id);
  const member = (state, room) => Boolean(room?.memberIds?.includes(state.id));
  const owner = (state, room) => room?.owner === state.id;
  const readable = (state, room) => room?.access === 'pros' || member(state, room);
  const writable = (state, room) => room?.access === 'pros' ? Boolean(state.proAthleteId) : member(state, room);
  const manager = (state, id) => id === state.id ? state.name : state.players?.find(item => item.id === id)?.name ?? 'Player';
  function preview(state, race, body) {
    const id = state.proAthleteId;
    body = body.trim();
    if (!id || !race.entrants.includes(id) || game.revealed(state, race)) throw Error('Only verified starters can post previews before their race begins.');
    if (!body || body.length > 400) throw Error('Enter a race preview up to 400 characters.');
    state.raceNotes = { ...state.raceNotes, [race.id]: { athleteId: id, raceId: race.id, body } };
  }
  const notes = state => Object.values(state.raceNotes ?? {}).reduce((map, note) => {
    map.set(note.athleteId + '/' + note.raceId, note);
    return map;
  }, new Map()).values();
  function messages(state, room) {
    if (!readable(state, room)) return [];
    const previews = room.access === 'pros' ? [...notes(state)]
      .filter(note => game.rank(state, game.athletes[note.athleteId]) <= 100)
      .map(note => ({ ...note, time: 'Race preview', preview: true })) : [];
    return [...room.messages, ...previews];
  }
  return { groups, group, member, owner, readable, writable, manager, preview, notes, messages };
}

export function createMissions(data, game, community) {
  function metrics(state) {
    const owned = state.owned.map(item => game.athletes[item.athleteId]);
    const lineups = data.races.map(race => ({ race, entry: game.lineup(state, race) })).filter(({ entry }) => entry.athleteIds.length);
    const locked = lineups.filter(({ race }) => game.revealed(state, race));
    const scored = Object.values(state.settlements).filter(result => result.scores.length);
    const scores = scored.flatMap(result => result.scores);
    return {
      roster: owned.length,
      men: owned.filter(item => item.division === 'm').length,
      women: owned.filter(item => item.division === 'w').length,
      valuePicks: owned.filter(item => game.rank(state, item) > 100).length,
      elite: owned.filter(item => game.rank(state, item) <= 10).length,
      value: game.totalValue(state),
      trades: state.signings?.length ?? 0,
      lineups: lineups.length,
      fullLines: locked.filter(({ race, entry }) => entry.athleteIds.length === race.divisions.length * data.rules.lineupPerDivision).length,
      rentalOnly: data.races.filter(race => {
        const result = state.settlements[race.id];
        return result && (result.rentalOnly ?? game.allRentalLineup(race, game.lineup(state, race)));
      }).length,
      scored: scored.length,
      wins: scores.filter(score => score.place === 1).length,
      podiums: scores.filter(score => score.place > 0 && score.place <= 3).length,
      earned: scored.reduce((sum, result) => sum + result.total, 0),
      groups: community.groups(state).filter(room => community.member(state, room)).length,
      shared: new Set(state.posts.filter(post => post.picks).map(post => post.raceId)).size,
      countries: new Set(owned.map(item => item.country)).size,
      ready: Math.max(0, ...lineups.map(({ entry }) => entry.athleteIds.filter(id => game.owned(state, id)).length))
    };
  }
  function remember(state) {
    const previous = state.missionProgress ?? {};
    state.missionProgress = Object.fromEntries(Object.entries(metrics(state)).map(([id, value]) => [id, Math.max(value, previous[id] ?? 0)]));
  }
  function progress(state) {
    const current = metrics(state);
    return data.missions.map(mission => {
      const value = Math.max(current[mission.id], state.missionProgress?.[mission.id] ?? 0);
      const claimed = state.missionClaims?.[mission.id] ?? 0;
      const stars = Math.max(claimed, mission.targets.filter(target => value >= target).length);
      return { ...mission, value, stars, claimed, target: mission.targets[Math.min(stars, 2)] };
    });
  }
  function claim(state, id) {
    const mission = progress(state).find(item => item.id === id);
    if (!mission || mission.stars <= mission.claimed) throw Error('There are no new rewards to claim here.');
    const reward = mission.rewards.slice(mission.claimed, mission.stars).reduce((sum, amount) => sum + amount, 0);
    state.missionClaims = { ...state.missionClaims, [id]: mission.stars };
    state.carbs += reward;
    return reward;
  }
  return { remember, progress, claim };
}
