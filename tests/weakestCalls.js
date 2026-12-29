// Plays Monte vs SimpleAI games and prints the weakest hands Monte chose to
// call trump with (stick-the-dealer excluded), with its EVs and the outcome.
//
// usage: node tests/weakestCalls.js [games=100] [show=8] [--full]
//   --full  use MonteCarloAI's default simulation counts (slower)
//   --json=<file>  also write every recorded call (weakest first) as JSON
//   NO_COLOR=1 / FORCE_COLOR=1 turn colors off / on

import AIGameEngine from "../server/ai/simulation/AIGameEngine.js";
import MonteCarloAI from "../server/ai/monteCarloAI.js";
import SimpleAI from "../server/ai/simpleAI.js";
import TacticalPlayoutAI from "../server/ai/tacticalPlayoutAI.js";
import { getEffectiveSuit, isRightBower, isLeftBower } from "../server/engine/cardUtils.js";
import { scoreHand } from "../server/engine/scoring.js";
import { writeFileSync } from "node:fs";

const args = process.argv.slice(2).filter(a => !a.startsWith("--"));
const NUM_GAMES = Number(args[0] ?? 100);
const SHOW = Number(args[1] ?? 8);
const FULL = process.argv.includes("--full");
const JSON_FILE = process.argv.find(a => a.startsWith("--json="))?.slice("--json=".length);

const SIMS = FULL
  ? {}
  : { simulationsPerMove: 50, simulationsPerOrderUp: 150, simulationsPerDiscard: 50 };

/* ================= TERMINAL STYLE ================= */

const COLOR = (process.stdout.isTTY || process.env.FORCE_COLOR) && !process.env.NO_COLOR;
const style = code => text => COLOR ? `\x1b[${code}m${text}\x1b[0m` : text;

const bold = style("1");
const dim = style("2");
const red = style("31");
const green = style("32");
const yellow = style("33");
const cyan = style("36");
const inverse = style("7");

const SUIT_SYMBOL = { hearts: "♥", diamonds: "♦", clubs: "♣", spades: "♠" };
const RED_SUITS = new Set(["hearts", "diamonds"]);

const visibleLength = s => s.replace(/\x1b\[[0-9;]*m/g, "").length;
const pad = (s, width) => s + " ".repeat(Math.max(0, width - visibleLength(s)));

function suitStr(suit) {
  const sym = SUIT_SYMBOL[suit];
  return RED_SUITS.has(suit) ? red(sym) : sym;
}

// Trump cards are shown inverted so they stand out
function cardStr(card, trump) {
  const text = `${card.rank}${SUIT_SYMBOL[card.suit]}`;
  const colored = RED_SUITS.has(card.suit) ? red(text) : text;
  return trump && getEffectiveSuit(card, trump) === trump
    ? inverse(bold(` ${colored} `))
    : ` ${colored} `;
}

const WIDTH = 66;

function box(title, lines) {
  const top = `╭─ ${title} ` + "─".repeat(Math.max(0, WIDTH - visibleLength(title) - 4)) + "╮";
  const body = lines.map(l => `│ ${pad(l, WIDTH - 2)}│`);
  const bottom = "╰" + "─".repeat(WIDTH - 1) + "╯";
  return [top, ...body, bottom].join("\n");
}

/* ================= HAND ANALYSIS ================= */

const evaluator = new TacticalPlayoutAI();

const SEAT_NAMES = {
  1: "left of dealer",
  2: "dealer's partner",
  3: "right of dealer",
  4: "dealer"
};

function biddingPosition(seat, dealer) {
  return ((seat - dealer + 3) % 4) + 1;
}

// The hand the caller will actually play: a dealer ordering it up
// picks up the upcard and discards
function playingHand(call) {
  const { hand, upcard, myIndex, dealerIndex } = call.context;

  if (call.round !== 1 || myIndex !== dealerIndex) return hand;

  const withUpcard = [...hand, upcard];
  const discard = evaluator.chooseDiscard(withUpcard, call.trump);
  return withUpcard.filter(c => c !== discard);
}

function describeTrump(hand, trump) {
  const trumps = hand.filter(c => getEffectiveSuit(c, trump) === trump);
  const bowers = [
    trumps.some(c => isRightBower(c, trump)) && "right",
    trumps.some(c => isLeftBower(c, trump)) && "left"
  ].filter(Boolean);

  return `${trumps.length} trump` + (bowers.length ? ` (${bowers.join(" + ")} bower)` : ", no bowers");
}

/* ================= RECORDING ================= */

const calls = [];

class RecordingEngine extends AIGameEngine {

  playRound() {
    this.roundCall = null;
    super.playRound();
  }

  scoreRound(tricksWon, makerTeam, alonePlayerIndex) {
    if (this.roundCall) {
      this.roundCall.result = {
        makerTricks: tricksWon[makerTeam],
        ...scoreHand(tricksWon, makerTeam, alonePlayerIndex)
      };
    }
    super.scoreRound(tricksWon, makerTeam, alonePlayerIndex);
  }
}

function recordingMonte(engineRef) {

  // Points objective so the EVs shown are expected points, not win probability
  const monte = new MonteCarloAI({ ...SIMS, objective: "points" });
  const decide = monte.getAction.bind(monte);

  monte.getAction = context => {

    const action = decide(context);
    const round = context.phase === "order_up" ? 1 : context.phase === "call_trump" ? 2 : null;

    // A round-2 dealer can't pass, so that call is stick-the-dealer too
    const stuck = round === 2 && context.myIndex === context.dealerIndex;

    if (round && action.call && !stuck) {

      const call = {
        round,
        // The engine's hand array is live and empties as cards are played
        context: { ...context, hand: [...context.hand], score: { ...context.score } },
        trump: round === 1 ? context.upcard.suit : action.suit,
        alone: !!action.alone,
        bid: monte.lastBid
      };

      call.strength = evaluator.evaluateHand(playingHand(call), call.trump);

      engineRef.engine.roundCall = call;
      calls.push(call);
    }

    return action;
  };

  return monte;
}

/* ================= OUTPUT ================= */

function bidLabel(option, round) {
  if (!option.call) return "pass";
  const what = round === 1 ? "order" : suitStr(option.suit);
  return option.alone ? `${what} alone` : what;
}

function evLines(call) {

  const { options, evs, decision } = call.bid;

  const cells = options.map((o, i) => {
    const ev = evs[i] >= 0 ? `+${evs[i].toFixed(2)}` : evs[i].toFixed(2);
    const text = `${bidLabel(o, call.round)} ${ev}`;
    return o === decision ? bold(yellow(`▶ ${text}`)) : dim(`  ${text}`);
  });

  const lines = [];
  for (let i = 0; i < cells.length; i += 3) {
    lines.push(cells.slice(i, i + 3).map(c => pad(c, 18)).join(""));
  }
  return lines;
}

function resultLine(call) {

  const r = call.result;
  const myTeam = call.context.myIndex % 2;

  if (!r) return dim("(round did not finish)");

  const signed = r.team === myTeam ? `+${r.points}` : `−${r.points}`;

  if (r.team !== myTeam) return red(bold(`Euchred — ${r.makerTricks} tricks, ${signed}`));
  if (r.makerTricks === 5) return green(bold(`March — 5 tricks, ${signed}`));
  return green(`Made it — ${r.makerTricks} tricks, ${signed}`);
}

function render(call, rank) {

  const { context, trump } = call;
  const pos = biddingPosition(context.myIndex, context.dealerIndex);
  const myTeam = context.myIndex % 2;
  const us = context.score[`team${myTeam}`];
  const them = context.score[`team${1 - myTeam}`];
  const hand = playingHand(call);

  const kind = call.round === 1
    ? (pos === 4 ? "picked it up" : "ordered it up")
    : `called ${suitStr(trump)}`;

  const lines = [
    `${bold(SEAT_NAMES[pos])} · round ${call.round} · ${kind}${call.alone ? bold(yellow(" ALONE")) : ""} · score ${us}–${them}`,
    "",
    `${dim("Upcard ")} ${cardStr(context.upcard, null)}   ${dim("Trump")} ${suitStr(trump)}`,
    `${dim("Hand   ")} ${hand.map(c => cardStr(c, trump)).join("")}${call.round === 1 && pos === 4 ? dim("  after pickup") : ""}`,
    `${dim("        ")}${describeTrump(hand, trump)} · strength ${cyan(bold(call.strength))} ${dim("(SimpleAI: 95+)")}`
  ];

  if (call.round === 1 && pos !== 4) {
    lines.push(dim(`         dealer ${pos === 2 ? "(partner)" : "(opponent)"} picks up the upcard`));
  }

  lines.push("", dim("Monte's expected points:"), ...evLines(call), "", resultLine(call));

  return box(`#${rank} weakest call`, lines);
}

/* ================= RUN ================= */

console.log(bold(`\nPlaying ${NUM_GAMES} games (Monte vs SimpleAI, ${FULL ? "default" : "reduced"} simulations)...\n`));

for (let i = 0; i < NUM_GAMES; i++) {

  const monteTeam = i % 2;
  const engineRef = {};

  const players = [0, 1, 2, 3].map(seat =>
    seat % 2 === monteTeam ? recordingMonte(engineRef) : new SimpleAI()
  );

  engineRef.engine = new RecordingEngine(players, { dealerIndex: Math.floor(i / 2) % 4 });
  engineRef.engine.playGame();

  if ((i + 1) % 25 === 0) process.stdout.write(dim(`  ${i + 1} games done\n`));
}

const finished = calls.filter(c => c.result);
const ranked = [...finished].sort((a, b) => a.strength - b.strength);

const euchreRate = list =>
  list.length
    ? `${(100 * list.filter(c => c.result.team !== c.context.myIndex % 2).length / list.length).toFixed(0)}%`
    : "n/a";

const weakest10 = ranked.slice(0, Math.max(1, Math.round(ranked.length / 10)));

console.log("\n" + box("Summary", [
  `Monte calls recorded (stick-the-dealer excluded): ${bold(finished.length)}`,
  `Euchre rate, all calls:          ${bold(euchreRate(finished))}`,
  `Euchre rate, weakest 10% (${weakest10.length}):   ${bold(euchreRate(weakest10))}`,
  `Strength range: ${ranked[0]?.strength ?? "-"} – ${ranked.at(-1)?.strength ?? "-"}`
]) + "\n");

ranked.slice(0, SHOW).forEach((call, i) => console.log(render(call, i + 1) + "\n"));

if (JSON_FILE) {

  const plain = c => `${c.rank}${SUIT_SYMBOL[c.suit]}`;

  const upcardGoesTo = call => {
    if (call.round !== 1) return "none";
    const { myIndex, dealerIndex } = call.context;
    if (myIndex === dealerIndex) return "self";
    return myIndex % 2 === dealerIndex % 2 ? "partner" : "opponent";
  };

  const records = ranked.map(call => {
    const myTeam = call.context.myIndex % 2;
    return {
      strength: call.strength,
      round: call.round,
      seat: SEAT_NAMES[biddingPosition(call.context.myIndex, call.context.dealerIndex)],
      upcardGoesTo: upcardGoesTo(call),
      upcard: plain(call.context.upcard),
      trump: call.trump,
      alone: call.alone,
      hand: call.context.hand.map(plain),
      playingHand: playingHand(call).map(plain),
      trumpSummary: describeTrump(playingHand(call), call.trump),
      score: { us: call.context.score[`team${myTeam}`], them: call.context.score[`team${1 - myTeam}`] },
      evs: call.bid.options.map((o, i) => ({
        option: o.call ? `${o.suit ?? "order"}${o.alone ? " alone" : ""}` : "pass",
        ev: Number(call.bid.evs[i].toFixed(3)),
        chosen: o === call.bid.decision
      })),
      result: {
        makerTricks: call.result.makerTricks,
        points: call.result.team === myTeam ? call.result.points : -call.result.points
      }
    };
  });

  writeFileSync(JSON_FILE, JSON.stringify(records, null, 2));
  console.log(dim(`Wrote ${records.length} calls to ${JSON_FILE}`));
}
