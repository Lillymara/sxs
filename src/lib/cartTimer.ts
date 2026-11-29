// Cart Upgrade Timer: how long until you have the materials for a Cart item's next level, from
// the amounts on its Furniture Upgrade screen and the Cart's hourly rates.
import { parseAmount } from "./xp";
import type { CartItem } from "./screens/upgrade";

/** One Upgrade Cost chip, as the game shows it ("5.3K" have, "6.54K" need). */
export interface CostLine {
  item: CartItem;
  have: string;
  need: string;
}

export interface CartPlan {
  /** The Cart item being upgraded, and its level now. */
  item: CartItem | "";
  from: string;
  costs: CostLine[];
  /** The Cart's "+N/h" for each item. */
  rates: Partial<Record<CartItem, string>>;
  /** When the amounts were seen (ms): the screenshot's time. */
  at: number;
}

export const EMPTY_PLAN: CartPlan = { item: "", from: "", costs: [], rates: {}, at: 0 };

/**
 * Half of the last digit the game shows: "5.3K" could be anything from 5,250 to 5,349, so ±50.
 * Whole numbers are exact.
 */
export function slack(shown: string): number {
  const m = shown.replace(/[,\s]/g, "").match(/^\d*(?:\.(\d+))?([kmbt]?)$/i);
  if (!m || !m[2]) return 0;
  const unit = parseAmount(`1${m[2]}`);
  return (unit / 10 ** (m[1]?.length ?? 0)) / 2;
}

export interface WaitLine {
  item: CartItem;
  /** How much more is needed, from the amounts as shown; 0 when there's enough. */
  short: number;
  rate: number | undefined;
  /** Hours until there's enough; null when the rate is missing. */
  hours: number | null;
}

export interface Wait {
  lines: WaitLine[];
  /** Hours from `at` until every material is there, at the latest; null when a rate is missing. */
  hours: number | null;
  /** The materials still to come in, with no hourly rate to work from. */
  missingRates: CartItem[];
}

export function cartWait(plan: CartPlan): Wait {
  const lines: WaitLine[] = plan.costs.map((c) => {
    const have = parseAmount(c.have), need = parseAmount(c.need);
    const rate = parseAmount(plan.rates[c.item] ?? "");
    const ok = Number.isFinite(rate) && rate > 0 ? rate : undefined;
    // The game colours a chip red only when it really is short; trust its own "enough".
    if (!Number.isFinite(have) || !Number.isFinite(need) || have >= need) return { item: c.item, short: 0, rate: ok, hours: 0 };
    // The time counts the game's rounding against you, so an alarm never rings too early.
    const worst = need + slack(c.need) - (have - slack(c.have));
    return { item: c.item, short: need - have, rate: ok, hours: ok ? worst / ok : null };
  });
  const missingRates = lines.filter((l) => l.hours === null).map((l) => l.item);
  const hours = missingRates.length ? null : Math.max(0, ...lines.map((l) => l.hours ?? 0));
  return { lines, hours, missingRates };
}

/** The time in a phone screenshot's file name ("Screenshot_20261128_143012_…"), if it has one. */
export function timeFromName(name: string): number | undefined {
  const m = name.match(/(20\d{2})(\d{2})(\d{2})[_-]?(\d{2})(\d{2})(\d{2})/);
  if (!m) return undefined;
  const [, y, mo, d, h, mi, s] = m.map(Number);
  const t = new Date(y, mo - 1, d, h, mi, s).getTime();
  return Number.isFinite(t) ? t : undefined;
}

/**
 * When a screenshot was taken: the time in its name, else the file's own date when that's recent
 * (a copy made by an app gets the time it was copied), else now.
 */
export function shotTime(file: { name: string; lastModified: number }, now = Date.now()): number {
  const named = timeFromName(file.name);
  if (named && named <= now + 60_000 && now - named < 7 * 86_400_000) return named;
  if (file.lastModified && file.lastModified <= now + 60_000 && now - file.lastModified < 2 * 86_400_000) return file.lastModified;
  return now;
}
