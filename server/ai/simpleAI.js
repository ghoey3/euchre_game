import BaseAI from "./baseAI.js";
import {
  getEffectiveSuit,
  getCardPower,
  isRightBower,
  isLeftBower,
  rankValue
} from "../engine/cardUtils.js";

import { createDeck } from "../engine/deck.js";

const SUITS = ["hearts","diamonds","clubs","spades"];
const DECK = createDeck();

const sameCard = (a, b) => a.rank === b.rank && a.suit === b.suit;
const power = (card, leadSuit, trump) => getCardPower(card, leadSuit ?? getEffectiveSuit(card, trump), trump);

function countSuit(hand, suit, trump) {
  return hand.filter(c => getEffectiveSuit(c,trump)===suit).length;
}

function isAce(card) {
  return card.rank === "A";
}

function getLowest(cards, trump) {
  return cards.reduce((a,b)=>{
    if(!a) return b;
    return getCardPower(b,getEffectiveSuit(b,trump),trump)
      < getCardPower(a,getEffectiveSuit(a,trump),trump) ? b : a;
  },null);
}

function getHighest(cards, trump) {
  return cards.reduce((a,b)=>{
    if(!a) return b;
    return getCardPower(b,getEffectiveSuit(b,trump),trump)
      > getCardPower(a,getEffectiveSuit(a,trump),trump) ? b : a;
  },null);
}

export default class SimpleAI extends BaseAI {

  evaluateHand(hand, trump) {

    let score = 0;
    let trumpCount = 0;

    for (const c of hand) {

      if (isRightBower(c,trump)) score += 35;
      else if (isLeftBower(c,trump)) score += 30;
      else if (getEffectiveSuit(c,trump)===trump) score += 18 + rankValue(c.rank);
      else if (c.rank==="A") score += 14;
      else if (c.rank==="K") score += 7;
      else score += 2;

      if (getEffectiveSuit(c,trump)===trump) trumpCount++;
    }

    score += trumpCount * 5;

    // void bonus
    for (const s of SUITS) {
      if (s===trump) continue;
      if (countSuit(hand,s,trump)===0) score += 6;
    }

    return score;
  }

  orderUp(context) {

    const trump = context.upcard.suit;
    let score = this.evaluateHand(context.hand,trump);

    const trumps = context.hand.filter(c=>getEffectiveSuit(c,trump)===trump);

    if (trumps.length>=3) score += 12;
    if (trumps.some(c=>isRightBower(c,trump))) score += 10;

    // The upcard joins the dealer's hand: worth more when it's our side's
    const { dealerIndex, myIndex } = context;
    if (dealerIndex != null && myIndex != null) {
      score += (dealerIndex % 2 === myIndex % 2) ? 10 : -10;
    }

    return {
      call: score>=95,
      alone: score>=125
    };
  }

  callTrump(context) {

    let bestSuit=null;
    let bestScore=-Infinity;

    for(const s of SUITS) {
      if(s===context.upcard.suit) continue;
      const sc=this.evaluateHand(context.hand,s);
      if(sc>bestScore){bestScore=sc;bestSuit=s;}
    }

    return {
      call: bestScore>=95,
      suit: bestSuit,
      alone: bestScore>=125
    };
  }

  callTrumpForced(context) {

    return this.callTrump(context);
  }

  getDiscard(context) {

    const {hand,trump}=context;

    const nonTrump=hand.filter(c=>getEffectiveSuit(c,trump)!==trump);

    // prefer discarding singleton garbage
    for(const c of nonTrump) {
      const s=getEffectiveSuit(c,trump);
      if(countSuit(hand,s,trump)===1 && c.rank!=="A") {
        return {type:"discard",card:c};
      }
    }

    if(nonTrump.length) {
      return {type:"discard",card:getLowest(nonTrump,trump)};
    }

    return {type:"discard",card:getLowest(hand,trump)};
  }

  // Is this our highest trump also the highest trump nobody has played yet?
  holdsBossTrump(hand, trump, playedCards) {
    const myTrumps = hand.filter(c => getEffectiveSuit(c, trump) === trump);
    if (!myTrumps.length) return false;
    const top = getHighest(myTrumps, trump);
    const outstanding = DECK.filter(c =>
      getEffectiveSuit(c, trump) === trump &&
      !hand.some(h => sameCard(h, c)) &&
      !playedCards.some(p => sameCard(p, c))
    );
    return outstanding.every(c => power(c, trump, trump) < power(top, trump, trump));
  }

  chooseLead(context) {

    const { hand, trump, myIndex, makerTeam, alonePlayerIndex } = context;
    const playedCards = context.playedCards || [];

    const isMaker = (myIndex % 2) === makerTeam;
    const trumps = hand.filter(c => getEffectiveSuit(c, trump) === trump);
    const offSuit = hand.filter(c => getEffectiveSuit(c, trump) !== trump);
    const aces = offSuit.filter(isAce);

    // Makers pull trump while they hold the highest one left
    if (isMaker && (trumps.length >= 2 || alonePlayerIndex === myIndex) &&
        this.holdsBossTrump(hand, trump, playedCards)) {
      return getHighest(trumps, trump);
    }

    // Cash off-suit aces, shortest suit first
    if (aces.length) {
      return aces.reduce((a, b) =>
        countSuit(hand, getEffectiveSuit(b, trump), trump) <
        countSuit(hand, getEffectiveSuit(a, trump), trump) ? b : a);
    }

    // A maker with only trump left leads it; defenders avoid leading trump
    if (!offSuit.length) return getHighest(trumps, trump);
    if (isMaker && trumps.length >= 3) return getHighest(trumps, trump);

    return getLowest(offSuit, trump);
  }

  playCard(context) {

    const {hand,leadSuit,trump,trickCards,myIndex}=context;

    if (!leadSuit) return this.chooseLead(context);

    const legal = hand.filter(c=>getEffectiveSuit(c,trump)===leadSuit);
    const cards = legal.length?legal:hand;

    let best = null;
    for (const t of trickCards) {
      if (!best || power(t.card, leadSuit, trump) > power(best.card, leadSuit, trump)) best = t;
    }
    const bestPower = best ? power(best.card, leadSuit, trump) : -1;
    const partnerWinning = best && best.player % 2 === myIndex % 2;

    // Throw away the least useful card: an off-suit loser before a trump
    const throwAway = () => {
      const offSuit = cards.filter(c => getEffectiveSuit(c, trump) !== trump);
      return getLowest(offSuit.length ? offSuit : cards, trump);
    };

    // Partner already has it: don't overtake
    if (partnerWinning) return throwAway();

    // Win as cheaply as possible
    const winners = cards.filter(c => power(c, leadSuit, trump) > bestPower);
    if (winners.length) return getLowest(winners, trump);

    return throwAway();
  }

  getAction(context) {

    switch(context.phase) {

      case "play_card":
        return {type:"play_card",card:this.playCard(context)};

      case "order_up":
        return {type:"order_up",...this.orderUp(context)};

      case "call_trump":
        return {type:"call_trump",...this.callTrump(context)};

      case "call_trump_forced":
        return {type:"call_trump_forced",...this.callTrumpForced(context)};

      case "discard":
        return this.getDiscard(context);

      default:
        throw new Error("Unknown phase: "+context.phase);
    }
  }
}