import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fetchPublicPage, parsePtoCalendar, parsePtoResults, parseTourCalendar, rankingsFeed, sourceConfig } from './pto-import.mjs';
import { organizerPhoto, parseIronmanSchedule } from './ironman-calendar.mjs';
import { mergePtoRankings } from './public/pto-data.js';
import { withoutDemo } from './public/clean-catalog.js';
import { validateCatalog } from './public/catalog.js';
import { ptoRaceTiers, ptoTierKeys } from './public/race-tiers.js';

const sources = await sourceConfig();
const scratch = process.argv[2];
const organizerSlugs = ['im703-pucon', 'im703-nelson-mandela-bay', 'im703-oman', 'im-new-zealand', 'im703-geelong', 'im703-curitiba',
  'im703-oceanside', 'im703-vilamoura-algarve', 'im703-puerto-varas', 'im703-valencia', 'im-south-africa', 'im703-brasilia', 'im-texas', 'im703-peru'];
const organizerIds = ['im-703-pucon', 'ironman-703-nelson-mandela-bay', 'ironman-703-muscat', 'im-new-zealand', 'im-703-geelong',
  'ironman-703-curitiba', 'im-703-california', 'ironman-703-vilamoura-algarve', 'ironman-703-puerto-varas',
  'ironman-703-valencia', 'im-south-africa', 'im-703-brasilia', 'im-texas', 'im-703-peru'];
const ironman = new Map(organizerIds.map((id, index) => ['pto-' + id, organizerSlugs[index]]));
const pages = Object.fromEntries([
  ['men', sources.men], ['women', sources.women], ['calendar', sources.calendar], ['events', sources.tour],
  ['results', sources.results], ['ironman-professional', sources.ironmanProfessional],
  ...[2, 3].map(page => ['events' + page, sources.tour + '?jsf=epro-loop-builder:t100-events&pagenum=' + page]),
  ...organizerSlugs.map(slug => [slug, 'https://www.ironman.com/races/' + slug])
]);
const load = name => scratch ? readFile(join(scratch, 'tri-fantasy-pto-' + name + '.html'), 'utf8') : fetchPublicPage(pages[name]);
const [feed, stats, archive, ironmanSchedule, ...tourPages] = await Promise.all([
  rankingsFeed(sources, url => load(url === sources.men ? 'men' : 'women')),
  load('calendar').then(html => parsePtoCalendar(html, sources.calendar)),
  load('results').then(html => parsePtoResults(html, sources.results, '2026')),
  load('ironman-professional').then(html => parseIronmanSchedule(html, sources.ironmanProfessional)),
  ...['events', 'events2', 'events3'].map(name => load(name).then(html => parseTourCalendar(html, pages[name])))
]);
const ptoRaces = await Promise.all(stats.map(async race => {
  const organizer = ironman.get(race.id);
  let photo;
  if (organizer) {
    const html = await load(organizer).catch(() => '');
    photo = /property="og:image"\s+content="(https:[^"]+)"/i.exec(html)?.[1].replace(/&amp;/g, '&');
    if (photo?.includes('ironman-og.png')) photo = undefined;
  }
  const tier = race.ptoTier.toLowerCase();
  return { ...race, tier: ptoTierKeys.includes(tier) ? tier : null, ptoStatus: 'confirmed',
    calendarSource: 'pto', ...(photo ? { photo, photoSource: pages[organizer] } : {}) };
}));
const tour = tourPages.flat().map(race => ({ ...race, calendarSource: 'tour' }));
const roth = {
  id: 'organizer-challenge-roth', name: 'DATEV Challenge Roth', location: 'Roth, Germany', country: 'DE',
  date: '2027-07-04', dateLabel: '4 Jul 2027', series: 'Challenge Family', distance: 'Iron (140.6 miles)',
  tier: 'gold', ptoStatus: 'unconfirmed', source: 'https://www.challenge-roth.com/en/'
};
const sameRace = (left, right) => left.date === right.date &&
  right.name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().includes(left.name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase());
const announced = await Promise.all([...ironmanSchedule, roth].filter(race => !ptoRaces.some(confirmed => sameRace(confirmed, race)))
  .map(async ({ organizerUrl, ...race }) => {
    const photoUrl = organizerUrl ?? race.source;
    const photo = await organizerPhoto(photoUrl, url => scratch ?
      readFile(join(scratch, 'tri-fantasy-pto-' + (organizerUrl ? new URL(url).pathname.split('/').at(-1) : 'challenge-roth') + '.html'), 'utf8') : fetchPublicPage(url));
    return { ...race, calendarSource: 'organizer', ...(photo.photo ? { ...photo } : {}) };
  }));
if (stats.length < 10 || tour.length < 40) throw Error('The PTO calendar listing appears incomplete.');
const file = new URL('./public/data/game.json', import.meta.url);
const original = JSON.parse(await readFile(file, 'utf8'));
const previous = new Map(original.races.map(race => [race.id, race]));
const data = mergePtoRankings(original, feed);
const races = [...ptoRaces, ...tour, ...announced].map(race => {
  const old = previous.get(race.id);
  previous.delete(race.id);
  const { date, ...details } = race;
  const official = old?.lineupSource === 'official' && Boolean(race.tier);
  return {
    ...details, eventDate: date, resultsConfirmed: official && Boolean(old.resultsConfirmed),
    ptoStatus: old?.ptoStatus === 'confirmed' ? 'confirmed' : details.ptoStatus,
    start: official ? old.start : null, startConfirmed: official && old.startConfirmed,
    lineupSource: official ? 'official' : 'pending',
    officialStartListUrl: official ? old.officialStartListUrl : null,
    divisions: official ? old.divisions : race.divisions?.length ? race.divisions : ['m', 'w'],
    divisionsConfirmed: official || Boolean(race.divisions?.length),
    entrants: official ? old.entrants : [], results: official ? old.results : { m: [], w: [] }
  };
});
data.races = races.sort((a, b) => (a.eventDate || '9999').localeCompare(b.eventDate || '9999'));
data.rules.raceTiers = { ...ptoRaceTiers, ...data.rules.raceTiers };
data.raceArchive = archive;
data.sources = { ...data.sources, races: sources.calendar, tour: sources.tour, challenger: sources.challenger,
  positionScoring: sources.positionScoring, results: sources.results, ironmanProfessional: sources.ironmanProfessional };
data.ptoCalendarVersion = 2;
const json = JSON.stringify(validateCatalog(withoutDemo(data)));
await writeFile(file, json + '\n');
console.log(data.ptoSync.ranked + ' PTO rankings, ' + races.length + ' scheduled or announced races, ' +
  races.filter(race => race.photo).length + ' event photos, ' + new TextEncoder().encode(json).length + ' catalog bytes.');
