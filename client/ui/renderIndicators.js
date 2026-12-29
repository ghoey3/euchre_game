import { seatEl, relativeSeat } from "./seatMap.js";
import { updateSeatMarkers } from "./renderSeatMarkers.js";

let flashedFor = null;

// Marks a loner: "Alone" and "Sitting out" tags, plus a one-time burst and felt flash.
export function renderAloneIndicator(aloneIndex, mySeatIndex) {
  updateSeatMarkers({ alonePlayerIndex: aloneIndex ?? null, mySeatIndex });

  if (aloneIndex == null) {
    flashedFor = null;
    return;
  }

  if (flashedFor === aloneIndex) return;
  flashedFor = aloneIndex;

  const plate = seatEl(aloneIndex, mySeatIndex)?.querySelector(".nameplate");
  if (plate) {
    const burst = document.createElement("span");
    burst.className = "np-burst";
    burst.setAttribute("aria-hidden", "true");
    plate.appendChild(burst);
    setTimeout(() => burst.remove(), 3500);
  }

  const felt = document.querySelector("#table .felt");
  if (felt) {
    const side = { 0: "50% 90%", 1: "18% 50%", 2: "50% 10%", 3: "82% 50%" }[relativeSeat(aloneIndex, mySeatIndex)];
    const flash = document.createElement("div");
    flash.className = "felt-flash";
    flash.style.background = `radial-gradient(ellipse at ${side}, rgba(243,218,142,.9), rgba(243,218,142,0) 60%)`;
    felt.appendChild(flash);
    setTimeout(() => flash.remove(), 1800);
  }
}

// The halo goes on whoever acts next.
export function highlightActivePlayer(playerIndex, mySeatIndex) {
  clearActiveHighlight();
  if (playerIndex == null || mySeatIndex == null) return;
  seatEl(playerIndex, mySeatIndex)?.classList.add("is-turn");
}

export function clearActiveHighlight() {
  document.querySelectorAll(".seat.is-turn").forEach(s => s.classList.remove("is-turn"));
}
