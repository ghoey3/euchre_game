import PlayRolloutSim from "./playRolloutSimulator.js";
import { sampleWorld, cloneHands, sameCard } from "./worldSampler.js";
import { getEffectiveSuit } from "../../engine/cardUtils.js";
import { pointsForTeam } from "../../engine/scoring.js";

const DEBUG_PLAY = false;
const TRICK_TIEBREAK = 0.05; // in points
const POINTS = { value: p => p, pointValue: 1 };

function cardStr(c) {
  return `${c.rank}${c.suit}`;
}

export default class PlayDecisionSim {

  constructor({ simulations = 200, aiFactory, beliefs = null }) {
    this.simulations = simulations;
    this.aiFactory = aiFactory;
    this.beliefs = beliefs;
  }

  // valuer: { value(signedPoints), pointValue } (default: plain points)
  chooseCard(context, valuer = POINTS) {

    const legal = this.getLegalCards(
      context.hand,
      context.leadSuit,
      context.trump
    );

    if (legal.length === 1) return legal[0];

    const myTeam = context.myIndex % 2;
    const totals = legal.map(() => 0);

    for (let i = 0; i < this.simulations; i++) {

      // Same sampled world for every candidate move (common random numbers)
      const world = sampleWorld(context, this.beliefs);

      legal.forEach((move, m) => {

        const hands = cloneHands(world);
        hands[context.myIndex] = context.hand.filter(c => !sameCard(c, move));

        const rollout = new PlayRolloutSim({
          hands,
          trump: context.trump,
          leader: context.trickLeader,
          makerTeam: context.makerTeam,
          alonePlayerIndex: context.alonePlayerIndex ?? null,
          trickCards: [
            ...(context.trickCards || []),
            { player: context.myIndex, card: move }
          ],
          playedCards: context.playedCards || [],
          voidInfo: context.voidInfo,
          tricksSoFar: [
            context.tricksSoFar?.team0 ?? 0,
            context.tricksSoFar?.team1 ?? 0
          ],
          aiFactory: this.aiFactory
        });

        totals[m] += this.evaluate(rollout.run(), context, myTeam, valuer);
      });
    }

    let best = 0;
    for (let m = 1; m < legal.length; m++) {
      if (totals[m] > totals[best]) best = m;
    }

    const chosen = legal[best];

    if (DEBUG_PLAY) {

      console.log("\n================ PLAY DECISION ================");
      console.log("Seat:", context.myIndex);
      console.log("Trump:", context.trump);
      console.log("Lead suit:", context.leadSuit ?? "(leading)");

      console.log("\nTrick so far:");
      (context.trickCards || []).forEach(t => {
        console.log(`Player ${t.player} -> ${cardStr(t.card)}`);
      });

      console.log("\nHand:", context.hand.map(cardStr).join(" "));
      console.log("Legal:", legal.map(cardStr).join(" "));

      console.log("\nAverage points per move:");
      legal.forEach((card, m) => {
        console.log(`${cardStr(card)} -> ${(totals[m] / this.simulations).toFixed(3)}`);
      });

      console.log("\nChosen:", cardStr(chosen));
      console.log("================================================\n");
    }

    return chosen;
  }

  // Value for our team, with trick margin as a small tiebreaker
  // (and the only signal if the maker is unknown)
  evaluate(tricks, context, myTeam, valuer = POINTS) {

    const margin = tricks[myTeam] - tricks[1 - myTeam];

    if (context.makerTeam === null || context.makerTeam === undefined) {
      return margin;
    }

    return valuer.value(pointsForTeam(
      tricks,
      context.makerTeam,
      context.alonePlayerIndex ?? null,
      myTeam
    )) + TRICK_TIEBREAK * valuer.pointValue * margin;
  }

  getLegalCards(hand, leadSuit, trump) {

    if (!leadSuit) return hand;

    const follow = hand.filter(c =>
      getEffectiveSuit(c, trump) === leadSuit
    );

    return follow.length ? follow : hand;
  }
}
