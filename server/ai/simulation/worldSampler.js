import { createDeck, shuffle } from "../../engine/deck.js";
import { getEffectiveSuit } from "../../engine/cardUtils.js";

const MAX_DEAL_ATTEMPTS = 50;

export function sameCard(a, b) {
  return a.rank === b.rank && a.suit === b.suit;
}

function containsCard(cards, card) {
  return cards.some(c => sameCard(c, card));
}

export function sittingOutSeat(alonePlayerIndex) {
  return alonePlayerIndex !== null && alonePlayerIndex !== undefined
    ? (alonePlayerIndex + 2) % 4
    : null;
}

export function cloneHands(hands) {
  return { 0: [...hands[0]], 1: [...hands[1]], 2: [...hands[2]], 3: [...hands[3]] };
}

/* ================= DEALING ================= */

// Deal `needs[seat]` cards from the pool to each seat, never giving a seat a
// card of a suit it has shown void in. Most-constrained seats deal first;
// leftovers are the unseen kitty / discards.
function dealHidden(pool, needs, voidInfo, trump) {

  const seats = Object.keys(needs)
    .map(Number)
    .sort((a, b) =>
      Object.keys(voidInfo[b] || {}).length -
      Object.keys(voidInfo[a] || {}).length
    );

  for (let attempt = 0; attempt < MAX_DEAL_ATTEMPTS; attempt++) {

    const remaining = shuffle([...pool]);
    const hands = {};
    let complete = true;

    for (const p of seats) {

      const voids = voidInfo[p] || {};
      hands[p] = [];

      for (let i = 0; i < remaining.length && hands[p].length < needs[p];) {
        if (voids[getEffectiveSuit(remaining[i], trump)]) {
          i++;
          continue;
        }
        hands[p].push(remaining.splice(i, 1)[0]);
      }

      if (hands[p].length < needs[p]) {
        complete = false;
        break;
      }
    }

    if (complete) return hands;
  }

  // Voids can't be satisfied (shouldn't happen) — deal unconstrained rather than fail
  const remaining = shuffle([...pool]);
  const hands = {};
  for (const p of seats) hands[p] = remaining.splice(0, needs[p]);
  return hands;
}

function unseenCards(seen) {
  return createDeck().filter(c => !containsCard(seen, c));
}

/* ================= BIDDING ================= */

// Before play: everyone else holds 5 unknown cards. The upcard (if given) is
// face up; during the dealer's discard it's already in `hand`.
export function sampleDeal({ hand, upcard = null, myIndex }) {

  const needs = {};
  for (let p = 0; p < 4; p++) {
    if (p !== myIndex) needs[p] = 5;
  }

  const seen = upcard ? [...hand, upcard] : hand;
  const dealt = dealHidden(unseenCards(seen), needs, {}, null);

  return { ...dealt, [myIndex]: [...hand] };
}

/* ================= CARD PLAY ================= */

// Mid-round: deal the hidden cards consistently with everything this seat has seen.
export function sampleWorld(context) {

  const { hand, myIndex, trump, upcard, dealerIndex } = context;

  const trickCards = context.trickCards || [];
  const voidInfo = context.voidInfo || {};
  const sittingOut = sittingOutSeat(context.alonePlayerIndex);

  const seen = [
    ...hand,
    ...(context.playedCards || []),
    ...trickCards.map(t => t.card)
  ];

  if (context.discardedCard) seen.push(context.discardedCard);

  const hands = { 0: [], 1: [], 2: [], 3: [] };
  hands[myIndex] = [...hand];

  // It's our turn, so we haven't played to this trick yet:
  // anyone who already has holds one card fewer than we do.
  const needs = {};
  for (let p = 0; p < 4; p++) {
    if (p === myIndex || p === sittingOut) continue;
    needs[p] = hand.length - (trickCards.some(t => t.player === p) ? 1 : 0);
  }

  if (upcard && !containsCard(seen, upcard)) {

    // A dealer who picked up still holds the upcard unless they've shown
    // void in its suit (meaning they discarded it)
    const dealerHoldsIt =
      context.upcardTaken &&
      needs[dealerIndex] > 0 &&
      !voidInfo[dealerIndex]?.[getEffectiveSuit(upcard, trump)];

    if (dealerHoldsIt) {
      hands[dealerIndex].push(upcard);
      needs[dealerIndex]--;
    }

    seen.push(upcard);
  }

  const dealt = dealHidden(unseenCards(seen), needs, voidInfo, trump);

  for (const p of Object.keys(dealt)) {
    hands[p].push(...dealt[p]);
  }

  return hands;
}
