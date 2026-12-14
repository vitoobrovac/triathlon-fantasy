import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const sourceFile = new URL('./pto-sources.json', import.meta.url);
const allowed = new Set(['stats.protriathletes.org', 't100triathlon.com', 'challengefamily.com', 'www.ironman.com', 'ironman.com', 'www.nmbt.co.za', 'www.puconchile.travel', 'www.tri2b.com', 'www.challenge-roth.com']);
const months = 'January February March April May June July August September October November December'.split(' ');
const entities = { amp: '&', apos: "'", quot: '"', nbsp: ' ', trade: '™', ndash: '–', rsquo: '’', lt: '<', gt: '>' };

function plain(value = '') {
  return value.replace(/<[^>]*>/g, ' ').replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, entity) => {
    if (entity[0] !== '#') return entities[entity] ?? whole;
    const code = entity[1].toLowerCase() === 'x' ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : '';
  }).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
}

function isoDate(day, month, year) {
  return year + '-' + String(months.findIndex(item => item.toLowerCase().startsWith(month.toLowerCase())) + 1).padStart(2, '0') + '-' + day.padStart(2, '0');
}

export async function fetchPublicPage(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !allowed.has(url.hostname) || url.port || url.username || url.password) {
    throw Error('The PTO source must use an approved public HTTPS origin.');
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(12000), redirect: 'manual' });
  if (!response.ok) throw Error(url.hostname + ' returned HTTP ' + response.status + '.');
  return response.text();
}

export function parseRankings(html, division, minimumRows = 100) {
  const heading = /World Rankings\s*\((\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\)/i.exec(html);
  if (!heading) throw Error('The PTO ranking snapshot heading was not found.');
  const rows = html.split('<div class="trow">').slice(1);
  const athletes = [];
  const ids = new Set();
  for (const row of rows) {
    const start = row.indexOf('class="ranking-number"');
    const name = /<a\b[^>]*data-popinfourl="\/athlete\/([^"/]+)\/info"[^>]*>([\s\S]*?)<\/a>/i.exec(row);
    const rank = /class="ranking-number"[^>]*>\s*(\d+)/.exec(row);
    const country = /class="mr-1 flag-icon flag-icon-([a-z]{2})"/i.exec(row);
    const rating = /<div>\s*(\d+(?:\.\d+)?)\s*<\/div>\s*<div class="expand-details"\s+data-id="(\d+)"/.exec(row);
    if (start < 0 || !name || !rank || !rating) continue;
    if (ids.has(name[1])) continue;
    ids.add(name[1]);
    const change = /class="move-(up|down)">\s*(\d+)/.exec(row.slice(0, name.index));
    athletes.push({
      id: name[1], ptoId: Number(rating[2]), name: plain(name[2]), country: (country?.[1] ?? '').toUpperCase(),
      division, rank: Number(rank[1]), points: Number(rating[1]), ptoActive: true,
      rankChange: change ? Number(change[2]) * (change[1] === 'up' ? 1 : -1) : 0
    });
  }
  if (athletes.length < minimumRows || athletes.length < rows.length * 0.9) throw Error('PTO changed its ranking table format.');
  return { rankingDate: isoDate(...heading.slice(1)), athletes };
}

export function parsePtoCalendar(html, source) {
  return html.split(/<div class="event sortable-item\b/).slice(1).map(row => {
    const race = /<a href="(\/race\/([^"/]+)\/\d{4}\/results)"[^>]*>([\s\S]+?)<\/a>/.exec(row);
    const column = name => plain(new RegExp('col-' + name + ' [^>]+>([\\s\\S]*?)<\\/div>').exec(row)?.[1]);
    const detail = name => plain(new RegExp('<b>' + name + ':<\\/b>([\\s\\S]*?)<\\/p>').exec(row)?.[1]);
    const date = /^(\d{1,2}) ([A-Za-z]+) (\d{4})$/.exec(column('date'));
    if (!race || !date) throw Error('PTO changed its race calendar format.');
    return {
      id: 'pto-' + race[2], name: plain(race[3]), country: (/flag-icon-([a-z]{2})"/.exec(row)?.[1] ?? '').toUpperCase(),
      location: [detail('Location'), detail('Country')].filter(Boolean).join(', '), date: isoDate(...date.slice(1)),
      dateLabel: column('date'), series: column('brand'), distance: detail('Distance'),
      prize: column('prize'), ptoTier: column('tier'),
      divisions: [['m', 'MPRO'], ['w', 'FPRO']].filter(([, code]) => detail('Divisions').includes(code)).map(([key]) => key),
      source: new URL(race[1], source).href
    };
  });
}

export function parsePtoResults(html, source, year) {
  const races = new Map();
  for (const card of html.split('class="race-name-and-tier">').slice(1)) {
    const header = /^<a href="(\/race\/([\w-]+)\/(\d{4})\/results)"[^>]*>([\s\S]*?)<\/a><span>(Diamond|Platinum|Gold|Silver|Bronze) Tier \| ([^<]+)<\/span>[\s\S]{1,250}?(FPRO|MPRO) \| (\d{1,2}) ([A-Za-z]+)</i.exec(card);
    if (!header || header[3] !== year) continue;
    const [, href, id, , title, tier, distance, division, day, month] = header;
    const date = isoDate(day, month, year);
    const record = races.get(id) ?? {
      id, name: plain(title).replace(/^\d{4} /, ''), tier: tier.toLowerCase(), distance: plain(distance),
      date, divisions: [], source: new URL(href, source).href
    };
    const key = division === 'FPRO' ? 'w' : 'm';
    if (!record.divisions.includes(key)) record.divisions.push(key);
    if (date < record.date) record.date = date;
    races.set(id, record);
  }
  if (races.size < 100) throw Error('The PTO results archive appears incomplete.');
  return [...races.values()].sort((a, b) => b.date.localeCompare(a.date));
}

const tourCountries = {
  'New Zealand': 'NZ', Spain: 'ES', Australia: 'AU', China: 'CN', UAE: 'AE', Singapore: 'SG',
  'Saudi Arabia': 'SA', Brazil: 'BR', Uzbekistan: 'UZ', Italy: 'IT', Japan: 'JP', France: 'FR',
  Slovakia: 'SK', USA: 'US', 'South Korea': 'KR', Poland: 'PL', Mexico: 'MX', Austria: 'AT',
  Hungary: 'HU', Germany: 'DE', Canada: 'CA', UK: 'GB', 'Czech Republic': 'CZ', Chile: 'CL',
  'Hong Kong': 'HK', Qatar: 'QA'
};
const raceIdAliases = { 'gold-coast': 'gold-coast', singapore: 'singapore', 'french-riviera': 'riviera',
  'sokin-san-francisco': 'san-francisco', qatar: 'qatar-worlds' };
const slugify = input => input.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function parseTourCalendar(html, source) {
  const tags = [...html.matchAll(/<div[^>]*class="[^"]*e-loop-item[^"]*"[^>]*>/g)];
  const races = [];
  for (const [index, tag] of tags.entries()) {
    const markup = html.slice(tag.index, tags[index + 1]?.index ?? tag.index + 16000);
    const end = markup.indexOf('Distances available');
    if (end < 0) continue;
    const content = plain(markup.slice(0, end));
    const match = /^(.*?) Triathlon World Tour (?:(\d{1,2})(?:st|nd|rd|th)?(?:[-–](\d{1,2}))? ([A-Za-z]+) (2027)|Date TBC) (.+?) (T(?:100|50) (?:Championship|Challenger|Cup))$/.exec(content);
    if (!match) continue;
    const [, place, day, lastDay, month, year, rawLocation, series] = match;
    const location = rawLocation.replace('South-Korea', 'South Korea');
    const country = tourCountries[location.split(', ').at(-1)] ?? '';
    const date = day ? isoDate(day, month, year) : null;
    const slug = slugify(place);
    const special = slug === 'saudi-arabia' ? '-' + (date?.slice(5, 7) ?? 'tbc') : '';
    const id = raceIdAliases[slug] ?? 'tour-' + slugify(series) + '-' + slug + special;
    const firstCardPhoto = { 'wanaka': 'challenge-wanaka.jpg', 'gdansk': 'challenge-gdansk.jpg', xiamen: 'challenge-xiamen.jpg' }[slug];
    const photo = (firstCardPhoto && html.match(new RegExp('https://t100triathlon\\.com/wp-content/uploads/[^"\\s]+/' + firstCardPhoto.replace('.', '\\.') , 'i'))?.[0]) ??
      [...html.slice(Math.max(0, tag.index - 5500), tag.index).matchAll(
      /https:\/\/t100triathlon\.com\/wp-content\/uploads\/\d{4}\/\d{2}\/[^"' <>]+\.(?:webp|jpe?g)/gi
    )].at(-1)?.[0];
    const route = /href="(\/(?!triathlon-world-tour\/)[^"]+\/participate\/?|\/dubai\/2027-participate\/)"/.exec(markup)?.[1];
    const tier = series === 'T100 Championship' ? 'diamond' : null;
    races.push({
      id, name: (slug === 'qatar' ? place + ' T100 World Championship' : place + ' ' + series), country, location, date,
      dateLabel: day ? day + (lastDay ? '–' + lastDay : '') + ' ' + month.slice(0, 3) + ' 2027' : 'Date TBC',
      series, tier, ptoStatus: 'unconfirmed', distance: series.startsWith('T100') ? '100 km triathlon' : 'T50 series triathlon',
      source: route ? new URL(route, source).href : source, ...(photo ? { photo, photoSource: source } : {})
    });
  }
  return races;
}

export async function sourceConfig() {
  return JSON.parse(await readFile(sourceFile, 'utf8'));
}

export async function rankingsFeed({ men, women }, load = fetchPublicPage) {
  const [mens, womens] = await Promise.all([[men, 'm'], [women, 'w']].map(async ([url, division]) => parseRankings(await load(url), division)));
  if (mens.rankingDate !== womens.rankingDate) throw Error('PTO is publishing a new snapshot. Retry when both divisions show the same date.');
  return { rankingDate: mens.rankingDate, importedAt: new Date().toISOString(), sources: { men, women }, athletes: [...mens.athletes, ...womens.athletes] };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const data = await rankingsFeed(await sourceConfig());
  process.stdout.write(JSON.stringify(data));
}
