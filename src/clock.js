// The day and its clock, shared by the game and the server (no other imports, so the Worker can use it too).
// A day is DAY_LENGTH seconds of world time: 6:00 to 20:00 takes DAY_PART of it, the night the rest, so an hour of
// night is shorter (36 s) than an hour of day (60 s).
export const DAY_LENGTH = 20 * 60;
export const DAY_PART = 0.7;
export const SLEEP_HOURS = 7;      // how far a sleep moves the clock
const mod = (x, n) => ((x % n) + n) % n;

export const phaseAt = (ms) => mod(ms / 1000 / DAY_LENGTH + 0.05, 1);  // 0 = sunrise, DAY_PART = sunset
export const phaseHours = (p) => (p < DAY_PART ? (p / DAY_PART) * 14 : 14 + ((p - DAY_PART) / (1 - DAY_PART)) * 10); // hours since 6:00
export const hoursPhase = (h) => (h < 14 ? (h / 14) * DAY_PART : DAY_PART + ((h - 14) / 10) * (1 - DAY_PART));
// How much of a day (0..1) passes in the next `hours` hours of the clock.
export function phaseAhead(p, hours) {
  const h = phaseHours(p) + hours;
  return Math.floor(h / 24) + hoursPhase(mod(h, 24)) - p;
}
export const msAhead = (ms, hours) => Math.round(phaseAhead(phaseAt(ms), hours) * DAY_LENGTH * 1000);
export const isNight = (p) => p >= DAY_PART;
