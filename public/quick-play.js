const day = 86400000;
export const quickDraftKey = 'triathlon-fantasy-quick-picks-v1';

export function raceIsListed(race) {
  return !race.archived && race.calendarSource !== 'practice' && (race.visibleOnCalendar ?? !race.replay);
}

function monday(date) {
  return new Date(+date - ((date.getUTCDay() + 6) % 7) * day).toISOString().slice(0, 10);
}

export function thisWeekRaces(races, now = new Date()) {
  const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const start = monday(today);
  const end = new Date(Date.parse(start) + 7 * day).toISOString().slice(0, 10);
  const dateOf = race => race.eventDate || race.start?.slice(0, 10) || '';
  return races.filter(race => raceIsListed(race) && dateOf(race) >= start && dateOf(race) < end)
    .sort((a, b) => dateOf(a).localeCompare(dateOf(b)) || a.name.localeCompare(b.name));
}
