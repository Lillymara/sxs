// Furniture Upgrade screen (Home → Cart → an item's upgrade button): which Cart item it is, its
// level, and the Upgrade Cost chips ("have/need" under each material icon). Pure functions over
// recognized words and pixel data, so they can be tested without a browser.
import type { Pixels } from "./backpack";
import type { Word } from "./parse";
import { parseAmount } from "../xp";

/** Cart items that can be upgraded, in the Cart's order (Gear can't be). */
export const CART_ITEMS = ["rola", "wood", "stone", "ore", "essence", "sand", "treats"] as const;
export type CartItem = (typeof CART_ITEMS)[number];

/** The words the game uses for each item, as they appear in "Base Wood Yield", "Wood/Hr"… */
const NAMES: [CartItem, RegExp][] = [
  ["rola", /\broll?a\b/i],
  ["wood", /\bwood\b/i],
  ["stone", /\bstone\b/i],
  ["ore", /\bore\b/i],
  ["essence", /\bessence\b/i],
  ["sand", /\bsand\b/i],
  ["treats", /\btreats?\b/i],
];

/** The item being upgraded, from "Base Wood Yield" / "Wood/Hr" / "Wood Reserve". */
export function upgradeItem(text: string): CartItem | undefined {
  const lines = text.split("\n").filter((l) => /yield|\/\s*hr|reserve/i.test(l));
  for (const l of lines) for (const [item, re] of NAMES) if (re.test(l)) return item;
  return undefined;
}

/** "Lv.82 → Lv.83": the two big level numbers, which sit on one line under the item's name. */
export function upgradeLevels(words: Word[]): { from?: number; to?: number } {
  // "Lv." and its number sometimes read as two words: join them.
  const joined = words.flatMap((w, i) => {
    const next = words[i + 1];
    if (/^lv\.?$/i.test(w.text.trim()) && next && /^\d{1,3}$/.test(next.text.trim()))
      return [{ text: `Lv.${next.text.trim()}`, bbox: { x0: w.bbox.x0, y0: Math.min(w.bbox.y0, next.bbox.y0), x1: next.bbox.x1, y1: Math.max(w.bbox.y1, next.bbox.y1) } }];
    return [w];
  });
  const lv = joined
    .map((w) => ({ w, n: /^lv\.?\s*(\d{1,3})$/i.exec(w.text.replace(/\s/g, ""))?.[1] }))
    .filter((x): x is { w: Word; n: string } => !!x.n);
  // The tab strip along the top also says "Lv. 77" for every item; the big pair is the tallest.
  const tall = lv.filter((x) => x.w.bbox.y1 - x.w.bbox.y0 >= 0.8 * Math.max(...lv.map((y) => y.w.bbox.y1 - y.w.bbox.y0)));
  if (tall.length < 2) return {};
  tall.sort((a, b) => a.w.bbox.x0 - b.w.bbox.x0);
  const from = Number(tall[0].n), to = Number(tall[tall.length - 1].n);
  return to === from + 1 ? { from, to } : { from };
}

/** "13.2K/2.78K" → have 13 200, need 2 780, plus each as shown (the rounding matters). */
export function parseCost(text: string): { have: number; need: number; haveText: string; needText: string } | undefined {
  // German "1,5 T./5 T." can read "1.57./57.": a 7 with a dot after it, at an amount's end, is the T.
  const m = text.replace(/\s/g, "").replace(/[oO]/g, "0").replace(/(\d)7\.(?=\/|$|\D)/g, "$1K").match(/(\d[\d.,]*[KMB]?)\/(\d(?:[\d.,]*\d)?[KMB]?)/i);
  if (!m) return undefined;
  const have = parseAmount(m[1].toUpperCase()), need = parseAmount(m[2].toUpperCase());
  // Under 1K the game shows whole numbers: "4,96" without its unit was cut off.
  const cut = (t: string) => /[.,]/.test(t) && !/[KMB]$/i.test(t);
  return Number.isFinite(have) && Number.isFinite(need) && need > 0 && !cut(m[1]) && !cut(m[2])
    ? { have, need, haveText: m[1].toUpperCase(), needText: m[2].toUpperCase() }
    : undefined;
}

/** Every "have/need" pair along a row of plates read as one line, in order. */
export function parseCostRow(text: string): NonNullable<ReturnType<typeof parseCost>>[] {
  const t = text.replace(/\s/g, "").replace(/[oO]/g, "0").replace(/(\d)7\.(?=\/|$|\D)/g, "$1K");
  return [...t.matchAll(/\d[\d.,]*[KMB]?\/\d(?:[\d.,]*\d)?[KMB]?/gi)].map((m) => parseCost(m[0])).filter((c) => c !== undefined);
}

export interface Chip {
  /** The whole chip (dark circle and the plate under it), in the pixels given. */
  x: number;
  y: number;
  w: number;
  h: number;
}

const dark = (r: number, g: number, b: number) => Math.max(r, g, b) < 95;

/**
 * Upgrade Cost chips: dark round icons with a dark plate under each, side by side in the lower part
 * of the screen. Works on a small copy (about 600 px wide); returns boxes in its pixels, left to right.
 */
export function findChips(p: Pixels): Chip[] {
  const { width: w, height: h, data } = p;
  const top = Math.round(h * 0.6), bottom = Math.round(h * 0.95);
  const fg = new Uint8Array(w * h);
  for (let y = top; y < bottom; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      fg[y * w + x] = dark(data[i], data[i + 1], data[i + 2]) ? 1 : 0;
    }
  const seen = new Uint8Array(w * h);
  const chips: Chip[] = [];
  const stack: number[] = [];
  for (let s = top * w; s < bottom * w; s++) {
    if (!fg[s] || seen[s]) continue;
    seen[s] = 1;
    stack.push(s);
    let x0 = w, y0 = h, x1 = 0, y1 = 0, n = 0;
    while (stack.length) {
      const k = stack.pop()!;
      const x = k % w, y = (k - x) / w;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const d of [k - 1, k + 1, k - w, k + w]) {
        if (d < 0 || d >= w * h || seen[d] || !fg[d]) continue;
        if (Math.abs((d % w) - x) > 1) continue;
        seen[d] = 1;
        stack.push(d);
      }
    }
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    // Long amounts (German, Portuguese) make the plates touch, joining the chips into one wide
    // shape: split it at the light gaps between the round icons, above the plates.
    if (cw > w * 0.25 && cw < w * 0.95 && ch > w * 0.1 && ch < w * 0.3) {
      let run = -1;
      for (let x = x0; x <= x1 + 1; x++) {
        let col = 0;
        if (x <= x1) for (let y = y0; y < y0 + ch * 0.65; y++) col += fg[y * w + x];
        if (x <= x1 && col > 0) {
          if (run < 0) run = x;
        } else if (run >= 0) {
          if (x - run >= w * 0.08 && x - run <= w * 0.25) chips.push({ x: run, y: y0, w: x - run, h: ch });
          run = -1;
        }
      }
      continue;
    }
    // A chip is about a sixth of the screen wide, a little taller than wide, and mostly dark.
    if (cw < w * 0.1 || cw > w * 0.25 || ch < cw * 0.8 || ch > cw * 1.6 || n < cw * ch * 0.2) continue;
    chips.push({ x: x0, y: y0, w: cw, h: ch });
  }
  // The chips share a row: keep the biggest group that lines up with the first one found.
  if (!chips.length) return [];
  const row = chips.filter((c) => Math.abs(c.y + c.h - (chips[0].y + chips[0].h)) < chips[0].h * 0.2);
  return row.sort((a, b) => a.x - b.x);
}

/** Average colour of an icon's coloured or light pixels (its dark backdrop left out). */
export function iconColour(p: Pixels, box: { x: number; y: number; w: number; h: number }): [number, number, number] {
  let r = 0, g = 0, b = 0, n = 0;
  const x0 = Math.round(box.x + box.w * 0.2), x1 = Math.round(box.x + box.w * 0.8);
  const y0 = Math.round(box.y + box.h * 0.12), y1 = Math.round(box.y + box.h * 0.62);
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * p.width + x) * 4;
      const R = p.data[i], G = p.data[i + 1], B = p.data[i + 2];
      if (Math.max(R, G, B) < 95) continue;
      r += R;
      g += G;
      b += B;
      n++;
    }
  return n ? [r / n, g / n, b / n] : [0, 0, 0];
}

/** Each material's icon colour, measured from game screenshots (Treats is a guess until one is seen). */
export const ICON_COLOURS: Record<CartItem, [number, number, number]> = {
  rola: [202, 173, 118],
  wood: [140, 106, 75],
  stone: [159, 155, 148],
  ore: [84, 100, 137],
  essence: [191, 164, 250],
  sand: [227, 202, 124],
  treats: [180, 125, 85],
};

/** The material whose icon colour is closest. */
export function nearestItem(c: [number, number, number], colours = ICON_COLOURS): CartItem {
  let best: CartItem = "rola", dist = Infinity;
  for (const item of CART_ITEMS) {
    const [r, g, b] = colours[item];
    const d = (r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2;
    if (d < dist) {
      dist = d;
      best = item;
    }
  }
  return best;
}

/**
 * The plate's text as black on white: the amounts are yellow, red or white on a near-black plate,
 * so anything clearly lighter than the plate is ink.
 */
export function plateInk(p: Pixels): Pixels {
  const out = new Uint8ClampedArray(p.data.length);
  for (let i = 0; i < p.data.length; i += 4) {
    const v = Math.max(p.data[i], p.data[i + 1], p.data[i + 2]) > 140 ? 0 : 255;
    out[i] = out[i + 1] = out[i + 2] = v;
    out[i + 3] = 255;
  }
  return { width: p.width, height: p.height, data: out };
}

/**
 * Clears ink that touches the edge of `rect` (the plate's crop inside `p`). The light background
 * just outside the plate's rounded ends turns into ink at the crop's edges, and the reader took the
 * left one for a "1" ("17.86K"); the numbers themselves never touch the edges.
 */
export function clearEdgeInk(p: Pixels, rect: { x: number; y: number; w: number; h: number }): Pixels {
  const { width: w, data } = p;
  const out = new Uint8ClampedArray(data);
  const x0 = Math.max(0, Math.round(rect.x)), y0 = Math.max(0, Math.round(rect.y));
  const x1 = Math.min(w - 1, Math.round(rect.x + rect.w) - 1), y1 = Math.min(p.height - 1, Math.round(rect.y + rect.h) - 1);
  const ink = (x: number, y: number) => out[(y * w + x) * 4] === 0;
  const stack: number[] = [];
  const seed = (x: number, y: number) => { if (ink(x, y)) stack.push(x, y); };
  for (let x = x0; x <= x1; x++) { seed(x, y0); seed(x, y1); }
  for (let y = y0; y <= y1; y++) { seed(x0, y); seed(x1, y); }
  while (stack.length) {
    const y = stack.pop()!, x = stack.pop()!;
    if (x < x0 || x > x1 || y < y0 || y > y1 || !ink(x, y)) continue;
    const i = (y * w + x) * 4;
    out[i] = out[i + 1] = out[i + 2] = 255;
    stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
  }
  return { width: w, height: p.height, data: out };
}
