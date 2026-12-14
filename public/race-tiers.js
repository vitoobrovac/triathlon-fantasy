// Tier names, winner rewards and legacy payout settings used by the catalog.
export const ptoRaceTiers = {
  diamond: { name: 'Diamond', winner: 100, retention: 0.98, places: 15 },
  platinum: { name: 'Platinum', winner: 95, retention: 0.98, places: 12 },
  gold: { name: 'Gold', winner: 90, retention: 0.95, places: 10 },
  silver: { name: 'Silver', winner: 80, retention: 0.92, places: 8 },
  bronze: { name: 'Bronze', winner: 70, retention: 0.89, places: 6 }
};

export const ptoTierKeys = Object.keys(ptoRaceTiers);

export const fantasyRaceScoring = { retention: 0.8, finishMinimum: 1, lineupCap: 300 };
