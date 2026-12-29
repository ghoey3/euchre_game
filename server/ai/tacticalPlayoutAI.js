import BaseAI from "./baseAI.js";
import { createDeck } from "../engine/deck.js";
import {
  getEffectiveSuit,
  getCardPower,
  isRightBower,
  isLeftBower,
  rankValue,
  sameColorSuit
} from "../engine/cardUtils.js";

// Fast rule-based playout policy for Monte Carlo rollouts.
// Plays like a sensible club player: partner-aware, counts cards,
// and is random only with probability epsilon. Every rule can be
// switched off (options.rules) so its effect can be measured alone.

const SUITS = ["hearts", "diamonds", "clubs", "spades"];
const FULL_DECK = createDeck();

// Card -> 0..23, matching createDeck()'s order
const SUIT_INDEX = { hearts: 0, diamonds: 1, clubs: 2, spades: 3 };
const RANK_INDEX = { "9": 0, "10": 1, J: 2, Q: 3, K: 4, A: 5 };

const DEFAULT_RULES = {
  cheapestWinner: true,      // 1
  playLowWhenLosing: true,   // 2
  dontOvertakePartner: true, // 3
  seatPosition: true,        // 4  second hand low, third hand high
  trumpingIn: true,          // 5
  sloughing: true,           // 6
  makerLeads: true,          // 7
  defenderLeads: true,       // 8
  cardCounting: true,        // 9
  lonerDefense: true,        // 10
  bidding: true,             // 12
  dealerDiscard: true        // 13
};

function cardIndex(c) {
  return SUIT_INDEX[c.suit] * 6 + RANK_INDEX[c.rank];
}

export default class TacticalPlayoutAI extends BaseAI {

  constructor(options = {}) {
    super("TacticalPlayoutAI");

    this.epsilon = options.epsilon ?? 0.1;               // 11
    this.bidEpsilon = options.bidEpsilon ?? 0.1;
    this.orderThreshold = options.orderThreshold ?? 95;
    this.roundTwoThreshold = options.roundTwoThreshold ?? 95;
    this.aloneThreshold = options.aloneThreshold ?? 125;
    this.dealerUpcardBonus = options.dealerUpcardBonus ?? 10;
    this.pullTrumpMin = options.pullTrumpMin ?? 2;

    this.rules = { ...DEFAULT_RULES, ...(options.rules || {}) };
  }

  /* ================= HAND STRENGTH ================= */

  // Same scale as SimpleAI / SoftmaxHeuristicAI so thresholds carry over
  evaluateHand(hand, trump) {

    let score = 0;
    let trumpCount = 0;

    for (const c of hand) {

      const isTrump = getEffectiveSuit(c, trump) === trump;

      if (isRightBower(c, trump)) score += 35;
      else if (isLeftBower(c, trump)) score += 30;
      else if (isTrump) score += 18 + rankValue(c.rank);
      else if (c.rank === "A") score += 14;
      else if (c.rank === "K") score += 7;
      else score += 2;

      if (isTrump) trumpCount++;
    }

    score += trumpCount * 5;

    for (const s of SUITS) {
      if (s === trump) continue;
      if (!hand.some(c => getEffectiveSuit(c, trump) === s)) score += 6;
    }

    return score;
  }

  flipBid(call) {
    return Math.random() < this.bidEpsilon ? !call : call;
  }

  /* ================= BIDDING (12) ================= */

  orderUp(context) {

    const { hand, upcard, dealerIndex, myIndex } = context;
    const trump = upcard.suit;

    let score;

    if (myIndex === dealerIndex) {
      // Score the hand we'd actually hold after picking up and discarding
      const withUpcard = [...hand, upcard];
      const discard = this.chooseDiscard(withUpcard, trump);
      score = this.evaluateHand(withUpcard.filter(c => c !== discard), trump);
    } else {
      score = this.evaluateHand(hand, trump);

      if (this.rules.bidding) {
        score += (dealerIndex % 2 === myIndex % 2 ? 1 : -1) * this.dealerUpcardBonus;
      }
    }

    if (!this.rules.bidding) {
      return { call: score >= this.orderThreshold, alone: score >= this.aloneThreshold };
    }

    const call = this.flipBid(score >= this.orderThreshold);
    return { call, alone: call && score >= this.aloneThreshold };
  }

  bestSecondRoundSuit(context) {

    let bestSuit = null;
    let bestScore = -Infinity;

    for (const s of SUITS) {
      if (s === context.upcard.suit) continue;
      const score = this.evaluateHand(context.hand, s);
      if (score > bestScore) {
        bestScore = score;
        bestSuit = s;
      }
    }

    return { suit: bestSuit, score: bestScore };
  }

  callTrump(context) {

    const { suit, score } = this.bestSecondRoundSuit(context);

    const call = this.rules.bidding
      ? this.flipBid(score >= this.roundTwoThreshold)
      : score >= this.roundTwoThreshold;

    if (!call) return { call: false };

    return { call: true, suit, alone: score >= this.aloneThreshold };
  }

  callTrumpForced(context) {

    const { suit, score } = this.bestSecondRoundSuit(context);
    return { call: true, suit, alone: score >= this.aloneThreshold };
  }

  /* ================= DISCARD (13) ================= */

  chooseDiscard(hand, trump) {

    const offSuit = hand.filter(c => getEffectiveSuit(c, trump) !== trump);

    if (!offSuit.length) return this.lowest(hand, trump);
    if (!this.rules.dealerDiscard) return this.lowest(offSuit, trump);

    const counts = {};
    for (const c of offSuit) counts[c.suit] = (counts[c.suit] || 0) + 1;

    const singletons = offSuit.filter(c => counts[c.suit] === 1 && c.rank !== "A");

    if (singletons.length) {
      // Cross suits (opposite color) have 6 cards and get led more often
      // than the 5-card next suit, so voiding one is worth more
      const next = sameColorSuit(trump);
      const cross = singletons.filter(c => c.suit !== next);
      return this.lowest(cross.length ? cross : singletons, trump);
    }

    const nonAces = offSuit.filter(c => c.rank !== "A");
    return this.lowest(nonAces.length ? nonAces : offSuit, trump);
  }

  getDiscard(context) {
    return {
      type: "discard",
      card: this.chooseDiscard(context.hand, context.trump)
    };
  }

  /* ================= CARD HELPERS ================= */

  power(card, leadSuit, trump) {
    return getCardPower(card, leadSuit || getEffectiveSuit(card, trump), trump);
  }

  lowest(cards, trump, leadSuit = null) {
    let best = cards[0];
    let bestPower = this.power(best, leadSuit, trump);
    for (let i = 1; i < cards.length; i++) {
      const p = this.power(cards[i], leadSuit, trump);
      if (p < bestPower) {
        best = cards[i];
        bestPower = p;
      }
    }
    return best;
  }

  highest(cards, trump, leadSuit = null) {
    let best = cards[0];
    let bestPower = this.power(best, leadSuit, trump);
    for (let i = 1; i < cards.length; i++) {
      const p = this.power(cards[i], leadSuit, trump);
      if (p > bestPower) {
        best = cards[i];
        bestPower = p;
      }
    }
    return best;
  }

  getLegal(hand, leadSuit, trump) {
    if (!leadSuit) return hand;
    const follow = hand.filter(c => getEffectiveSuit(c, trump) === leadSuit);
    return follow.length ? follow : hand;
  }

  // Cards this seat hasn't seen: not in hand, not played, not on the table.
  // Computed on first use and cached on the decision state.
  unseen(state) {

    if (state.unseen) return state.unseen;

    const { context } = state;
    const seen = new Uint8Array(24);

    for (const c of context.hand) seen[cardIndex(c)] = 1;
    for (const c of context.playedCards || []) seen[cardIndex(c)] = 1;
    for (const t of context.trickCards || []) seen[cardIndex(t.card)] = 1;

    state.unseen = [];
    for (let i = 0; i < 24; i++) {
      if (!seen[i]) state.unseen.push(FULL_DECK[i]);
    }

    return state.unseen;
  }

  // Could an opponent beat `card`? (9) When `leading`, judge it as a lead
  // against anyone; otherwise only opponents still to play this trick.
  // Without card counting only the top card of a suit counts as safe.
  beatable(card, state, leading = false) {

    const { trump, opponentsAfter, voidInfo } = state;

    if (!leading && !opponentsAfter.length) return false;

    const suit = getEffectiveSuit(card, trump);

    if (!this.rules.cardCounting) {
      return suit === trump ? !isRightBower(card, trump) : card.rank !== "A";
    }

    const lead = leading ? suit : (state.leadSuit || suit);
    const p = getCardPower(card, lead, trump);
    const unseen = this.unseen(state);

    let trumpOut = false;

    for (const u of unseen) {
      const uSuit = getEffectiveSuit(u, trump);
      if (uSuit === suit && getCardPower(u, lead, trump) > p) return true;
      if (uSuit === trump) trumpOut = true;
    }

    // An opponent known void in the lead suit may trump it
    if (!leading && suit !== trump && trumpOut) {
      return opponentsAfter.some(seat => voidInfo?.[seat]?.[lead]);
    }

    return false;
  }

  /* ================= PLAY ================= */

  playCard(context) {

    const { hand, leadSuit, trump } = context;
    const legal = this.getLegal(hand, leadSuit, trump);

    if (legal.length === 1) return legal[0];

    // 11: deliberate exploration
    if (Math.random() < this.epsilon) {
      return legal[Math.floor(Math.random() * legal.length)];
    }

    const state = this.buildState(context);

    return leadSuit
      ? this.chooseFollow(context, legal, state)
      : this.chooseLead(context, legal, state);
  }

  buildState(context) {

    const { trump, myIndex } = context;
    const trickCards = context.trickCards || [];
    const alone = context.alonePlayerIndex ?? null;
    const sittingOut = alone !== null ? (alone + 2) % 4 : null;

    // Seats still to play after us this trick
    const playersPerTrick = sittingOut === null ? 4 : 3;
    const after = [];
    let seat = myIndex;
    while (after.length < playersPerTrick - trickCards.length - 1) {
      seat = (seat + 1) % 4;
      if (seat !== sittingOut) after.push(seat);
    }

    return {
      trump,
      leadSuit: context.leadSuit,
      myTeam: myIndex % 2,
      alone,
      opponentsAfter: after.filter(p => p % 2 !== myIndex % 2),
      voidInfo: context.voidInfo,
      context,
      unseen: null
    };
  }

  /* ---------- following ---------- */

  chooseFollow(context, legal, state) {

    const { trump, leadSuit, myTeam, alone } = state;
    const trickCards = context.trickCards;

    let winning = trickCards[0];
    let bestPower = getCardPower(winning.card, leadSuit, trump);
    for (let i = 1; i < trickCards.length; i++) {
      const p = getCardPower(trickCards[i].card, leadSuit, trump);
      if (p > bestPower) {
        winning = trickCards[i];
        bestPower = p;
      }
    }

    const winners = legal.filter(c => getCardPower(c, leadSuit, trump) > bestPower);
    const canFollow = getEffectiveSuit(legal[0], trump) === leadSuit;

    let safe = null;
    const safeWinners = () => safe ??= winners.filter(c => !this.beatable(c, state));

    const defendingLoner = alone !== null && alone % 2 !== myTeam;

    // Partner is currently winning
    if (winning.player % 2 === myTeam) {

      const partnerSafe = !this.beatable(winning.card, state);

      if (partnerSafe && this.rules.dontOvertakePartner) {
        return this.loseCheaply(legal, state, canFollow);
      }

      // 10: vs a loner, partner's card isn't safe — take the trick ourselves
      if (defendingLoner && this.rules.lonerDefense && winners.length) {
        return safeWinners().length
          ? this.lowest(safeWinners(), trump, leadSuit)
          : this.highest(winners, trump, leadSuit);
      }

      // 4: third hand overtakes partner only with a card that can't be beaten
      if (this.rules.seatPosition && this.rules.dontOvertakePartner) {
        return safeWinners().length
          ? this.lowest(safeWinners(), trump, leadSuit)
          : this.loseCheaply(legal, state, canFollow);
      }

      if (this.rules.dontOvertakePartner) {
        return this.loseCheaply(legal, state, canFollow);
      }
    }

    // An opponent is winning (or rule 3 is off)
    if (!winners.length) {
      return this.loseCheaply(legal, state, canFollow);
    }

    if (!canFollow) return this.trumpIn(winners, safeWinners, state);

    if (this.rules.seatPosition && state.opponentsAfter.length) {

      // 4: second hand low unless we hold a sure winner
      if (trickCards.length === 1) {
        return safeWinners().length
          ? this.lowest(safeWinners(), trump, leadSuit)
          : this.lowest(legal, trump, leadSuit);
      }

      // 4: third hand plays a sure winner if it has one
      if (safeWinners().length) return this.lowest(safeWinners(), trump, leadSuit);
    }

    return this.rules.cheapestWinner
      ? this.lowest(winners, trump, leadSuit)
      : this.highest(winners, trump, leadSuit);
  }

  // 5 (+10): void in the lead suit with an opponent winning
  trumpIn(winners, safeWinners, state) {

    const { trump, leadSuit, alone, myTeam } = state;

    if (!this.rules.trumpingIn) return this.highest(winners, trump, leadSuit);

    const safe = safeWinners();
    if (safe.length) return this.lowest(safe, trump, leadSuit);

    // Against a loner who can still overtrump, go high
    if (alone !== null && alone % 2 !== myTeam && this.rules.lonerDefense && state.opponentsAfter.length) {
      return this.highest(winners, trump, leadSuit);
    }

    return this.lowest(winners, trump, leadSuit);
  }

  // 2 + 6: we won't (or shouldn't) win this trick
  loseCheaply(legal, state, canFollow) {

    const { trump, leadSuit } = state;

    if (!this.rules.playLowWhenLosing) return this.highest(legal, trump, leadSuit);
    if (canFollow || !this.rules.sloughing) return this.lowest(legal, trump, leadSuit);

    const offSuit = legal.filter(c => getEffectiveSuit(c, trump) !== trump);
    if (!offSuit.length) return this.lowest(legal, trump, leadSuit);

    const counts = {};
    for (const c of offSuit) counts[c.suit] = (counts[c.suit] || 0) + 1;

    const singletons = offSuit.filter(c => counts[c.suit] === 1 && c.rank !== "A");
    if (singletons.length) return this.lowest(singletons, trump);

    const nonAces = offSuit.filter(c => c.rank !== "A");
    return this.lowest(nonAces.length ? nonAces : offSuit, trump);
  }

  /* ---------- leading ---------- */

  chooseLead(context, legal, state) {

    const { trump, myTeam, alone } = state;
    const isMaker = myTeam === context.makerTeam;

    const trumps = legal.filter(c => getEffectiveSuit(c, trump) === trump);
    const offSuit = legal.filter(c => getEffectiveSuit(c, trump) !== trump);

    // Boss = highest card left in its suit (ace without card counting)
    const firstBossOff = () => offSuit.find(c => this.isBoss(c, state));

    if (isMaker && this.rules.makerLeads) {

      // 7: lone hand pulls trump with its best, then cashes winners
      if (alone === context.myIndex) {
        const bossTrump = trumps.filter(c => this.isBoss(c, state));
        if (bossTrump.length) return this.highest(bossTrump, trump);
        const bossOff = firstBossOff();
        if (bossOff) return bossOff;
        if (trumps.length) return this.highest(trumps, trump);
        return this.highest(legal, trump);
      }

      const hasBower = trumps.some(c => isRightBower(c, trump) || isLeftBower(c, trump));
      const trumpOut = !this.rules.cardCounting ||
        this.unseen(state).some(u => getEffectiveSuit(u, trump) === trump);

      // 7: pull trump when strong enough
      if (hasBower && trumps.length >= this.pullTrumpMin && trumpOut) {
        return this.highest(trumps, trump);
      }

      const bossOff = firstBossOff();
      if (bossOff) return bossOff;
      // Lead low to partner rather than waste trump
      if (offSuit.length) return this.lowest(offSuit, trump);
      return this.highest(legal, trump);
    }

    if (!isMaker && this.rules.defenderLeads) {

      // 8: cash off-suit winners; otherwise lead low from the longest side suit
      const bossOff = firstBossOff();
      if (bossOff) return bossOff;

      if (offSuit.length) {
        const counts = {};
        for (const c of offSuit) counts[c.suit] = (counts[c.suit] || 0) + 1;
        const longest = Object.keys(counts).reduce((a, b) => counts[b] > counts[a] ? b : a);
        return this.lowest(offSuit.filter(c => c.suit === longest), trump);
      }

      return trumps.find(c => this.isBoss(c, state)) ?? this.lowest(trumps, trump);
    }

    return this.highest(legal, trump);
  }

  isBoss(card, state) {
    return !this.beatable(card, state, true);
  }

  /* ================= ROUTER ================= */

  getAction(context) {

    switch (context.phase) {

      case "play_card":
        return { type: "play_card", card: this.playCard(context) };

      case "order_up":
        return { type: "order_up", ...this.orderUp(context) };

      case "call_trump":
        return { type: "call_trump", ...this.callTrump(context) };

      case "call_trump_forced":
        return { type: "call_trump_forced", ...this.callTrumpForced(context) };

      case "discard":
        return this.getDiscard(context);

      default:
        throw new Error("Unknown phase " + context.phase);
    }
  }
}
