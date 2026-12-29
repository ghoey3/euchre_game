import { createCardEl } from "./cardElement.js";
import { TRICK_SLOT } from "./renderTrick.js";

// The upcard sits face up in the dealer's spot on the table during bidding.
export function renderUpcard(upcard, dealerIndex, mySeatIndex) {
  document.querySelectorAll(".upcard-slot").forEach(el => el.remove());
  if (!upcard || dealerIndex == null) return;

  const relative = (dealerIndex - mySeatIndex + 4) % 4;

  const slot = document.createElement("div");
  slot.className = `trick-slot upcard-slot ${TRICK_SLOT[relative]}`;
  slot.appendChild(createCardEl(upcard, "upcard"));

  document.getElementById("trick-area").appendChild(slot);
}

export function clearUpcard() {
  const slot = document.querySelector(".upcard-slot");

  if (!slot) return;

  slot.classList.add("fade-out");

  setTimeout(() => {
    slot.remove();
  }, 400);
}
