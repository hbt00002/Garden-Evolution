// Today's garden: one seed a date, played on the player's own date, like a
// daily word puzzle. A player in Tokyo meets the 23rd's garden hours before a
// player in New York does; both play the same one. Shared by the game and the
// Worker so both agree on what a day is.

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
// The first and last time zones on Earth: a date begins at UTC+14 and ends at UTC-12.
const FIRST_ZONE_MS = 14 * 60 * MINUTE_MS;
const LAST_ZONE_MS = 12 * 60 * MINUTE_MS;

const localOffset = ms => -new Date(ms).getTimezoneOffset();
const keyAt = ms => new Date(ms).toISOString().slice(0, 10);
const utcMidnight = key => Date.parse(`${key}T00:00:00Z`);

// "2026-10-22": the date a moment falls on for a player whose clock is
// offsetMinutes ahead of UTC (by default, this device's clock).
export function dayKey(ms = Date.now(), offsetMinutes = localOffset(ms)) {
  return keyAt(ms + offsetMinutes * MINUTE_MS);
}

// The date in UTC: what the server keys its own bookkeeping by, and the
// garden an old app that names no date is given.
export const utcDayKey = (ms = Date.now()) => keyAt(ms);

export const isDayKey = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

// When a date first begins (its midnight at UTC+14) and finally ends (its
// midnight at UTC-12) anywhere on Earth, as UTC milliseconds.
export const dayStart = key => utcMidnight(key) - FIRST_ZONE_MS;
export const dayEnd = key => utcMidnight(key) + DAY_MS + LAST_ZONE_MS;

// Whether it is this date somewhere on Earth right now.
export const isDayOpen = (key, ms = Date.now()) => isDayKey(key) && ms >= dayStart(key) && ms < dayEnd(key);

// How long until the next garden on the player's clock, in milliseconds.
export function msUntilNextDay(ms = Date.now(), offsetMinutes = localOffset(ms)) {
  return utcMidnight(nextDay(dayKey(ms, offsetMinutes))) - offsetMinutes * MINUTE_MS - ms;
}

// The day before / after a key ("2026-10-21" -> "2026-10-20").
export const previousDay = key => keyAt(utcMidnight(key) - DAY_MS);
export const nextDay = key => keyAt(utcMidnight(key) + DAY_MS);

// "22 Oct" / "22 Eki" for showing the day to a player.
export function dayLabel(key, language) {
  try {
    return new Date(`${key}T12:00:00Z`).toLocaleDateString(language, { day: "numeric", month: "short", timeZone: "UTC" });
  } catch (error) {
    return key;
  }
}
