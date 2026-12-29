// Game-win probability for every score, from a Markov chain over hands.
//
// Each hand moves the score by one outcome: the dealing team or the other team
// scores 1, 2 or 4 points (a euchre is 2 to the defenders). The outcome odds
// depend on which team deals, and the deal alternates teams every hand, so
//
//   W(us, them, weDeal) = Σ P(outcome | weDeal) · W(next score, !weDeal)
//
// with W = 1 once we reach the winning score and 0 once they do. Scores only
// go up, so the recursion bottoms out and memoizes into a small table.

// Hand outcomes from 5,096 hands of Monte vs Monte self-play (2026-12-29):
// counts by which team scored ("dealer" = the dealing team) and how many points.
export const DEFAULT_OUTCOME_COUNTS = {
  "dealer+1": 2396, "dealer+2": 694, "dealer+4": 311,
  "other+1": 861, "other+2": 705, "other+4": 129
};

function toTransitions(counts) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return Object.entries(counts).map(([key, n]) => {
    const [side, pts] = key.split("+");
    return { dealerScores: side === "dealer", points: Number(pts), p: n / total };
  });
}

export function buildWinTable(counts = DEFAULT_OUTCOME_COUNTS, winningScore = 10) {

  const transitions = toTransitions(counts);
  const memo = new Map();

  function W(us, them, weDeal) {
    if (us >= winningScore) return 1;
    if (them >= winningScore) return 0;

    const key = `${us},${them},${weDeal ? 1 : 0}`;
    if (memo.has(key)) return memo.get(key);

    let w = 0;
    for (const t of transitions) {
      const weScore = t.dealerScores === weDeal;
      w += t.p * W(
        us + (weScore ? t.points : 0),
        them + (weScore ? 0 : t.points),
        !weDeal
      );
    }

    memo.set(key, w);
    return w;
  }

  return W;
}

const defaultTable = buildWinTable();

// What one point is worth at 0-0. Point-scaled margins (call threshold, trick
// tiebreak) convert at this fixed rate: scaling them by the local point value
// would blow them up late in the game, where a single point decides it.
export const NEUTRAL_POINT_VALUE =
  (defaultTable(1, 0, true) - defaultTable(0, 1, true)) / 2;

// Turns a hand's signed points (from our team's side: +1, +2, +4, -1, -2, -4)
// into our chance of winning the game afterwards. The next hand is dealt by
// the other team. `pointValue` converts point-scaled margins (fixed at 0-0).
export function handValuer({ score, myTeam, dealerIndex, winTable = defaultTable }) {

  const us = score?.[`team${myTeam}`] ?? 0;
  const them = score?.[`team${1 - myTeam}`] ?? 0;
  const weDealNext = dealerIndex % 2 !== myTeam;

  const cache = new Map();
  const value = signedPoints => {
    if (!cache.has(signedPoints)) {
      cache.set(signedPoints, signedPoints > 0
        ? winTable(us + signedPoints, them, weDealNext)
        : winTable(us, them - signedPoints, weDealNext));
    }
    return cache.get(signedPoints);
  };

  return { value, pointValue: NEUTRAL_POINT_VALUE };
}
