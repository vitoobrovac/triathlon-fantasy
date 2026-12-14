export function withoutDemo(data) {
  const { user, demo, leaderboard, channels, ...catalog } = data;
  return {
    ...catalog,
    athletes: data.athletes.filter(athlete => athlete.rankSource !== 'demo'),
    races: data.races.filter(race => race.calendarSource !== 'practice' && race.series !== 'Practice')
      .map(({ demoLineups, archivedDemoEntrants, ...race }) => race.lineupSource === 'official' ? race :
        { ...race, results: { m: [], w: [] } })
  };
}
