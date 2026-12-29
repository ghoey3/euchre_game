import { seatEl } from "./seatMap.js";

// Tags on each nameplate: Dealer, Called, Alone, Sitting out.
// Callers pass only what changed; everything else is remembered.
const tagState = { dealerIndex: null, callerIndex: null, alonePlayerIndex: null, mySeatIndex: null };

export function updateSeatMarkers(changes) {
  for (const key of Object.keys(tagState)) {
    if (changes[key] !== undefined) tagState[key] = changes[key];
  }

  const { dealerIndex, callerIndex, alonePlayerIndex, mySeatIndex } = tagState;
  if (mySeatIndex == null) return;

  const partnerOut = alonePlayerIndex == null ? null : (alonePlayerIndex + 2) % 4;

  for (let seatIndex = 0; seatIndex < 4; seatIndex++) {
    const seat = seatEl(seatIndex, mySeatIndex);
    const slot = seat?.querySelector(".np-tags");
    if (!slot) continue;

    const tags = [];
    if (seatIndex === partnerOut) tags.push(["Sitting out", "tag-out"]);
    else if (seatIndex === dealerIndex) tags.push(["Dealer", "tag-dealer"]);
    if (seatIndex === alonePlayerIndex) tags.push(["Alone", "tag-alone"]);
    else if (seatIndex === callerIndex) tags.push(["Called", "tag-called"]);

    slot.innerHTML = "";
    for (const [text, cls] of tags) {
      const tag = document.createElement("span");
      tag.className = `np-tag ${cls}`;
      tag.textContent = text;
      slot.appendChild(tag);
    }

    seat.classList.toggle("is-sitting-out", seatIndex === partnerOut);
  }
}

export function clearSeatMarkers() {
  updateSeatMarkers({ dealerIndex: null, callerIndex: null, alonePlayerIndex: null });
}
