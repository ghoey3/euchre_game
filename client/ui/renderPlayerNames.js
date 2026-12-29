import { seatEl } from "./seatMap.js";

// Fills each seat's nameplate: team dot, name, and a slot for tags.
export function renderPlayerNames(players, mySeatIndex) {
  if (!players || mySeatIndex == null) return;

  players.forEach(player => {
    const seat = seatEl(player.seatIndex, mySeatIndex);
    if (!seat) return;

    const mine = player.seatIndex % 2 === mySeatIndex % 2;
    seat.classList.toggle("team-us", mine);
    seat.classList.toggle("team-them", !mine);

    const plate = seat.querySelector(".nameplate");
    const name = player.seatIndex === mySeatIndex ? `${player.name} (you)` : player.name;

    plate.innerHTML = "";
    const dot = document.createElement("span");
    dot.className = "team-dot";
    dot.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "np-name";
    label.textContent = name;
    const tags = document.createElement("span");
    tags.className = "np-tags";
    plate.append(dot, label, tags);
  });
}
