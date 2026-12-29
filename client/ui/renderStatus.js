import { SUIT_SYMBOL, isRed } from "./cardElement.js";

// The status panel: scores (click for hand history), trump, and trick progress.
// Everything is drawn from client state; nothing here talks to the server.

let historyOpen = false;

const SUIT_TITLE = { hearts: "Hearts", diamonds: "Diamonds", clubs: "Clubs", spades: "Spades" };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function playerName(state, seatIndex) {
  const p = (state.players || []).find(pl => pl.seatIndex === seatIndex);
  if (!p) return `Seat ${seatIndex + 1}`;
  return seatIndex === state.mySeatIndex ? "You" : p.name;
}

function teamPlayers(state, team) {
  const mine = state.mySeatIndex != null && state.mySeatIndex % 2 === team;
  const seats = mine ? [state.mySeatIndex, (state.mySeatIndex + 2) % 4] : [team, team + 2];
  return seats.map(s => playerName(state, s)).join(" and ");
}

// Record a finished hand in state.history. Call before the round state resets.
export function recordHand(state, newScores) {
  const old = state.scores || { team0: 0, team1: 0 };
  const gain0 = newScores.team0 - old.team0;
  const gain1 = newScores.team1 - old.team1;
  if (gain0 <= 0 && gain1 <= 0) return;

  const team = gain0 > 0 ? 0 : 1;
  const points = team === 0 ? gain0 : gain1;
  const { makerTeam, trump, alonePlayerIndex, tricks } = state.round;
  const suit = trump ? SUIT_TITLE[trump].toLowerCase() : "";

  let text;
  if (makerTeam != null && team !== makerTeam) text = "Euchre";
  else if ((makerTeam === 0 ? tricks.team0 : tricks.team1) === 5) text = alonePlayerIndex != null ? `Loner march in ${suit}` : `March in ${suit}`;
  else text = `Made ${suit}`;

  state.history = state.history || [];
  state.history.push({ team, points, text, score: { ...newScores } });
}

export default function renderStatus(state) {
  const panel = document.getElementById("status-panel");
  if (!panel) return;
  panel.innerHTML = "";

  const myTeam = state.mySeatIndex != null ? state.mySeatIndex % 2 : 0;
  const teamColor = t => (t === myTeam ? "var(--us)" : "var(--them)");
  const names = state.teamNames || ["Team 1", "Team 2"];
  const scores = state.scores || { team0: 0, team1: 0 };

  panel.appendChild(el("div", "sp-note", "First to 10 wins"));

  /* ---- Scores: one button that opens the hand history ---- */
  const scoresBtn = el("button", "sp-scores");
  scoresBtn.type = "button";
  scoresBtn.setAttribute("aria-expanded", String(historyOpen));
  scoresBtn.setAttribute("aria-controls", "hand-history");

  for (const t of [myTeam, 1 - myTeam]) {
    const row = el("span", "sp-team");
    const dot = el("span", "team-dot");
    dot.style.background = teamColor(t);
    const who = el("span", "sp-team-names");
    who.append(el("span", "sp-team-name", names[t]), el("span", "sp-team-players", teamPlayers(state, t)));
    const score = el("span", "sp-score", String(scores[`team${t}`]));
    score.style.color = teamColor(t);
    row.append(dot, who, score);
    scoresBtn.appendChild(row);
  }

  const toggle = el("span", "sp-history-toggle", historyOpen ? "Hide hand history" : "Show hand history");
  toggle.insertAdjacentHTML("beforeend",
    `<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" style="transform: rotate(${historyOpen ? 180 : 0}deg)"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`);
  scoresBtn.appendChild(toggle);
  scoresBtn.classList.toggle("open", historyOpen);
  scoresBtn.onclick = () => { historyOpen = !historyOpen; renderStatus(state); };
  panel.appendChild(scoresBtn);

  if (historyOpen) {
    const list = el("div", "sp-history");
    list.id = "hand-history";
    const hands = state.history || [];
    if (!hands.length) list.appendChild(el("div", "sp-history-empty", "No hands played yet."));
    hands.forEach((h, i) => {
      const row = el("div", "sp-history-row");
      const dot = el("span", "team-dot");
      dot.style.background = teamColor(h.team);
      const what = el("span", "sp-history-text");
      what.append(dot, document.createTextNode(h.text));
      const pts = el("span", "sp-history-pts", `+${h.points}`);
      pts.style.color = teamColor(h.team);
      row.append(
        el("span", "sp-history-n", String(i + 1)),
        what,
        pts,
        el("span", "sp-history-running", `${h.score[`team${myTeam}`]}–${h.score[`team${1 - myTeam}`]}`)
      );
      list.appendChild(row);
    });
    panel.appendChild(list);
  }

  /* ---- Trump ---- */
  const trump = state.round?.trump;
  if (trump) {
    panel.appendChild(el("div", "sp-rule"));
    const block = el("div", "sp-trump");
    const chip = el("span", `sp-trump-card ${isRed(trump) ? "red" : "black"}`, SUIT_SYMBOL[trump]);
    chip.setAttribute("aria-hidden", "true");
    const text = el("div");
    text.appendChild(el("div", "sp-trump-title", `${SUIT_TITLE[trump]} are trump`));
    const caller = state.round.callerIndex;
    if (caller != null) {
      text.appendChild(el("div", "sp-trump-by", `${state.round.roundTwo ? "Called" : "Ordered up"} by ${caller === state.mySeatIndex ? "you" : playerName(state, caller)}`));
    }
    if (state.round.alonePlayerIndex != null) {
      text.appendChild(el("div", "sp-trump-alone", "Going alone"));
    }
    block.append(chip, text);
    panel.appendChild(block);

    /* ---- Trick progress ---- */
    const winners = state.round.trickWinners || [];
    const progress = el("div", "sp-tricks");
    const n = Math.min(winners.length + 1, 5);
    progress.appendChild(el("span", "sp-note", `Trick ${n} of 5`));
    const dots = el("span", "sp-trick-dots");
    const won = { us: 0, them: 0 };
    for (let i = 0; i < 5; i++) {
      const d = el("span", "sp-trick-dot");
      const w = winners[i];
      if (w != null) {
        d.style.background = teamColor(w % 2);
        d.style.borderColor = teamColor(w % 2);
        won[w % 2 === myTeam ? "us" : "them"]++;
      }
      dots.appendChild(d);
    }
    dots.setAttribute("role", "img");
    dots.setAttribute("aria-label", `Tricks won: you ${won.us}, them ${won.them}`);
    progress.appendChild(dots);
    panel.appendChild(progress);
  }
}
