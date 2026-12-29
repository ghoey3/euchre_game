// One place that builds a card face, so the hand, trick, upcard and cut card match.
export const SUIT_SYMBOL = { hearts: "♥", diamonds: "♦", clubs: "♣", spades: "♠" };
export const SUIT_NAME = { hearts: "hearts", diamonds: "diamonds", clubs: "clubs", spades: "spades" };

const RANK_NAME = { "9": "Nine", "10": "Ten", J: "Jack", Q: "Queen", K: "King", A: "Ace" };

export function cardLabel(card) {
  return `${RANK_NAME[card.rank] ?? card.rank} of ${SUIT_NAME[card.suit]}`;
}

export function isRed(suit) {
  return suit === "hearts" || suit === "diamonds";
}

export function fillCardFace(el, card) {
  const symbol = SUIT_SYMBOL[card.suit];
  el.classList.add(isRed(card.suit) ? "red" : "black");
  el.innerHTML = `
    <span class="ix" aria-hidden="true"><span class="rk">${card.rank}</span><span class="su">${symbol}</span></span>
    <span class="mid" aria-hidden="true">${symbol}</span>
  `;
  return el;
}

export function createCardEl(card, className = "") {
  const el = document.createElement("div");
  el.className = `card ${className}`.trim();
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", cardLabel(card));
  return fillCardFace(el, card);
}
