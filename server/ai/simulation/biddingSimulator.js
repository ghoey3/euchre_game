import PlayRolloutSim from "./playRolloutSimulator.js";
import { sameCard } from "./worldSampler.js";
import { pointsForTeam } from "../../engine/scoring.js";

// Simulates the rest of a hand from our bidding decision onward: the remaining
// bids (rollout AIs for everyone after us), pickup/discard, and play.
// run() returns the points scored from our team's perspective, mapped
// through `value` (e.g. into game-win probability) when one is given.
export default class BiddingSimulator {

  constructor({ hands, upcard, dealerIndex, myIndex, aiFactory, value = p => p }) {

    this.value = value;

    this.hands = hands;
    this.upcard = upcard;
    this.dealerIndex = dealerIndex;
    this.myIndex = myIndex;
    this.aiFactory = aiFactory;

    this.ais = {
      0: aiFactory(0),
      1: aiFactory(1),
      2: aiFactory(2),
      3: aiFactory(3)
    };
  }

  // round: 1 (order up) or 2 (call trump). myAction: { call, suit?, alone? }.
  // Everyone before us in the given round has already passed.
  run(round, myAction) {

    const myPos = this.biddingPosition(this.myIndex);

    let bid = null;

    if (round === 1) {
      bid = this.biddingRound(1, myPos, myAction);
      if (!bid) bid = this.biddingRound(2, 1, null);
    } else {
      bid = this.biddingRound(2, myPos, myAction);
    }

    if (bid.trump === this.upcard.suit) this.applyPickup(bid.trump);

    const rollout = new PlayRolloutSim({
      hands: this.hands,
      trump: bid.trump,
      leader: (this.dealerIndex + 1) % 4,
      makerTeam: bid.makerTeam,
      alonePlayerIndex: bid.alonePlayerIndex,
      aiFactory: this.aiFactory
    });

    const tricks = rollout.run();

    return this.value(pointsForTeam(
      tricks,
      bid.makerTeam,
      bid.alonePlayerIndex,
      this.myIndex % 2
    ));
  }

  // 1 = left of dealer ... 4 = dealer
  biddingPosition(seat) {
    return ((seat - this.dealerIndex + 3) % 4) + 1;
  }

  biddingRound(round, startPos, myAction) {

    for (let pos = startPos; pos <= 4; pos++) {

      const seat = (this.dealerIndex + pos) % 4;

      let action = seat === this.myIndex && myAction
        ? myAction
        : this.aiBid(round, seat);

      // Stick the dealer
      if (!action.call && round === 2 && pos === 4) {
        action = {
          ...this.ais[seat].getAction({ ...this.bidContext(seat), phase: "call_trump_forced" }),
          call: true
        };
      }

      if (!action.call) continue;

      return {
        trump: round === 1 ? this.upcard.suit : action.suit,
        makerTeam: seat % 2,
        alonePlayerIndex: action.alone ? seat : null
      };
    }

    return null;
  }

  bidContext(seat) {
    return {
      hand: this.hands[seat],
      upcard: this.upcard,
      dealerIndex: this.dealerIndex,
      myIndex: seat
    };
  }

  aiBid(round, seat) {
    return this.ais[seat].getAction({
      ...this.bidContext(seat),
      phase: round === 1 ? "order_up" : "call_trump"
    });
  }

  applyPickup(trump) {

    const dealer = this.dealerIndex;
    const hand = this.hands[dealer];

    hand.push(this.upcard);

    const discard = this.ais[dealer].getAction({
      phase: "discard",
      hand,
      trump,
      dealerIndex: dealer,
      myIndex: dealer
    });

    const idx = discard?.card ? hand.findIndex(c => sameCard(c, discard.card)) : -1;

    if (idx === -1) throw new Error("Discard failed during pickup");

    hand.splice(idx, 1);
  }
}
