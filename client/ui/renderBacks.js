export default function renderBacks(seatId, count) {
  const seat = document.getElementById(seatId);
  if (!seat) return;

  const handContainer = seat.querySelector(".hand");
  if (!handContainer) return;

  handContainer.innerHTML = "";
  handContainer.setAttribute("aria-label", `${count} cards`);

  for (let i = 0; i < count; i++) {
    const div = document.createElement("div");
    div.className = "card back";
    handContainer.appendChild(div);
  }
}
