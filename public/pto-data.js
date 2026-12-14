function identity(athlete) {
  return athlete.division + ':' + athlete.name.toLowerCase().normalize('NFD')
    .replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/ß/g, 'ss').replace(/[^a-z]/g, '');
}

export function mergePtoRankings(catalog, feed) {
  const { rankingDate, athletes } = feed;
  for (const division of ['m', 'w']) {
    if (athletes.filter(athlete => athlete.division === division).length < 100) {
      throw Error('PTO returned an incomplete ranking. The current catalog was preserved.');
    }
  }
  if (catalog.ptoSync && rankingDate < catalog.rankingDate) {
    throw Error('PTO returned an older ranking than the current catalog.');
  }
  const previous = new Map(catalog.athletes.map(athlete => [athlete.id, athlete]));
  const byFeedId = new Map(catalog.athletes.filter(athlete => athlete.ptoId).map(athlete => [athlete.ptoId, athlete]));
  const byName = new Map(catalog.athletes.filter(athlete => athlete.rankSource === 'pto').map(athlete => [identity(athlete), athlete]));
  const updated = new Set();
  for (const athlete of athletes) {
    const sameSlug = previous.get(athlete.id);
    const existing = byFeedId.get(athlete.ptoId) ?? (sameSlug?.division === athlete.division ? sameSlug : byName.get(identity(athlete)));
    const id = existing?.id ?? (sameSlug ? athlete.id + '-' + athlete.division : athlete.id);
    const limit = athlete.rank <= 100 ? 8 : 2;
    const history = (existing?.history ?? []).filter(point => point.date < rankingDate && Number.isFinite(point.points)).slice(1 - limit);
    history.push({ date: rankingDate, rank: athlete.rank, points: athlete.points });
    previous.set(id, { ...existing, ...athlete, id, rankSource: 'pto', history });
    updated.add(id);
  }
  for (const [id, athlete] of previous) {
    if (!updated.has(id) && athlete.ptoId) previous.set(id, { ...athlete, ptoActive: false });
  }
  return {
    ...catalog, rankingDate,
    sources: { ...catalog.sources, men: feed.sources.men, women: feed.sources.women },
    ptoSync: { importedAt: feed.importedAt, ranked: athletes.length },
    athletes: [...previous.values()]
  };
}

export function mergeBundledPto(saved, bundled) {
  if ((saved.marketPricingVersion ?? 0) < (bundled.marketPricingVersion ?? 0)) {
    saved = {
      ...saved,
      marketPricingVersion: bundled.marketPricingVersion,
      rules: {
        ...saved.rules,
        minimumPrice: Math.min(saved.rules.topPrice, Math.max(saved.rules.minimumPrice, bundled.rules.minimumPrice)),
        priceCurve: bundled.rules.priceCurve
      }
    };
  }
  if ((saved.missionDifficultyVersion ?? 0) < (bundled.missionDifficultyVersion ?? 0)) {
    const updated = new Map(bundled.missions.map(mission => [mission.id, mission]));
    saved = { ...saved, missionDifficultyVersion: bundled.missionDifficultyVersion,
      missions: saved.missions.map(mission => updated.get(mission.id) ?? mission) };
  }
  if (!bundled.ptoSync || saved.ptoCalendarVersion >= bundled.ptoCalendarVersion) {
    const savedIds = new Set(saved.races.map(race => race.id));
    const addedPractice = bundled.races.filter(race => race.calendarSource === 'practice' && !savedIds.has(race.id));
    return addedPractice.length ? { ...saved, races: [...saved.races, ...addedPractice] } : saved;
  }
  const upgradesTiers = bundled.ptoCalendarVersion >= 2 && !(saved.ptoCalendarVersion >= 2);
  const oldRaces = new Map(saved.races.map(race => [race.id, race]));
  const races = bundled.races.map(race => {
    const old = oldRaces.get(race.id);
    oldRaces.delete(race.id);
    if (!old || race.calendarSource === 'practice') return old ?? race;
    const tier = upgradesTiers ? race.tier : old.tier;
    if (old.lineupSource === 'official' && tier) return { ...race, ...old, tier, ptoStatus: old.ptoStatus ?? race.ptoStatus };
    return { ...race, tier, results: old.results, archived: old.archived ?? false,
      ...(old.visibleOnCalendar === undefined ? {} : { visibleOnCalendar: old.visibleOnCalendar }),
      archivedDemoEntrants: [...new Set([...(race.archivedDemoEntrants ?? []), ...Object.values(old.results).flat()])],
      ...(!race.photo && old.photo ? { photo: old.photo } : {}) };
  });
  const latest = saved.ptoSync && saved.rankingDate >= bundled.rankingDate ? saved : mergePtoRankings(saved, {
    rankingDate: bundled.rankingDate,
    importedAt: bundled.ptoSync.importedAt,
    athletes: bundled.athletes.filter(athlete => athlete.ptoId && athlete.ptoActive),
    sources: bundled.sources
  });
  return {
    ...latest,
    rules: { ...latest.rules, raceTiers: { ...bundled.rules.raceTiers, ...latest.rules.raceTiers } },
    raceArchive: bundled.raceArchive ?? latest.raceArchive,
    sources: { ...bundled.sources, ...latest.sources, races: bundled.sources.races },
    ptoCalendarVersion: bundled.ptoCalendarVersion,
    races: [...races, ...oldRaces.values()]
  };
}
