import TacticalPlayoutAI from "../tacticalPlayoutAI.js";

// What the bidding says about each player's hand, used to soft-reject sampled
// deals that contradict it. A deal keeps probability keepProb^violations, so a
// contradicting hand (a trap, a light call) is unlikely but never impossible.
//
// Strength uses the SimpleAI / TacticalPlayoutAI hand scale (calls at ~95).
export const DEFAULT_BELIEFS = {
  keepProb: 0.05,     // chance a deal survives each violated rule
  callMin: 90,        // a caller (not stick-the-dealer) has at least this in trump
  aloneMin: 110,      // a lone caller has at least this
  passOpp: 105,       // round-1 passer who'd give the upcard to an opponent is below this
  passPartner: 90,    // round-1 passer who'd give the upcard to partner is below this
  dealerPass: 95,     // dealer who turned it down: hand + upcard (best discard) is below this
  round2Pass: 100,    // round-2 passer: every allowed suit is below this
  trapCap: 110        // a round-1 passer may exceed their limit (saving a better
                      // suit for round 2) only while still below this
};

const SUITS = ["hearts", "diamonds", "clubs", "spades"];
const evaluator = new TacticalPlayoutAI({ epsilon: 0, bidEpsilon: 0 });
const strength = (hand, trump) => evaluator.evaluateHand(hand, trump);

function bestOtherSuit(hand, excluded) {
  let best = -Infinity;
  for (const s of SUITS) {
    if (s !== excluded) best = Math.max(best, strength(hand, s));
  }
  return best;
}

function dealerPickupStrength(hand, upcard) {
  const withUpcard = [...hand, upcard];
  const discard = evaluator.chooseDiscard(withUpcard, upcard.suit);
  return strength(withUpcard.filter(c => c !== discard), upcard.suit);
}

// Returns a function (seat, heldCards) -> number of bidding rules the hand breaks,
// or null when the bidding carries no information. heldCards is the 5-card hand
// the seat bid with (for a dealer who picked up: the hand after the discard).
export function makeBeliefChecker({ bids, upcard, dealerIndex }, params = DEFAULT_BELIEFS) {

  if (!bids?.length || !upcard) return null;

  const p = { ...DEFAULT_BELIEFS, ...params };

  return (seat, held) => {

    let violations = 0;

    for (const bid of bids) {

      if (bid.seat !== seat) continue;

      if (bid.call) {
        if (bid.forced) continue;
        const trump = bid.round === 1 ? upcard.suit : bid.suit;
        if (strength(held, trump) < (bid.alone ? p.aloneMin : p.callMin)) violations++;
        continue;
      }

      if (bid.round === 2) {
        if (bestOtherSuit(held, upcard.suit) >= p.round2Pass) violations++;
        continue;
      }

      // Round-1 pass
      let s, limit;
      if (seat === dealerIndex) {
        s = dealerPickupStrength(held, upcard);
        limit = p.dealerPass;
      } else {
        s = strength(held, upcard.suit);
        limit = seat % 2 === dealerIndex % 2 ? p.passPartner : p.passOpp;
      }

      // Strong in the upcard suit but stronger elsewhere: likely waiting for
      // round 2, unless the hand is too strong to pass at all
      if (s >= limit && (s >= p.trapCap || bestOtherSuit(held, upcard.suit) <= s)) violations++;
    }

    return violations;
  };
}

// Probability of keeping a sampled deal. heldBySeat maps seat -> held cards.
export function dealWeight(checker, heldBySeat, keepProb) {
  if (!checker) return 1;
  let violations = 0;
  for (const seat of Object.keys(heldBySeat)) {
    violations += checker(Number(seat), heldBySeat[seat]);
  }
  return violations ? keepProb ** violations : 1;
}
