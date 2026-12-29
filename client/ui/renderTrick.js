import { createCardEl } from "./cardElement.js";

// Each seat's card lands on its own side of the trick area, upright.
export const TRICK_SLOT = {
  0: "slot-bottom",
  1: "slot-left",
  2: "slot-top",
  3: "slot-right"
};

export default function renderTrick(state, mySeatIndex) {

  const trickArea = document.getElementById("trick-area");

  if (!state.trick || !state.trick.cards) return;

  const existingCards = trickArea.querySelectorAll(".trick-slot:not(.upcard-slot)").length;
  const plays = state.trick.cards;

  // Only render newly added cards
  for (let i = existingCards; i < plays.length; i++) {

    const play = plays[i];
    const relative = (play.player - mySeatIndex + 4) % 4;

    const slot = document.createElement("div");
    slot.className = `trick-slot ${TRICK_SLOT[relative]}`;

    const card = createCardEl(play.card, "trick-card");
    card.dataset.player = play.player;
    slot.appendChild(card);

    if (i === 0) {
      const note = document.createElement("span");
      note.className = "card-note";
      note.textContent = "Led";
      slot.appendChild(note);
    }

    trickArea.appendChild(slot);
  }
}
