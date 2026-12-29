import { fillCardFace, cardLabel } from "./cardElement.js";

let lastClicked = null;

// The card the player clicked most recently (used to shake a wrong card)
export function getLastClicked() {
  return lastClicked;
}

export default function renderHand(hand, socket, phase) {

  const bottomSeat = document.getElementById("player-bottom");
  const handContainer = bottomSeat.querySelector(".hand");

  handContainer.innerHTML = "";

  hand.forEach(card => {

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "card";
    btn.dataset.rank = card.rank;
    btn.dataset.suit = card.suit;
    btn.setAttribute("aria-label", `${phase === "discard" ? "Discard" : "Play"} ${cardLabel(card)}`);
    fillCardFace(btn, card);

    btn.onclick = () => {

      lastClicked = { rank: card.rank, suit: card.suit };

      if (phase === "discard") {

        hand = hand.filter(c =>
          !(c.rank === card.rank && c.suit === card.suit)
        );

        renderHand(hand, socket, phase);

        socket.emit("player_action", {
          type: "discard",
          card
        });

      } else {

        socket.emit("player_action", {
          type: "play_card",
          card
        });

      }
    };

    handContainer.appendChild(btn);
  });
}
