const startList = 'https://t100triathlon.com/media-releases/singapore-t100-triathlon-showdown-wilde-leads-high-calibre-mens-start-list/';
export const singaporeResultsUrl = 'https://stats.protriathletes.org/race/singapore-t100/2026/results';
export const singaporeReplayId = 'replay-singapore-t100-2026';
export const singaporeFinishers = [
  'hayden-wilde', 'samuel-dickinson', 'mika-noodt', 'menno-koolhaas', 'matthew-hauser',
  'jake-birtwhistle', 'youri-keulen', 'mathis-margirier', 'gregor-payet', 'kurt-mcdonald',
  'henri-schoeman', 'jannik-schaufler', 'kyle-smith', 'willhelm-hirsch', 'henry-rappo',
  'dylan-magnien', 'henrik-goesch'
];

export function singaporeReplay(start) {
  const date = start.slice(0, 10);
  return {
    id: singaporeReplayId, name: 'Singapore T100 · 2026 replay', location: 'Singapore', country: 'SG',
    dateLabel: date + ' · Replay', eventDate: date, start, series: 'T100',
    tier: 'diamond', distance: '100 km triathlon', calendarSource: 'organizer', replay: true,
    source: startList, officialStartListUrl: startList, startConfirmed: true, ptoStatus: 'confirmed',
    lineupSource: 'official', divisions: ['m'], divisionsConfirmed: true,
    entrants: [...singaporeFinishers, 'jonas-schomburg', 'pieter-heemeryck'],
    results: { m: [], w: [] }, resultsConfirmed: false
  };
}
