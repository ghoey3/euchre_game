import { determineTrickWinner } from "../../engine/trickLogic.js";
import { getEffectiveSuit } from "../../engine/cardUtils.js";
import { sameCard, sittingOutSeat } from "./worldSampler.js";

// Plays a hand out from any point (start of hand or mid-trick) with rollout AIs.
// Takes ownership of `hands` and mutates them. run() returns [team0Tricks, team1Tricks].
export default class PlayRolloutSim {

  constructor({
    hands,
    trump,
    leader,
    makerTeam,
    alonePlayerIndex = null,
    trickCards = [],
    playedCards = [],
    voidInfo = null,
    tricksSoFar = [0, 0],
    aiFactory
  }) {

    if (!aiFactory) throw new Error("PlayRolloutSim needs aiFactory");

    this.hands = hands;
    this.trump = trump;
    this.makerTeam = makerTeam;
    this.alonePlayerIndex = alonePlayerIndex;
    this.sittingOut = sittingOutSeat(alonePlayerIndex);
    this.playersPerTrick = this.sittingOut === null ? 4 : 3;

    this.trickCards = [...trickCards];
    this.playedCards = [...playedCards];
    this.voidInfo = {
      0: { ...voidInfo?.[0] },
      1: { ...voidInfo?.[1] },
      2: { ...voidInfo?.[2] },
      3: { ...voidInfo?.[3] }
    };
    this.tricks = [...tricksSoFar];

    this.leader = leader === this.sittingOut ? this.nextSeat(leader) : leader;

    this.ais = {
      0: aiFactory(0),
      1: aiFactory(1),
      2: aiFactory(2),
      3: aiFactory(3)
    };
  }

  nextSeat(p) {
    const next = (p + 1) % 4;
    return next === this.sittingOut ? (next + 1) % 4 : next;
  }

  run() {

    let trickCards = this.trickCards;

    while (trickCards.length || this.hands[this.leader].length) {

      let leadSuit = trickCards.length
        ? getEffectiveSuit(trickCards[0].card, this.trump)
        : null;

      let player = trickCards.length
        ? this.nextSeat(trickCards[trickCards.length - 1].player)
        : this.leader;

      while (trickCards.length < this.playersPerTrick) {

        const card = this.playCard(player, trickCards, leadSuit);

        if (!leadSuit) leadSuit = getEffectiveSuit(card, this.trump);

        trickCards.push({ player, card });
        player = this.nextSeat(player);
      }

      const winOffset = determineTrickWinner(
        trickCards.map(t => t.card),
        leadSuit,
        this.trump
      );

      this.leader = trickCards[winOffset].player;
      this.tricks[this.leader % 2]++;

      trickCards = [];
    }

    return this.tricks;
  }

  playCard(player, trickCards, leadSuit) {

    const hand = this.hands[player];

    if (!hand.length) {
      throw new Error(`Rollout state drift: player ${player} has no cards`);
    }

    const action = this.ais[player].getAction({
      phase: "play_card",
      hand,
      trump: this.trump,
      trickCards,
      leadSuit,
      trickLeader: this.leader,
      myIndex: player,
      makerTeam: this.makerTeam,
      alonePlayerIndex: this.alonePlayerIndex,
      playedCards: this.playedCards,
      voidInfo: this.voidInfo,
      tricksSoFar: { team0: this.tricks[0], team1: this.tricks[1] }
    });

    const card = action?.card;
    const idx = card ? hand.findIndex(c => sameCard(c, card)) : -1;

    if (idx === -1) {
      throw new Error(`Rollout AI played a card not in hand (player ${player})`);
    }

    if (leadSuit && getEffectiveSuit(card, this.trump) !== leadSuit) {

      if (hand.some(c => getEffectiveSuit(c, this.trump) === leadSuit)) {
        throw new Error(`Rollout AI failed to follow suit (player ${player})`);
      }

      this.voidInfo[player][leadSuit] = true;
    }

    hand.splice(idx, 1);
    this.playedCards.push(card);

    return card;
  }
}
