import { createDeck, shuffle } from "../../engine/deck.js";
import { determineTrickWinner } from "../../engine/trickLogic.js";
import { getEffectiveSuit } from "../../engine/cardUtils.js";
import { scoreHand } from "../../engine/scoring.js";

export default class AIGameEngine {
  constructor(players, options = {}) {
    this.players = players;
    this.winningScore = options.winningScore ?? 10;
    this.trackStats = options.trackStats ?? false;

    this.dealerIndex = options.dealerIndex ?? 0;
    this.scores = { team0: 0, team1: 0 };

    if (this.trackStats) {
      this.resetStats();
    }
  }

  /* ============================= */
  /* ========= GAME LOOP ========= */
  /* ============================= */

  playGame() {
    this.scores = { team0: 0, team1: 0 };

    while (!this.isGameOver()) {
      this.playRound();
      this.rotateDealer();
    }

    if (this.trackStats) {
      if (this.scores.team0 > this.scores.team1) {
        this.stats.team0Wins++;
      } else {
        this.stats.team1Wins++;
      }
    }

    return this.scores;
  }

  isGameOver() {
    return (
      this.scores.team0 >= this.winningScore ||
      this.scores.team1 >= this.winningScore
    );
  }

  rotateDealer() {
    this.dealerIndex = (this.dealerIndex + 1) % 4;
  }

  getTeam(playerIndex) {
    return playerIndex % 2;
  }

  /* ============================= */
  /* ========= ROUND LOGIC ======= */
  /* ============================= */
  playRound() {
    if (this.trackStats) this.stats.totalRounds++;

    this.upcardTaken = false;
    this.discardedCard = null;
    this.bids = []; // public bidding history: { seat, round, call, suit?, alone, forced? }

    const deck = shuffle(createDeck());
    const hands = this.dealCards(deck);
    const upcard = deck.pop();

    let trump = null;
    let makerTeam = null;
    let alonePlayerIndex = null;

    /* ============================= */
    /* ===== FIRST ROUND BIDDING === */
    /* ============================= */

    for (let i = 1; i <= 4; i++) {
        const playerIndex = (this.dealerIndex + i) % 4;

        const context = {
        phase: "order_up",
        hand: hands[playerIndex],
        upcard,
        dealerIndex: this.dealerIndex,
        myIndex: playerIndex,
        score: this.scores,
        bids: [...this.bids]
        };

        const action = this.players[playerIndex].getAction(context);

        /* -------- VALIDATE ACTION -------- */

        if (!action || action.type !== "order_up") {
        throw new Error(
            `Player ${playerIndex} returned invalid order_up action`
        );
        }

        if (typeof action.call !== "boolean") {
        throw new Error(
            `Player ${playerIndex} order_up missing call boolean`
        );
        }

        this.bids.push({ seat: playerIndex, round: 1, call: action.call, alone: !!action.alone });

        if (!action.call) continue;

        /* -------- APPLY ORDER UP -------- */

        trump = upcard.suit;
        makerTeam = this.getTeam(playerIndex);
        alonePlayerIndex = action.alone ? playerIndex : null;

        if (this.trackStats && action.alone) {
        this.stats.aloneCalls++;
        }

        /* -------- DEALER PICKUP -------- */

        hands[this.dealerIndex].push(upcard);

        const discard = this.players[this.dealerIndex].getAction({
        phase: "discard",
        hand: hands[this.dealerIndex],
        trump,
        upcard,
        dealerIndex: this.dealerIndex,
        myIndex: this.dealerIndex,
        makerTeam,
        alonePlayerIndex,
        bids: [...this.bids],
        score: this.scores
        });

        /* -------- VALIDATE DISCARD -------- */

        if (!discard || discard.type !== "discard") {
        throw new Error("Dealer returned invalid discard action");
        }

        if (!discard.card) {
        throw new Error("Dealer discard missing card");
        }

        const discardIndex = hands[this.dealerIndex].findIndex(
        c =>
            c.rank === discard.card.rank &&
            c.suit === discard.card.suit
        );

        if (discardIndex === -1) {
        throw new Error(
            "Dealer attempted to discard a card not in hand"
        );
        }

        hands[this.dealerIndex].splice(discardIndex, 1);
        this.upcardTaken = true;
        this.discardedCard = discard.card;

        break;
    }

    /* ============================= */
    /* ===== SECOND ROUND BIDDING == */
    /* ============================= */

    if (!trump) {
        for (let i = 1; i <= 4; i++) {
        const playerIndex = (this.dealerIndex + i) % 4;

        const baseContext = {
            hand: hands[playerIndex],
            upcard,
            dealerIndex: this.dealerIndex,
            myIndex: playerIndex,
            score: this.scores,
            bids: [...this.bids]
        };

        let action = this.players[playerIndex].getAction({
            ...baseContext,
            phase: "call_trump"
        });

        if (!action || action.type !== "call_trump") {
            throw new Error(
            `Player ${playerIndex} returned invalid call_trump action`
            );
        }

        if (i === 4 && !action.call) {
            action = this.players[playerIndex].getAction({
            ...baseContext,
            phase: "call_trump_forced"
            });

            if (!action || action.type !== "call_trump_forced") {
            throw new Error(
                `Dealer ${playerIndex} returned invalid forced call`
            );
            }

            action.call = true; // forced must call
            action.forced = true;
        }

        this.bids.push({
            seat: playerIndex, round: 2, call: action.call,
            suit: action.suit, alone: !!action.alone, forced: !!action.forced
        });

        if (!action.call) continue;

        if (!action.suit) {
            throw new Error(
            `Player ${playerIndex} called trump without suit`
            );
        }

        if (action.suit === upcard.suit) {
            throw new Error(
            `Illegal trump call: cannot call upcard suit in second round`
            );
        }

        trump = action.suit;
        makerTeam = this.getTeam(playerIndex);
        alonePlayerIndex = action.alone ? playerIndex : null;

        if (this.trackStats && action.alone) {
            this.stats.aloneCalls++;
        }

        break;
        }
    }

    /* ============================= */
    /* ===== SAFETY CHECK ========= */
    /* ============================= */

    if (!trump) {
        throw new Error("No trump selected after bidding phase");
    }

    /* ============================= */
    /* ===== PLAY TRICKS ========== */
    /* ============================= */

    const tricksWon = this.playTricks(
        hands,
        trump,
        alonePlayerIndex,
        makerTeam,
        upcard
    );

    this.scoreRound(tricksWon, makerTeam, alonePlayerIndex);
    }

  /* ============================= */
  /* ========= TRICKS ============ */
  /* ============================= */

  playTricks(hands, trump, alonePlayerIndex, makerTeam, upcard) {

    let leader = (this.dealerIndex + 1) % 4;
    const tricksWon = [0, 0];

    // Public information every player can track
    const playedCards = [];
    const playedBy = { 0: [], 1: [], 2: [], 3: [] };
    const voidInfo = { 0:{},1:{},2:{},3:{} };

    const partnerIndex =
      alonePlayerIndex !== null
        ? (alonePlayerIndex + 2) % 4
        : null;

    for (let trick = 0; trick < 5; trick++) {

      const trickCards = [];
      let leadSuit = null;

      const playOrder = [];
      for (let i = 0; i < 4; i++) {
        const p = (leader + i) % 4;
        if (p !== partnerIndex) playOrder.push(p);
      }

      for (let playerIndex of playOrder) {

        const action = this.players[playerIndex].getAction({
          phase: "play_card",
          hand: hands[playerIndex],
          trump,
          trickCards: [...trickCards],
          leadSuit,
          playedCards: [...playedCards],
          playedBy: { 0: [...playedBy[0]], 1: [...playedBy[1]], 2: [...playedBy[2]], 3: [...playedBy[3]] },
          bids: this.bids,
          trickLeader: leader,
          myIndex: playerIndex,
          dealerIndex: this.dealerIndex,
          upcard,
          upcardTaken: this.upcardTaken,
          discardedCard:
            playerIndex === this.dealerIndex ? this.discardedCard : null,
          alonePlayerIndex,
          voidInfo: JSON.parse(JSON.stringify(voidInfo)),
          tricksSoFar: {
            team0: tricksWon[0],
            team1: tricksWon[1]
          },
          makerTeam,
          score: this.scores
        });

        if (!action || action.type !== "play_card" || !action.card) {
          throw new Error(`Invalid play from player ${playerIndex}`);
        }

        const card = action.card;
        const hand = hands[playerIndex];

        const cardIndex = hand.findIndex(
          c => c.rank === card.rank && c.suit === card.suit
        );

        if (cardIndex === -1) {
          throw new Error(`Illegal play: player ${playerIndex} does not have card`);
        }

        const effective = getEffectiveSuit(card, trump);

        if (leadSuit) {

          const hasLeadSuit = hand.some(
            c => getEffectiveSuit(c, trump) === leadSuit
          );

          if (hasLeadSuit && effective !== leadSuit) {
            throw new Error(`Illegal play: player ${playerIndex} failed to follow suit`);
          }

          if (effective !== leadSuit) {
            voidInfo[playerIndex][leadSuit] = true;
          }
        }

        hand.splice(cardIndex, 1);

        if (!leadSuit) {
          leadSuit = effective;
        }

        trickCards.push({ player: playerIndex, card });
        playedCards.push(card);
        playedBy[playerIndex].push(card);
      }

      const winnerOffset = determineTrickWinner(
        trickCards.map(t => t.card),
        leadSuit,
        trump
      );

      const winner = trickCards[winnerOffset].player;

      tricksWon[this.getTeam(winner)]++;
      leader = winner;
    }

    return tricksWon;
  }
  /* ============================= */
  /* ========= SCORING =========== */
  /* ============================= */

  scoreRound(tricksWon, makerTeam, alonePlayerIndex) {
    const { team, points } = scoreHand(tricksWon, makerTeam, alonePlayerIndex);
    const makerTricks = tricksWon[makerTeam];

    this.scores[`team${team}`] += points;

    if (!this.trackStats) return;

    if (makerTricks === 5) {
      this.stats.sweeps++;
      if (alonePlayerIndex !== null) this.stats.aloneSweeps++;
    } else if (makerTricks >= 3) {
      if (alonePlayerIndex !== null) this.stats.aloneWins++;
    } else {
      this.stats.euchres++;
      if (alonePlayerIndex !== null) this.stats.aloneEuchres++;
    }
  }

  /* ============================= */
  /* ========= HELPERS =========== */
  /* ============================= */

  dealCards(deck) {
    const hands = { 0:[],1:[],2:[],3:[] };

    for (let i = 0; i < 5; i++) {
      for (let j = 1; j <= 4; j++) {
        const playerIndex = (this.dealerIndex + j) % 4;
        hands[playerIndex].push(deck.pop());
      }
    }

    return hands;
  }

  removeCardFromHand(hand, card) {
    const index = hand.findIndex(
      c => c.rank === card.rank && c.suit === card.suit
    );

    if (index === -1) {
      throw new Error("Invalid card removal");
    }

    hand.splice(index, 1);
  }

  /* ============================= */
  /* ========= STATS ============= */
  /* ============================= */

  resetStats() {
    this.stats = {
      totalRounds: 0,
      team0Wins: 0,
      team1Wins: 0,
      sweeps: 0,
      euchres: 0,
      aloneCalls: 0,
      aloneSweeps: 0,
      aloneWins: 0,
      aloneEuchres: 0
    };
  }

  getStats() {
    return this.trackStats ? this.stats : null;
  }
  resetGame() {
    this.scores = { team0: 0, team1: 0 };
  }
}