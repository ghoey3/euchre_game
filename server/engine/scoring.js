// Makers: 1 point for 3-4 tricks, 2 for all 5, 4 for all 5 alone.
// Defenders: 2 points for a euchre.
export function scoreHand(tricksWon, makerTeam, alonePlayerIndex = null) {
  const makerTricks = tricksWon[makerTeam];

  if (makerTricks < 3) return { team: 1 - makerTeam, points: 2 };
  if (makerTricks < 5) return { team: makerTeam, points: 1 };

  return { team: makerTeam, points: alonePlayerIndex !== null ? 4 : 2 };
}

// Signed points from one team's perspective (+ if they scored, - if opponents did)
export function pointsForTeam(tricksWon, makerTeam, alonePlayerIndex, team) {
  const result = scoreHand(tricksWon, makerTeam, alonePlayerIndex);
  return result.team === team ? result.points : -result.points;
}
