export const SEAT_ID = {
  0: "player-bottom",
  1: "player-left",
  2: "player-top",
  3: "player-right"
};

export function relativeSeat(seatIndex, mySeatIndex) {
  return (seatIndex - mySeatIndex + 4) % 4;
}

export function seatEl(seatIndex, mySeatIndex) {
  return document.getElementById(SEAT_ID[relativeSeat(seatIndex, mySeatIndex)]);
}
