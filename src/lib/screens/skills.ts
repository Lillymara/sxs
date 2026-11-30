// The game's Skill screen (a loadout): which technique is in each of the four slots down the left,
// and which charm in each of the four down the right, found by comparing each slot's icon with the
// site's skill art (fingerprints made by scripts/skill-icons.py).

export interface SkillsRead {
  /** Skill ids top to bottom; null where a slot couldn't be matched (or is empty). */
  skills: (number | null)[];
  charms: (number | null)[];
  /** Each slot's closest icons (4 techniques, then 4 charms), best first, to choose among by class. */
  options: { id: number; d: number }[][];
  /** How many slots are plainly empty (a grey "+"). */
  empty: number;
}

/**
 * The slots as the class would have them: in each slot, the closest icon that class can equip.
 * Icons can look alike, so knowing the class settles the close calls.
 */
export function slotsForClass(r: SkillsRead, canEquip: (id: number) => boolean): { skills: (number | null)[]; charms: (number | null)[] } {
  const pick = (opts: { id: number; d: number }[]) => opts.find((o) => canEquip(o.id))?.id ?? null;
  return { skills: r.options.slice(0, 4).map(pick), charms: r.options.slice(4, 8).map(pick) };
}

/** How well a class fits what was read: lower is better (each slot's closest icon it can equip). */
export function classFit(r: SkillsRead, canEquip: (id: number) => boolean): number {
  return r.options.reduce((sum, opts) => sum + (opts.find((o) => canEquip(o.id))?.d ?? MAX_DIST * 2), 0);
}

interface Icons {
  points: [number, number][];
  icons: Record<string, string>;
}

let iconsPromise: Promise<{ points: [number, number][]; list: { id: number; charm: boolean; f: Uint8Array }[] }> | null = null;
function loadIcons() {
  iconsPromise ??= fetch(`${import.meta.env.BASE_URL}data/skillicons.json`)
    .then((r) => (r.ok ? (r.json() as Promise<Icons>) : Promise.reject(new Error(`skill icons ${r.status}`))))
    .then((d) => ({
      points: d.points,
      list: Object.entries(d.icons).map(([id, v]) => {
        const bin = atob(v.slice(1));
        const f = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) f[i] = bin.charCodeAt(i);
        return { id: Number(id), charm: v[0] === "c", f };
      }),
    }))
    .catch((e) => {
      iconsPromise = null;
      throw e;
    });
  return iconsPromise;
}

/**
 * Where the slots are, in layout units, measured from the "Technique" tab's middle. The game scales
 * its layout with the screen's width, but no wider than a 9:16 screen's (tablets and wide phones
 * keep the phone-sized layout). Left column from the left edge (after any black bar), right column
 * from the right edge, then each row.
 */
const LEFT_X = 0.13, RIGHT_X = 0.872;
const ROWS = [-0.7367, -0.5775, -0.4171, -0.2557];
const RADIUS = 0.0758;
/** The icon's circle inside a slot, as a share of the slot's radius: techniques fill it, charms sit in a frame. */
const TECH_SCALES = [0.8, 0.86, 0.92];
const CHARM_SCALES = [0.52, 0.56, 0.6, 0.64];
/** A match worse than this is a guess, so the slot is left for you to fill. */
const MAX_DIST = 0.13;

interface Img {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

function sample(img: Img, points: [number, number][], cx: number, cy: number, r: number, out: Float32Array) {
  const { data, width, height } = img;
  for (let k = 0; k < points.length; k++) {
    const x = Math.min(width - 1, Math.max(0, Math.floor(cx + points[k][0] * r)));
    const y = Math.min(height - 1, Math.max(0, Math.floor(cy + points[k][1] * r)));
    const i = (y * width + x) * 4;
    out[k * 3] = data[i];
    out[k * 3 + 1] = data[i + 1];
    out[k * 3 + 2] = data[i + 2];
  }
}

/**
 * An empty slot is a plain pale grey circle with a "+": almost no colour and very even, where every
 * skill icon (even a pale one) varies at least twice as much.
 */
function isEmpty(img: Img, points: [number, number][], cx: number, cy: number, r: number): boolean {
  const g = new Float32Array(points.length * 3);
  sample(img, points, cx, cy, r, g);
  let sat = 0, sum = 0, sum2 = 0;
  for (let k = 0; k < points.length; k++) {
    const a = g[k * 3], b = g[k * 3 + 1], c = g[k * 3 + 2];
    sat += Math.max(a, b, c) - Math.min(a, b, c);
    const v = (a + b + c) / 3;
    sum += v;
    sum2 += v * v;
  }
  const n = points.length;
  const sd = Math.sqrt(Math.max(0, sum2 / n - (sum / n) ** 2));
  return sat / n < 30 && sd < 45;
}

/** How wide the black bar down the left edge is at row y (some wide phones leave one), or 0. */
function blackBar(img: Img, y: number): number {
  const { data, width, height } = img;
  const row = Math.min(height - 1, Math.max(0, y)) * width;
  let x = 0;
  while (x < width / 4) {
    const i = (row + x) * 4;
    if (Math.max(data[i], data[i + 1], data[i + 2]) > 24) break;
    x++;
  }
  return x;
}

/** The closest icons of the kind (how close: 0 = identical), each at its best icon size, best first. */
function ranked(img: Img, icons: Awaited<ReturnType<typeof loadIcons>>, cx: number, cy: number, r: number, charm: boolean) {
  const g = new Float32Array(icons.points.length * 3);
  const byId = new Map<number, number>();
  for (const s of charm ? CHARM_SCALES : TECH_SCALES) {
    sample(img, icons.points, cx, cy, r * s, g);
    for (const ic of icons.list) {
      if (ic.charm !== charm) continue;
      let d = 0;
      for (let k = 0; k < g.length; k++) {
        const e = g[k] - ic.f[k];
        d += e * e;
      }
      d /= g.length * 255 * 255;
      if (d < (byId.get(ic.id) ?? Infinity)) byId.set(ic.id, d);
    }
  }
  return [...byId].map(([id, d]) => ({ id, d })).sort((a, b) => a.d - b.d);
}
const best = (...a: Parameters<typeof ranked>) => ranked(...a)[0] ?? { id: 0, d: Infinity };

/**
 * Reads the eight slots. `tabY` is the middle of the "Technique" tab in this image (from the words
 * read on screen), or undefined to go by where it sits on a typical phone.
 */
export async function readSkillSlots(img: Img, tabY: number | undefined): Promise<SkillsRead> {
  const icons = await loadIcons();
  const w = Math.min(img.width, (img.height * 9) / 16);
  const anchor = tabY ?? img.height * 0.5565;
  const left = blackBar(img, Math.round(anchor)) + LEFT_X * w;
  const right = img.width - (1 - RIGHT_X) * w;
  const r = RADIUS * w;
  // Phones differ a little: nudge the whole grid to where the first technique matches best.
  let dx = 0, dy = 0, bestD = Infinity;
  const step = 0.006 * w;
  for (let sy = tabY === undefined ? -12 : -5; sy <= (tabY === undefined ? 12 : 5); sy++)
    for (let sx = -3; sx <= 3; sx++) {
      const m = best(img, icons, left + sx * step, anchor + ROWS[0] * w + sy * step, r, false);
      if (m.d < bestD) {
        bestD = m.d;
        dx = sx * step;
        dy = sy * step;
      }
    }
  let empty = 0;
  const options = [left, right].flatMap((x) =>
    ROWS.map((row) => {
      const cx = x + dx, cy = anchor + row * w + dy;
      if (isEmpty(img, icons.points, cx, cy, r * 0.6)) {
        empty++;
        return [];
      }
      return ranked(img, icons, cx, cy, r, x === right).filter((o) => o.d <= MAX_DIST).slice(0, 8);
    }),
  );
  const top = (o: { id: number }[]) => o[0]?.id ?? null;
  return { skills: options.slice(0, 4).map(top), charms: options.slice(4).map(top), options, empty };
}
