import { readFile, writeFile } from 'node:fs/promises';
import { fetchPublicPage, parseRankings, sourceConfig } from './pto-import.mjs';

const catalog = JSON.parse(await readFile(new URL('./public/data/game.json', import.meta.url), 'utf8'));
const output = new URL('./public/data/pto-history.json', import.meta.url);
const sources = await sourceConfig();
const known = new Map(catalog.athletes.map(athlete => [athlete.ptoId, athlete.division]));
const today = Date.parse(catalog.rankingDate);
const currentYear = catalog.rankingDate.slice(0, 4);
const archive = new Map();
const failures = [];

for (const [source, division] of [[sources.men, 'm'], [sources.women, 'w']]) {
  const html = await fetchPublicPage(source);
  const selector = /<select\b[^>]*name="set"[^>]*>([\s\S]*?)<\/select>/i.exec(html)?.[1];
  if (!selector) throw Error('The PTO ranking date selector was not found.');
  const snapshots = new Map();
  for (const [, set, label] of selector.matchAll(/<option\s+value="(\d+)"[^>]*>\s*(\d{1,2} [A-Za-z]+ \d{4})\s*<\/option>/g)) {
    const time = Date.parse(label + ' UTC');
    if (!Number.isFinite(time) || time >= today) continue;
    const date = new Date(time).toISOString().slice(0, 10);
    const bucket = date.startsWith(currentYear) ? date.slice(0, 7) : date.slice(0, 4);
    if (!snapshots.has(bucket) || date > snapshots.get(bucket).date) snapshots.set(bucket, { set, date });
  }
  const selected = [...snapshots.values()];
  for (let index = 0; index < selected.length; index += 2) {
    await Promise.all(selected.slice(index, index + 2).map(async ({ set, date }) => {
      try {
        const url = new URL(source);
        url.searchParams.set('set', set);
        const feed = parseRankings(await fetchPublicPage(url.href), division, 1);
        if (feed.rankingDate !== date) throw Error('PTO returned ' + feed.rankingDate + ' instead of the selected date.');
        const matches = feed.athletes.filter(athlete => known.get(athlete.ptoId) === division);
        if (!matches.length) return;
        const records = archive.get(date) ?? new Map();
        for (const { ptoId, rank, points } of matches) records.set(ptoId, [rank, points]);
        archive.set(date, records);
      } catch (error) {
        failures.push(division + ' ' + date + ' (' + error.message + ')');
      }
    }));
    await new Promise(resolve => setTimeout(resolve, 300));
  }
}

if (failures.length) throw Error('The previous history archive was preserved.\n' + failures.join('\n'));
if (!archive.size) throw Error('No matching historical rankings were found.');
const dates = [...archive.keys()].sort();
const athletes = {};
for (const [index, date] of dates.entries()) {
  for (const [id, values] of archive.get(date)) (athletes[id] ??= []).push([index, ...values]);
}
await writeFile(output, JSON.stringify({ dates, athletes }) + '\n');
console.log('Recorded ' + dates.length + ' official PTO snapshots for ' + Object.keys(athletes).length + ' athletes.');
