import BaseAI from "./baseAI.js";
import SimpleAI from "./simpleAI.js";
import SoftmaxHeuristicAI from "./softmaxHeuristicAI.js";
import TacticalPlayoutAI from "./tacticalPlayoutAI.js";

import BiddingSimulator from "./simulation/biddingSimulator.js";
import PlayDecisionSim from "./simulation/playDecisionSimulator.js";
import PlayRolloutSim from "./simulation/playRolloutSimulator.js";
import { sampleDeal, cloneHands, sameCard, sittingOutSeat } from "./simulation/worldSampler.js";
import { DEFAULT_BELIEFS } from "./simulation/bidBeliefs.js";
import { handValuer } from "./winProbability.js";

import { getEffectiveSuit } from "../engine/cardUtils.js";
import { pointsForTeam } from "../engine/scoring.js";

import { audit } from "./auditStats.js";

const DEBUG = false;
const SUITS = ["hearts", "diamonds", "clubs", "spades"];

function cardStr(c) {
  return `${c.rank}${c.suit}`;
}

export default class MonteCarloAI extends BaseAI {

  constructor(options = {}) {
    super("MonteCarloAI");

    // Expected-points margin calling must beat passing by
    this.callThreshold = options.callThreshold ?? 0.2;
    this.simPlay = options.simulationsPerMove ?? 200;
    this.simOrder = options.simulationsPerOrderUp ?? 600;
    this.simDiscard = options.simulationsPerDiscard ?? 200;

    // "tactical" (TacticalPlayoutAI) or "softmax" (SoftmaxHeuristicAI)
    this.playoutPolicy = options.playoutPolicy ?? "tactical";
    this.playoutOptions = options.playoutOptions ?? {};

    // TacticalPlayoutAI is stateless, so every playout can share one instance
    this.tacticalAI = new TacticalPlayoutAI(this.playoutOptions);

    // How hidden hands are sampled: "bidding" (default: also soft-reject deals
    // that contradict the bids so far) or "random" (only what's been seen;
    // the old model, kept for head-to-head testing)
    this.worldModel = options.worldModel ?? "bidding";
    this.beliefs = this.worldModel === "bidding"
      ? { ...DEFAULT_BELIEFS, ...(options.beliefs || {}) }
      : null;

    // What simulated hands are scored by: "win" (default: our chance of winning
    // the game after the hand) or "points" (points for the hand; the old
    // objective, kept for head-to-head testing)
    this.objective = options.objective ?? "win";

    this.fallbackAI = new SimpleAI();
    this.bidCounter = 0;

    this.playDecision = new PlayDecisionSim({
      simulations: this.simPlay,
      aiFactory: this.createAIFactory(),
      beliefs: this.beliefs
    });
  }

  randomTemperature() {
    return 0.25 + Math.random() * 0.2;
  }

  createRolloutAI() {

    if (this.playoutPolicy === "tactical") return this.tacticalAI;

    return new SoftmaxHeuristicAI({
      temperature: this.randomTemperature()
    });
  }

  // Maps a hand's signed points for our team to the value we maximize
  valuer(context) {
    if (this.objective === "points" || !context.score) {
      return { value: p => p, pointValue: 1 };
    }
    return handValuer({
      score: context.score,
      myTeam: context.myIndex % 2,
      dealerIndex: context.dealerIndex
    });
  }

  createAIFactory() {
    return () => this.createRolloutAI();
  }

  /* ================= BIDDING ================= */

  // Average points for our team of each candidate bid, over the same sampled deals
  evaluateBids(context, round, options) {

    const totals = options.map(() => 0);
    const { value } = this.valuer(context);

    for (let i = 0; i < this.simOrder; i++) {

      const deal = sampleDeal(context, this.beliefs);

      options.forEach((action, o) => {

        const sim = new BiddingSimulator({
          hands: cloneHands(deal),
          upcard: context.upcard,
          dealerIndex: context.dealerIndex,
          myIndex: context.myIndex,
          aiFactory: this.createAIFactory(),
          value
        });

        totals[o] += sim.run(round, action);
      });
    }

    return totals.map(t => t / this.simOrder);
  }

  // Best calling option, taken only if it beats passing by callThreshold
  chooseBid(context, round, callOptions, canPass) {

    const options = canPass ? [{ call: false }, ...callOptions] : callOptions;
    const evs = this.evaluateBids(context, round, options);

    let best = canPass ? 1 : 0;
    for (let o = best + 1; o < options.length; o++) {
      if (evs[o] > evs[best]) best = o;
    }

    // callThreshold is in points; convert to this score's units
    const threshold = this.callThreshold * this.valuer(context).pointValue;
    const passEV = canPass ? evs[0] : -Infinity;
    const decision = evs[best] - passEV > threshold
      ? options[best]
      : options[0];

    audit.calls++;
    if (decision.call) audit.positiveCalls++;

    // Kept for analysis tools (tests/weakestCalls.js)
    this.lastBid = { round, canPass, options, evs, decision };

    if (DEBUG) {

      this.bidCounter++;

      console.log("====================================");
      console.log(`BID #${this.bidCounter} (round ${round})`);
      console.log("Seat:", context.myIndex, "Dealer:", context.dealerIndex);
      console.log("Upcard:", cardStr(context.upcard));
      console.log("Hand:", context.hand.map(cardStr).join(" "));

      options.forEach((o, i) => {
        const label = o.call ? `${o.suit ?? "order"}${o.alone ? " alone" : ""}` : "pass";
        console.log(`${label}: ${evs[i].toFixed(3)}`);
      });

      console.log("Decision:", decision);
      console.log("====================================");
    }

    return {
      call: decision.call,
      suit: decision.suit,
      alone: !!decision.alone
    };
  }

  orderUp(context) {
    const { call, alone } = this.chooseBid(context, 1, [
      { call: true, alone: false },
      { call: true, alone: true }
    ], true);

    return { call, alone };
  }

  secondRoundOptions(context) {
    return SUITS
      .filter(s => s !== context.upcard.suit)
      .flatMap(suit => [
        { call: true, suit, alone: false },
        { call: true, suit, alone: true }
      ]);
  }

  callTrump(context) {
    // The dealer can't pass in round 2 (stick the dealer)
    const canPass = context.myIndex !== context.dealerIndex;
    return this.chooseBid(context, 2, this.secondRoundOptions(context), canPass);
  }

  callTrumpForced(context) {
    return this.chooseBid(context, 2, this.secondRoundOptions(context), false);
  }

  /* ================= DISCARD ================= */

  getDiscard(context) {

    const { hand, trump, myIndex, dealerIndex, makerTeam } = context;

    const alonePlayerIndex = context.alonePlayerIndex ?? null;

    // Without seat/maker info (or sitting out) there's nothing to simulate
    if (
      myIndex === undefined ||
      makerTeam === undefined ||
      sittingOutSeat(alonePlayerIndex) === myIndex
    ) {
      return this.fallbackAI.getDiscard(context);
    }

    const totals = hand.map(() => 0);
    const { value } = this.valuer(context);

    for (let i = 0; i < this.simDiscard; i++) {

      // hand already includes the picked-up upcard
      const deal = sampleDeal({
        hand, myIndex, dealerIndex,
        upcard: context.upcard,
        bids: context.bids
      }, this.beliefs);

      hand.forEach((discard, d) => {

        const hands = cloneHands(deal);
        hands[myIndex] = hand.filter(c => !sameCard(c, discard));

        const rollout = new PlayRolloutSim({
          hands,
          trump,
          leader: (dealerIndex + 1) % 4,
          makerTeam,
          alonePlayerIndex,
          aiFactory: this.createAIFactory()
        });

        totals[d] += value(pointsForTeam(
          rollout.run(),
          makerTeam,
          alonePlayerIndex,
          myIndex % 2
        ));
      });
    }

    let best = 0;
    for (let d = 1; d < hand.length; d++) {
      if (totals[d] > totals[best]) best = d;
    }

    return { type: "discard", card: hand[best] };
  }

  /* ================= PLAY CARD ================= */

  playCard(context) {

    const card = this.playDecision.chooseCard(context, this.valuer(context));

    audit.plays++;

    if (getEffectiveSuit(card, context.trump) === context.trump) {
      audit.trumpPlayed++;
    }

    return card;
  }

  /* ================= ACTION ================= */

  getAction(context) {

    switch (context.phase) {

      case "order_up":
        return { type: "order_up", ...this.orderUp(context) };

      case "call_trump":
        return { type: "call_trump", ...this.callTrump(context) };

      case "call_trump_forced":
        return { type: "call_trump_forced", ...this.callTrumpForced(context) };

      case "discard":
        return this.getDiscard(context);

      case "play_card":
        return { type: "play_card", card: this.playCard(context) };

      default:
        return this.fallbackAI.getAction(context);
    }
  }
}
