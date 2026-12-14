import { encodeCatalog } from './catalog-storage.js';
import { ptoTierKeys } from './race-tiers.js';

const idPattern = /^[\p{L}0-9][\p{L}0-9-]{0,69}$/u;
const countryPattern = /^(?:[A-Z]{2})?$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const startPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/;
const divisions = ['m', 'w'];
const positiveInt = value => Number.isSafeInteger(value) && value > 0;
const nonnegativeInt = value => Number.isSafeInteger(value) && value >= 0;
const isDate = value => datePattern.test(value) && Number.isFinite(Date.parse(value));
const textField = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;

function requireValue(condition, description) {
  if (!condition) throw Error(description);
}

function indexUnique(items, label) {
  requireValue(Array.isArray(items) && items.length, 'Add at least one ' + label + '.');
  const index = new Map();
  for (const item of items) {
    requireValue(item && typeof item.id === 'string' && idPattern.test(item.id) &&
      !Object.hasOwn(Object.prototype, item.id) && !index.has(item.id), 'Use unique IDs with letters, numbers, or hyphens for ' + label + 's.');
    index.set(item.id, item);
  }
  return index;
}

export function validateCatalog(data, previous) {
  requireValue(data && typeof data === 'object' && !Array.isArray(data), 'The catalog must be a JSON object.');
  const raw = JSON.stringify(data);
  requireValue(new TextEncoder().encode(encodeCatalog(data)).length <= 300000, 'The compact catalog must be smaller than 300 KB.');
  requireValue(!/[<>]/.test(raw), 'Catalog text cannot include angle brackets.');
  requireValue(isDate(data.rankingDate), 'Enter a ranking snapshot date in YYYY-MM-DD format.');
  requireValue(data.sources && Object.values(data.sources).every(source => typeof source === 'string' && /^https:\/\/[a-z\d.-]+(?=[:/]|$)[^"'\s]*$/i.test(source)),
    'Source links must use HTTPS and cannot include spaces or quotation marks.');

  const rules = data.rules;
  for (const key of ['startingCarbs', 'rosterPerDivision', 'lineupPerDivision', 'raceWindowDays', 'topPrice', 'rankedStep', 'fullRateRanks', 'tailStep', 'minimumPrice', 'codeMinutes']) {
    requireValue(positiveInt(rules?.[key]) && rules[key] <= 1000000, 'Enter a positive number for rules.' + key + '.');
  }
  requireValue(rules.rosterPerDivision <= 20 && rules.lineupPerDivision <= 15 && rules.raceWindowDays <= 30 &&
    rules.minimumPrice <= rules.topPrice, 'Check the roster, lineup, race window, and price limits.');
  const curve = rules.priceCurve;
  if (curve !== undefined || data.marketPricingVersion >= 1) {
    requireValue(Array.isArray(curve) && curve.length >= 2 &&
      curve.every((point, index) => Array.isArray(point) && point.length === 2 &&
        positiveInt(point[0]) && Number.isFinite(point[1]) && point[1] >= 0 && point[1] <= 1 &&
        (index === 0 || (point[0] > curve[index - 1][0] && point[1] <= curve[index - 1][1]))) &&
      curve[0][0] === 1 && curve[0][1] === 1 && curve.at(-1)[1] === 0,
    'Use a price curve that starts at rank 1 with a share of 1, then decreases to a share of 0 as ranks increase.');
  }
  requireValue(Array.isArray(rules.legacyPayouts) && rules.legacyPayouts.length && rules.legacyPayouts.every(nonnegativeInt),
    'Keep the legacy payout schedule for saved races.');
  for (const key of ['championship', 'major', 'regional', ...(data.ptoCalendarVersion >= 2 ? ptoTierKeys : [])]) {
    const tier = rules.raceTiers?.[key];
    requireValue(tier && textField(tier.name, 50) && positiveInt(tier.winner) && tier.winner <= 100000 &&
      positiveInt(tier.places) && tier.places <= 50 && typeof tier.retention === 'number' && tier.retention > 0 && tier.retention <= 1,
      'Check the payout settings for ' + key + '.');
  }

  const athletes = indexUnique(data.athletes, 'athlete');
  for (const athlete of athletes.values()) {
    requireValue(textField(athlete.name, 100) && countryPattern.test(athlete.country) &&
      divisions.includes(athlete.division) && positiveInt(athlete.rank), 'Check athlete details for ' + athlete.id + '.');
    requireValue(Array.isArray(athlete.history) && athlete.history.length >= 1 &&
      athlete.history.every((point, index, history) => point && isDate(point.date) && positiveInt(point.rank) &&
        (index === 0 || point.date > history[index - 1].date)) && athlete.history.at(-1).rank === athlete.rank,
      'Check the ordered ranking history and current rank for ' + athlete.id + '.');
  }
  const races = indexUnique(data.races, 'race');
  for (const race of races.values()) {
    const pending = ['pto', 'tour', 'organizer'].includes(race.calendarSource) && race.lineupSource !== 'official';
    const validTier = Boolean(rules.raceTiers[race.tier]) || (pending && race.tier === null);
    requireValue(textField(race.name, 100) && textField(race.location, 100) && textField(race.dateLabel, 45) &&
      textField(race.series, 40) && countryPattern.test(race.country) && validTier &&
      (!race.ptoStatus || ['confirmed', 'unconfirmed'].includes(race.ptoStatus)) &&
      ((pending && race.start === null) || (startPattern.test(race.start) && Number.isFinite(Date.parse(race.start)))) &&
      (!race.image || /^\/[a-zA-Z0-9/_-]+\.(?:png|webp|jpg)$/.test(race.image)) &&
      [race.source, race.photo, race.photoSource, race.officialStartListUrl].every(url =>
        !url || (typeof url === 'string' && /^https:\/\/[a-z\d.-]+(?=[:/]|$)[^"'\s]*$/i.test(url))),
      'Check race details for ' + race.id + '.');
    requireValue(Array.isArray(race.divisions) && race.divisions.length > 0 &&
      new Set(race.divisions).size === race.divisions.length && race.divisions.every(key => divisions.includes(key)),
      'Choose valid divisions for ' + race.id + '.');
    requireValue(race.visibleOnCalendar === undefined || typeof race.visibleOnCalendar === 'boolean',
      'Choose whether to show ' + race.id + ' in the calendar.');
    requireValue(race.archived === undefined || typeof race.archived === 'boolean',
      'Check the archive setting for ' + race.id + '.');
    requireValue(Array.isArray(race.entrants) && new Set(race.entrants).size === race.entrants.length &&
      race.entrants.every(id => race.divisions.includes(athletes.get(id)?.division)), 'Check the start list for ' + race.id + '.');
    const resultEntrants = pending ? [] : race.entrants;
    requireValue(race.results && race.divisions.every(division => {
      const results = race.results[division];
      return Array.isArray(results) && new Set(results).size === results.length &&
        results.every(id => resultEntrants.includes(id) && athletes.get(id)?.division === division);
    }), 'Check the results for ' + race.id + '.');
    requireValue(!race.resultsConfirmed || (race.lineupSource === 'official' && race.ptoStatus === 'confirmed' &&
      race.divisions.every(division => race.results[division].length > 0) &&
      divisions.filter(division => !race.divisions.includes(division)).every(division => !race.results[division]?.length)),
    'Add official finishers for each published pro division before confirming results for ' + race.id + '.');
    requireValue(race.topPicks === undefined || (race.resultsConfirmed && Array.isArray(race.topPicks) &&
      race.topPicks.length <= 3 && race.topPicks.every(entry => entry && typeof entry.id === 'string' &&
        /^[\w-]{1,128}$/.test(entry.id) && nonnegativeInt(entry.score) && Array.isArray(entry.picks) &&
        entry.picks.length > 0 && entry.picks.every(id => race.entrants.includes(id)))),
    'Check the published lineups for ' + race.id + '.');
  }
  if (data.raceArchive) {
    const archive = indexUnique(data.raceArchive, 'archived race');
    requireValue([...archive.values()].every(race => textField(race.name, 120) && isDate(race.date) &&
      ptoTierKeys.includes(race.tier) && /^https:\/\/stats\.protriathletes\.org\/race\/[\w-]+\/\d{4}\/results$/.test(race.source) &&
      Array.isArray(race.divisions) && race.divisions.length > 0 && race.divisions.every(key => divisions.includes(key))),
    'Check the archived race dates, divisions, tiers and results links.');
  }

  const missions = indexUnique(data.missions, 'mission');
  requireValue([...missions.values()].every(mission => textField(mission.name, 80) && textField(mission.description, 350) &&
    textField(mission.symbol, 12) && Array.isArray(mission.targets) && mission.targets.length === 3 &&
    mission.targets.every((value, i) => positiveInt(value) && (i === 0 || value > mission.targets[i - 1])) &&
    Array.isArray(mission.rewards) && mission.rewards.length === 3 && mission.rewards.every(nonnegativeInt)), 'Check mission thresholds and rewards.');
  if (previous) {
    for (const [collection, index] of [['athletes', athletes], ['races', races], ['missions', missions]]) {
      requireValue(previous[collection].every(item => index.has(item.id)), 'Keep existing ' + collection + ' IDs for saved teams.');
    }
  }
  return data;
}

