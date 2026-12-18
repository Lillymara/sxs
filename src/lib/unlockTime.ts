// Everything on a server's calendar unlocks at the daily reset (13:00 UTC), not at midnight.
// These helpers say when, in the player's time zone and in the game's server time, and whether it's live yet.

import { resetRegion, type ResetRegion } from "../data/calendar";
import { formatLocale, unitText } from "../i18n/format";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "5:00 AM PST" for a moment, in a time zone ("" = the device's). */
export function localTime(at: Date, timeZone = ""): string {
  const opts: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit", timeZoneName: "short" };
  try {
    return new Intl.DateTimeFormat(formatLocale(), { ...opts, timeZone: timeZone || undefined }).format(at);
  } catch {
    return new Intl.DateTimeFormat(formatLocale(), opts).format(at);
  }
}

/** The reset in server time: "8:00 AM server time". */
export function serverResetTime(region: ResetRegion = resetRegion()): string {
  return `${serverClockTime(region)} server time`;
}

/** "UTC−5" for the server clock. */
export const serverZoneLabel = ({ clockOffset } = resetRegion()) => `UTC${clockOffset < 0 ? "−" : "+"}${Math.abs(clockOffset)}`;

/** "2h 14m", "45m", "<1m" (units in the chosen language). */
export function countdown(ms: number): string {
  if (ms < MINUTE) return `<${unitText("m", 1)}`;
  const h = Math.floor(ms / HOUR);
  const m = Math.floor((ms % HOUR) / MINUTE);
  return h ? `${unitText("h", h)}${m ? ` ${unitText("m", m)}` : ""}` : unitText("m", m);
}

/** Just the reset's clock time on the server's own clock: "8:00 AM". */
export function serverClockTime({ resetHour, clockOffset } = resetRegion()): string {
  const hour = (resetHour + clockOffset + 48) % 24;
  return new Intl.DateTimeFormat(formatLocale(), { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(Date.UTC(2026, 0, 1, hour));
}

/** Calendar days from now to a moment, counted in a time zone (0 = same local day). */
export function daysAway(at: Date, now: Date, timeZone = ""): number {
  const key = (d: Date) => {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || undefined, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    } catch {
      return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    }
  };
  return Math.round((Date.parse(key(at)) - Date.parse(key(now))) / DAY);
}

export type UnlockState = "live" | "soon" | "later" | "past";

export interface Unlock {
  state: UnlockState;
  /** Short status: "Live now", "Unlocks in 2h 14m", "Tomorrow", "In 3 days". */
  label: string;
  /** When, both ways: "5:00 AM PST · 8:00 AM server time". */
  at: string;
  /** The pieces, for building the same text in another language. */
  localAt: string;
  /** The reset on the server's own clock: "8:00 AM". */
  serverAt: string;
  ms: number;
  days: number;
}

/**
 * Where an event stands. "soon" means it unlocks within the next 24 hours (shown as a countdown).
 * A one-day event stays live until the next reset; one with an end stays live until then.
 */
export function unlockStatus(start: Date, now: Date, end: Date | null = null, timeZone = "", region = resetRegion()): Unlock {
  const localAt = localTime(start, timeZone);
  const at = `${localAt} · ${serverResetTime(region)}`;
  const ms = start.getTime() - now.getTime();
  const days = ms > 0 ? daysAway(start, now, timeZone) : 0;
  const parts = { at, localAt, serverAt: serverClockTime(region), ms, days };
  if (ms > 0) {
    if (ms < DAY) return { state: "soon", label: `Unlocks in ${countdown(ms)}`, ...parts };
    return { state: "later", label: days <= 1 ? "Tomorrow" : `In ${days} days`, ...parts };
  }
  const over = end ? end.getTime() : start.getTime() + DAY;
  return now.getTime() < over ? { state: "live", label: "Live now", ...parts } : { state: "past", label: "Done", ...parts };
}
