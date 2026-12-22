import { parseDay, type Server } from "../../lib/calendar";
import { resetRegion } from "../../data/calendar";

/** The player's server, saved so the planner can use its season dates too. */
export interface ServerChoice {
  /** Roster id ("nexus-number"), or "" for a custom server. */
  serverId: string;
  name: string;
  /** Calendar Day 1 (YYYY-MM-DD). */
  day1: string;
  /** Manual correction in days (−30 to +30). */
  offset: number;
  /** IANA timezone for display, or "" for the device's. */
  timezone: string;
}

/** The serverId once the dates no longer match a saved server: "" (global), or "SEA" so an SEA player keeps the SEA reset. */
export const unlinkedId = (serverId: string) => (resetRegion(serverId).resetHour === resetRegion("SEA").resetHour ? "SEA" : "");

export const DEFAULT_SERVER: ServerChoice = { serverId: "", name: "", day1: "", offset: 0, timezone: "" };

/** Servers whose timeline runs a day behind their opening date (Season 1 lasts a day longer), by roster id.
 *  Confirmed by players on Godspire; its launch batch (Crimson Fort, Ancient Ruin, Mistwaste) is the same.
 *  Moonmoth Vale (hand-added, opened Nov 18 2026) confirmed by its players to run a day behind too. */
export const SERVER_SHIFT_DAYS: Record<string, number> = {
  "70043-13": 1,
  "70043-14": 1,
  "70043-15": 1,
  "70043-16": 1,
  "70048-2": 1,
};

export function effectiveDay1(c: ServerChoice): Date | null {
  const base = parseDay(c.day1, resetRegion(c.serverId).resetHour);
  const shift = (c.serverId && SERVER_SHIFT_DAYS[c.serverId]) || 0;
  return base ? new Date(base.getTime() + (c.offset + shift) * 86_400_000) : null;
}

/**
 * A saved pick whose server's opening date has since changed in the roster moves to the new date. An
 * "Adjust Day 1" that already made up exactly that difference is dropped, so those players stay put.
 */
export function followRoster(c: ServerChoice, roster: Pick<Server, "id" | "opened">[]): ServerChoice {
  const server = c.serverId ? roster.find((s) => s.id === c.serverId) : undefined;
  if (!server?.opened || server.opened === c.day1) return c;
  const was = parseDay(c.day1);
  const now = parseDay(server.opened);
  const madeUp = !!was && !!now && Math.round((now.getTime() - was.getTime()) / 86_400_000) === c.offset;
  return { ...c, day1: server.opened, offset: madeUp ? 0 : c.offset };
}

/** The server's daily reset in local "HH:MM". */
export function localResetTime(serverId = ""): string {
  const d = new Date();
  d.setUTCHours(resetRegion(serverId).resetHour, 0, 0, 0);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
