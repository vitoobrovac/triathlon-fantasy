// Compact the repeated ranking keys so the catalog fits in the existing Firestore document.
export function encodeCatalog(data) {
  if (!data.ptoSync) return JSON.stringify(data);
  return JSON.stringify({
    ...data,
    athleteEncoding: 'pto-columns-v1',
    athletes: data.athletes.map(athlete => {
      if (!athlete.ptoId) return athlete;
      const { id, ptoId, name, country, division, rank, points, rankChange, ptoActive, history, rankSource, ...extra } = athlete;
      return [id, ptoId, name, country, division, rank, points, rankChange, ptoActive,
        history.map(({ date, rank, points }) => [date, rank, points]), ...(Object.keys(extra).length ? [extra] : [])];
    })
  });
}

export function decodeCatalog(json) {
  const { athleteEncoding, ...data } = JSON.parse(json);
  if (athleteEncoding !== 'pto-columns-v1') return data;
  return {
    ...data,
    athletes: data.athletes.map(athlete => {
      if (!Array.isArray(athlete)) return athlete;
      const [id, ptoId, name, country, division, rank, points, rankChange, ptoActive, history, extra] = athlete;
      return { ...extra, id, ptoId, name, country, division, rank, points, rankChange, ptoActive, rankSource: 'pto',
        history: history.map(([date, rank, points]) => ({ date, rank, points })) };
    })
  };
}
