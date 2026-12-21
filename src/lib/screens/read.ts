// Runs text recognition on game screenshots in the browser. Nothing leaves the device: the
// recognizer (Tesseract.js, served by this site) downloads once when first used and runs locally.
import type { PSM, Worker } from "tesseract.js";
import {
  CART_RATE,
  CART_ROWS,
  cartBarsFromPixels,
  cartRowCentres,
  cartValuesInOrder,
  classify,
  toEnglish,
  parseLevelShown,
  parseAvatarLevel,
  levelAmong,
  levelsFromNeed,
  pickLevel,
  parseBed,
  fillFromTotal,
  progressTotal,
  parseCartValue,
  parseCharacterXp,
  parseGearBadges,
  parseProgression,
  parseSeason,
  type ScreenKind,
  type SeasonLevels,
  type Word,
} from "./parse";
import { BAG_ITEMS, THUMB, findIcons, findPlate, firstAmount, firstPillNumber, identify, trimNumber, whiteInk, type BagItem, type Ink } from "./backpack";
import { parseAmount } from "../xp";
import { boldCommas, findChips, symbolText, tShaped, iconColour, nearestItem, parseCost, parseCostRow, plateInk, clearEdgeInk, upgradeItem, upgradeLevels, type CartItem } from "./upgrade";

/** One Upgrade Cost chip: the material, and what you have and need, as numbers and as the game shows them. */
import { readSkillSlots, type SkillsRead } from "./skills";
import { markReaderCached, readerCached } from "./warm";
export type UpgradeCost = { item: CartItem; have: number; need: number; haveText: string; needText: string };

export interface ScreenRead {
  file: string;
  kind: ScreenKind;
  season?: number;
  level?: number;
  xp?: string;
  /** The level shown in big digits on the Character screen ("Level 109/110"), when it read. */
  levelSeen?: number;
  /** EXP the level needs, kept so the level can be worked out once the season is known. */
  need?: string;
  rate?: number;
  /** Bed: EXP waiting to be claimed (Yield Progress), like "5.73M". */
  bedXp?: string;
  cart?: Partial<Record<(typeof CART_ROWS)[number], number>>;
  /** Character screen: each gear piece's level, when all five badges read. */
  gear?: number[];
  levels?: SeasonLevels;
  /** Backpack: amounts of the items the planner uses. */
  bag?: Partial<Record<BagItem, number>>;
  /** Backpack top bar: Rolla on hand. */
  rola?: number;
  /** Skill screen: the technique and charm in each slot (null where unsure). */
  skillSlots?: SkillsRead;
  /** Furniture Upgrade: the Cart item, its level, and each Upgrade Cost chip. */
  upgrade?: { item?: CartItem; from?: number; to?: number; costs: UpgradeCost[] };
}

/** Why a screenshot couldn't be read, as a short code the player can pass on. */
export type ReadErrorCode = "FILE" | "IMG" | "MEM" | "LOAD" | "READ" | "SLOW";
export class ReadError extends Error {
  constructor(
    public code: ReadErrorCode,
    message: string,
  ) {
    super(message);
  }
}

// Every canvas a read makes, so they can be emptied afterwards. Phones (iPhones especially) cap the
// memory all canvases may use together; without this a batch of screenshots runs out part-way.
const made: HTMLCanvasElement[] = [];
function newCanvas(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  made.push(c);
  return c;
}
/** Empties every canvas made so far, freeing their memory straight away. */
export function releaseCanvases() {
  for (const c of made.splice(0)) c.width = c.height = 0;
}
function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext("2d");
  if (!ctx) throw new ReadError("MEM", `No room for a ${c.width}×${c.height} canvas`);
  return ctx;
}
/** What a file really is, from its first bytes (a .jpg name doesn't guarantee a JPEG). */
async function sniff(buf: ArrayBuffer): Promise<string> {
  const b = new Uint8Array(buf.slice(0, 12));
  const hex = [...b.slice(0, 4)].map((x) => x.toString(16).padStart(2, "0")).join(" ");
  const tag = String.fromCharCode(...b.slice(4, 12));
  const kind = b[0] === 0xff && b[1] === 0xd8 ? "JPEG" : b[0] === 0x89 && b[1] === 0x50 ? "PNG" : tag.startsWith("ftyphei") || tag.startsWith("ftypmif") ? "HEIC" : tag.startsWith("ftypavi") ? "AVIF" : String.fromCharCode(...b.slice(0, 4)) === "RIFF" ? "WEBP" : "unknown";
  return `${kind} (${hex})`;
}

/**
 * Opens a screenshot, trying the quick way first and then two slower ones. Some phone browsers hand
 * over picked files in a way the quick way can't always open.
 */
/** Something drawImage takes, with its size and a close() to free it. */
type Picture = CanvasImageSource & { width: number; height: number; close(): void };

async function bitmapOf(file: File): Promise<Picture> {
  const steps: string[] = [];
  try {
    return await createImageBitmap(file);
  } catch (e) {
    steps.push(`direct: ${(e as Error)?.name ?? ""} ${(e as Error)?.message ?? e}`);
  }
  let buf: ArrayBuffer;
  try {
    buf = await file.arrayBuffer();
  } catch (e) {
    throw new ReadError("FILE", `Couldn't read the file's bytes (${file.size} B): ${(e as Error)?.name ?? ""} ${(e as Error)?.message ?? e}`);
  }
  if (!buf.byteLength) throw new ReadError("FILE", `The file arrived empty (0 bytes, said ${file.size})`);
  const what = await sniff(buf);
  const type = /^PNG/.test(what) ? "image/png" : /^JPEG/.test(what) ? "image/jpeg" : file.type || "image/jpeg";
  try {
    return await createImageBitmap(new Blob([buf], { type }));
  } catch (e) {
    steps.push(`bytes: ${(e as Error)?.name ?? ""} ${(e as Error)?.message ?? e}`);
  }
  const url = URL.createObjectURL(new Blob([buf], { type }));
  const img = new Image();
  try {
    img.src = url;
    await img.decode();
  } catch (e) {
    URL.revokeObjectURL(url);
    steps.push(`img: ${(e as Error)?.name ?? ""} ${(e as Error)?.message ?? e}`);
    throw new ReadError("IMG", `${what}, ${Math.round(buf.byteLength / 1024)} KB, type "${file.type}". ${steps.join(" | ")}`);
  }
  try {
    const bitmap = await createImageBitmap(img);
    URL.revokeObjectURL(url);
    return bitmap;
  } catch {
    // Decoded, but no room for a second copy (seen in Android's WebView): draw the picture itself.
    return Object.assign(img, { close: () => URL.revokeObjectURL(url) });
  }
}

const WIDTH = 1200;
// Page segmentation mode by value, so the recognizer itself only loads when first used.
const SINGLE_LINE = "7" as unknown as PSM;
const SPARSE = "11" as unknown as PSM;

/** The screenshot scaled to a fixed width, which keeps text sizes (and our thresholds) consistent. */
async function loadCanvas(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await bitmapOf(file);
  const canvas = newCanvas();
  canvas.width = WIDTH;
  canvas.height = Math.round((bitmap.height * WIDTH) / bitmap.width);
  const ctx = ctx2d(canvas);
  // Smooth downscaling keeps thin digits intact on large screenshots.
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

/**
 * Black text on white: keeps only light, uncoloured pixels. The game draws most numbers in
 * off-white with a dark outline over coloured panels, which plain recognition struggles with.
 */
function masked(src: HTMLCanvasElement): HTMLCanvasElement {
  const out = newCanvas();
  out.width = src.width;
  out.height = src.height;
  const img = ctx2d(src).getImageData(0, 0, src.width, src.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lo = Math.min(d[i], d[i + 1], d[i + 2]);
    const hi = Math.max(d[i], d[i + 1], d[i + 2]);
    const v = lo >= 200 && hi - lo < 36 ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx2d(out).putImageData(img, 0, 0);
  return out;
}

/**
 * Black text on white for light grey text with a dark grey outline on a pale, tinted background (the
 * Season 2 Progression points): keeps light uncoloured pixels only where a dark outline is close by,
 * so white clouds and the pale background drop out.
 */
function outlinedText(src: HTMLCanvasElement): HTMLCanvasElement {
  const { width: w, height: h } = src;
  const img = ctx2d(src).getImageData(0, 0, w, h);
  const d = img.data;
  const dark = new Uint8Array(w * h), light = new Uint8Array(w * h);
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    const lo = Math.min(d[i], d[i + 1], d[i + 2]), hi = Math.max(d[i], d[i + 1], d[i + 2]);
    if (hi - lo < 16) {
      if (hi < 120) dark[p] = 1;
      else if (lo >= 170) light[p] = 1;
    }
  }
  // Dark pixels spread 3 px each way (rows, then columns).
  const r = 3, rows = new Uint8Array(w * h), near = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (dark[y * w + x]) for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) rows[y * w + k] = 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (rows[y * w + x]) for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) near[k * w + x] = 1;
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    d[i] = d[i + 1] = d[i + 2] = light[p] && near[p] ? 0 : 255;
    d[i + 3] = 255;
  }
  const out = newCanvas();
  out.width = w;
  out.height = h;
  ctx2d(out).putImageData(img, 0, 0);
  return out;
}

/**
 * The gear area of the Character screen (20–60% down), at the screenshot's own resolution with only
 * the light mint-green badge text kept: bright, and at least as green as it is red or blue.
 */
/**
 * The Character screen's middle band, with only the gear badges' digits kept (black on white). The
 * badge digits are pale green on most screens; `white` reads plain or warm white digits instead, as
 * some phones and tablets draw them.
 */
async function gearBand(file: File, white = false): Promise<HTMLCanvasElement> {
  const bitmap = await bitmapOf(file);
  // White digits read best at about 1500 px wide (full-size tablet shots add stray marks).
  const scale = Math.min(1, (white ? 1500 : 2000) / bitmap.width);
  const top = Math.round(bitmap.height * 0.2), height = Math.round(bitmap.height * 0.4);
  const c = newCanvas();
  c.width = Math.round(bitmap.width * scale);
  c.height = Math.round(height * scale);
  const ctx = ctx2d(c);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, top, bitmap.width, height, 0, 0, c.width, c.height);
  bitmap.close();
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const w = c.width, h = c.height;
  // White digits: keep bright pixels only where the area around them is mostly dark (the badge's
  // label), so the bright sky and clouds behind the character drop out.
  let darkSum: Uint32Array | null = null;
  const R = Math.max(4, Math.round(w * 0.006));
  if (white) {
    darkSum = new Uint32Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if ((d[i] + d[i + 1] + d[i + 2]) / 3 < 90) row++;
        darkSum[(y + 1) * (w + 1) + x + 1] = darkSum[y * (w + 1) + x + 1] + row;
      }
    }
  }
  const darkAround = (x: number, y: number) => {
    const x0 = Math.max(0, x - R), y0 = Math.max(0, y - R), x1 = Math.min(w, x + R + 1), y1 = Math.min(h, y + R + 1);
    const n = darkSum![y1 * (w + 1) + x1] - darkSum![y0 * (w + 1) + x1] - darkSum![y1 * (w + 1) + x0] + darkSum![y0 * (w + 1) + x0];
    return n / ((x1 - x0) * (y1 - y0));
  };
  const out = new Uint8ClampedArray(d.length);
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const avg = (r + g + b) / 3;
    let ink: boolean;
    if (white) {
      const p = i / 4;
      ink = avg >= 170 && Math.max(r, g, b) - Math.min(r, g, b) <= 50 && darkAround(p % w, Math.floor(p / w)) >= 0.25;
    } else ink = avg >= 160 && g - r >= 8 && g >= b;
    const v = ink ? 0 : 255;
    out[i] = out[i + 1] = out[i + 2] = v;
    out[i + 3] = 255;
  }
  d.set(out);
  ctx.putImageData(img, 0, 0);
  return c;
}

function crop(src: HTMLCanvasElement, x0: number, y0: number, x1: number, y1: number): HTMLCanvasElement {
  // Whole pixels and no smoothing: a fractional offset blurs the black-and-white text.
  const left = Math.round(x0), top = Math.round(y0);
  const w = Math.max(1, Math.round(x1) - left);
  const h = Math.max(1, Math.round(y1) - top);
  const c = newCanvas();
  c.width = w;
  c.height = h;
  const ctx = ctx2d(c);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, left, top, w, h, 0, 0, w, h);
  return c;
}

/** Stops every reader so the next read starts fresh (after one stalls or fails). */
export async function resetReaders() {
  const all = [...pages, ...digits, topWorkerPromise];
  pages.fill(null);
  digits.fill(null);
  topWorkerPromise = null;
  await Promise.all(all.map((p) => p?.then((w) => w.terminate()).catch(() => undefined)));
}

const loadFailed = (e: unknown): never => {
  throw new ReadError("LOAD", `The text reader didn't download: ${(e as Error)?.message ?? e}`);
};

/** The reader's files, served by this site (see vite.config.ts); a test can point them elsewhere. */
const READER = new URL(`${import.meta.env.BASE_URL}${__READER_DIR__}/`, location.href).href;
export const readerFiles: { workerPath?: string; corePath?: string; langPath?: string; cachePath?: string } = {
  workerPath: `${READER}worker.min.js`,
  // A folder: the engine picks its SIMD build where the device supports it.
  corePath: READER,
  // The model is kept in the browser's storage after the first download, under the same name as before.
  langPath: READER,
};
const makeWorker = (lang = "eng") => import("tesseract.js").then(({ createWorker }) => createWorker(lang, 1, { ...readerFiles }));
/**
 * Russian and Chinese screens: readers for Cyrillic or Chinese (plus Latin, for ATK and K/M), loaded
 * only when a screen needs them.
 */
const langPages: Record<string, (Promise<Worker> | null)[]> = {};
function langPage(lang: string, i: number): Promise<Worker> {
  const list = (langPages[lang] ??= []);
  const p = (list[i] ??= makeWorker(lang).catch(loadFailed));
  p.catch(() => {
    if (list[i] === p) list[i] = null;
  });
  return p;
}
/** Per lane: the screenshot is in Chinese, so amounts are read with the Chinese reader ("5.88万"). */
const zhLane: boolean[] = [];
const pageReader = () =>
  makeWorker()
    .then((w) => {
      markReaderCached();
      return w;
    })
    .catch(loadFailed);

/**
 * Screenshots can be read two at a time, each in its own lane. A lane has two page readers (the plain
 * and sharpened passes run side by side) and its own digit reader, so the lanes never change each
 * other's reader settings.
 */
export const LANES = 2;
const pages: (Promise<Worker> | null)[] = Array(LANES * 2).fill(null);
const digits: (Promise<Worker> | null)[] = Array(LANES).fill(null);
function page(i: number): Promise<Worker> {
  const p = (pages[i] ??= pageReader());
  p.catch(() => {
    if (pages[i] === p) pages[i] = null;
  });
  return p;
}
/** The page reader, loaded on first use. */
export const getWorker = () => page(0);
/**
 * Starts loading the first lane's page readers in the background, so they're ready by the time a
 * screenshot is picked. Only once this browser has the files cached (or `force`), so nobody downloads
 * them unasked.
 */
export function warmReaders(force = false) {
  if (!force && !readerCached()) return;
  void page(0).catch(() => undefined);
  void page(1).catch(() => undefined);
}
/**
 * A second reader for digits only, so the page reader's settings never change. Every use sets both
 * of its settings first, so it never relies on defaults.
 */
// Commas too: many languages write decimals with one ("1,69K").
const DIGIT_MODES = {
  cartRow: { tessedit_char_whitelist: "+0123456789.,KMB/h", tessedit_pageseg_mode: SINGLE_LINE },
  gearBadges: { tessedit_char_whitelist: "+0123456789", tessedit_pageseg_mode: SPARSE },
  gearSlot: { tessedit_char_whitelist: "+0123456789", tessedit_pageseg_mode: SINGLE_LINE },
  count: { tessedit_char_whitelist: "0123456789.,KMB", tessedit_pageseg_mode: SINGLE_LINE },
  topBar: { tessedit_char_whitelist: "0123456789.,KMB+", tessedit_pageseg_mode: SINGLE_LINE },
  cost: { tessedit_char_whitelist: "0123456789.,KMB/", tessedit_pageseg_mode: SINGLE_LINE },
};
/**
 * Per lane: the screenshot writes amounts with words ("884 k", "1,5 mil", "58,8 T.", "4,75 Mio."). The
 * digit readers then also accept those letters, and their text is turned into English amounts.
 */
const wordyNumbers: boolean[] = [];
const WORDY = /\d\s*(?:mil|mi|bi)\b|\d\s*(?:T\.|Mi[o0]|Mrd)|\d\s*k\b|[а-яёА-ЯЁ]/;
const digitMode = (mode: keyof typeof DIGIT_MODES, lane: number) => {
  const m = DIGIT_MODES[mode];
  if (!wordyNumbers[lane] || !/K/.test(m.tessedit_char_whitelist)) return m;
  return { ...m, tessedit_char_whitelist: m.tessedit_char_whitelist + (zhLane[lane] ? "万亿" : "kmilTo") };
};
/**
 * Chinese amounts under 万 are whole numbers, so a decimal not followed by 万 is a misread 万
 * ("58.35" = 58.3万, "5.8873" = 5.88万, "1.373" = 1.3万: 万 often reads "73").
 */
const zhMisread万 = (t: string) => t.replace(/(\d+\.\d{1,2})73(?!\s*[\d万亿%])/g, "$1万").replace(/(\d+\.\d{1,2})\d{1,2}(?!\s*[\d万亿%])/g, "$1万");
/** The reader, with its text turned into English amounts when the screenshot needs that. */
const englishDigits = (w: Worker, lane: number): Worker =>
  !wordyNumbers[lane]
    ? w
    : (Object.assign(Object.create(w), {
        recognize: async (...args: Parameters<Worker["recognize"]>) => {
          const r = await w.recognize(...args);
          const text = zhLane[lane] ? zhMisread万(r.data.text ?? "") : (r.data.text ?? "");
          r.data.text = toEnglish(text);
          return r;
        },
      }) as Worker);
export async function getDigitWorker(mode: keyof typeof DIGIT_MODES, lane = 0): Promise<Worker> {
  const p = zhLane[lane] ? langPage("chi_sim+eng", 100 + lane) : (digits[lane] ??= makeWorker().catch(loadFailed));
  p.catch(() => {
    if (digits[lane] === p) digits[lane] = null;
  });
  const w = await p;
  await w.setParameters(digitMode(mode, lane));
  return englishDigits(w, lane);
}

/**
 * The top bar gets a reader of its own: Tesseract adapts to what a worker has already read, and after
 * small item counts or Cart rows it tends to drop the K beside the top bar's + buttons.
 */
let topWorkerPromise: Promise<Worker> | null = null;
async function getTopWorker(): Promise<Worker> {
  topWorkerPromise ??= makeWorker().then(async (w) => {
    await w.setParameters(DIGIT_MODES.topBar);
    return w;
  }).catch(loadFailed);
  topWorkerPromise.catch(() => (topWorkerPromise = null));
  return topWorkerPromise;
}

async function recognize(worker: Worker, canvas: HTMLCanvasElement): Promise<{ text: string; words: Word[]; raw: string }> {
  const { data } = await worker.recognize(canvas, {}, { blocks: true, text: true });
  const zh = /[\u4e00-\u9fff]/.test(data.text ?? "");
  const words: Word[] = [];
  for (const b of data.blocks ?? [])
    for (const p of b.paragraphs)
      for (const l of p.lines) {
        // Chinese reads one character per word: join the characters of a line ("小 推 车", "108 级", "88.4 万").
        const line: { text: string; bbox: Word["bbox"] }[] = [];
        for (const w of l.words) {
          const prev = line[line.length - 1];
          if (prev && /[\u4e00-\u9fff]$|^[\d.]+$/.test(prev.text) && /^[\u4e00-\u9fff]/.test(w.text) && !(/^[\d.]+$/.test(prev.text) && !/^[级万亿]/.test(w.text)))
            line[line.length - 1] = { text: prev.text + w.text, bbox: { x0: prev.bbox.x0, y0: Math.min(prev.bbox.y0, w.bbox.y0), x1: w.bbox.x1, y1: Math.max(prev.bbox.y1, w.bbox.y1) } };
          else line.push({ text: w.text, bbox: w.bbox });
        }
        for (const w of line) words.push({ text: toEnglish(zh ? zhMisread万(w.text) : w.text), bbox: w.bbox });
      }
  return { text: toEnglish(zh ? zhMisread万(data.text ?? "") : (data.text ?? "")), words, raw: data.text ?? "" };
}

/** Read each badge separately when the whole gear area misses a badge. */
async function readGear(file: File, lane: number): Promise<number[] | undefined> {
  const band = await gearBand(file);
  const badges = await recognize(await getDigitWorker("gearBadges", lane), band);
  const complete = parseGearBadges(badges.words);
  if (complete) {
    // A badge's last digit can drop ("+250" read "+25"): read a two-digit badge again on its own, enlarged.
    const slot = await getDigitWorker("gearBadges", lane);
    for (const w of badges.words.filter((w) => /^\+[1-9]\d$/.test(w.text))) {
      const { x0, y0, x1, y1 } = w.bbox, h = y1 - y0;
      const badge = crop(band, x0 - h * 0.5, y0 - h * 0.8, x1 + h * 1.2, y1 + h * 0.8);
      const big = newCanvas();
      big.width = badge.width * 2 + 24;
      big.height = badge.height * 2 + 24;
      const ctx = ctx2d(big);
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, big.width, big.height);
      ctx.drawImage(badge, 12, 12, badge.width * 2, badge.height * 2);
      const again = (await slot.recognize(big)).data.text.trim().match(/^\+?\s*([1-9]\d{2})$/);
      const k = complete.indexOf(Number(w.text.slice(1)));
      if (again && k >= 0 && again[1].startsWith(w.text.slice(1))) complete[k] = Number(again[1]);
    }
    return complete;
  }
  // White badge digits (some screens): read again keeping white text too.
  const whiteBand = await gearBand(file, true);
  const whiteRead = parseGearBadges((await recognize(await getDigitWorker("gearBadges", lane), whiteBand)).words, true);
  if (whiteRead) return whiteRead;

  const worker = await getDigitWorker("gearSlot", lane);
  // Badge centers in the uncropped Character screen, in the planner's top-to-bottom order.
  const centers = [
    [0.885, 0.363],
    [0.15, 0.394],
    [0.925, 0.451],
    [0.15, 0.513],
    [0.885, 0.54],
  ];
  const levels: number[] = [];
  for (const [x, y] of centers) {
    const centerY = (y - 0.2) / 0.4;
    const badge = crop(
      band,
      (x - 0.045) * band.width,
      (centerY - 0.025) * band.height,
      (x + 0.045) * band.width,
      (centerY + 0.025) * band.height,
    );
    const enlarged = newCanvas();
    const pad = 12;
    enlarged.width = badge.width * 2 + pad * 2;
    enlarged.height = badge.height * 2 + pad * 2;
    const ctx = ctx2d(enlarged);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, enlarged.width, enlarged.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(badge, pad, pad, badge.width * 2, badge.height * 2);
    const { data } = await worker.recognize(enlarged);
    const level = data.text.trim().match(/^\+?\s*([1-9]\d{0,2})$/);
    if (!level) return undefined;
    levels.push(Number(level[1]));
  }
  return levels;
}

/**
 * The Character screen's "438K/1.53M" read up close: the word found on the scaled screen, cut from
 * the full-size screenshot, enlarged on white and read with a digits-only reader.
 */
async function readXpClose(file: File, canvas: HTMLCanvasElement, words: Word[], lane: number): Promise<{ xp?: string; need?: string }> {
  // The EXP figures carry K, M or B ("3.23M/3.54M"); the level beside it ("109/110") doesn't.
  // German "5,16 Mio./11,5" can lose the second unit: the first one is enough.
  // Chinese "499万/1159万" can read "4995/11595", 万 as a 5.
  const word = words.find((w) => /\d[\d.,]*[KMB]?\s*\/\s*\d[\d.,]*[KMB]|\d[\d.,]*[KMB]\w{0,2}\s*\/\s*\d/i.test(w.text) || (zhLane[lane] && /^\d{3,}\/\d{3,}$/.test(w.text.trim())));
  if (!word) return {};
  const full = await fullCanvas(file);
  const k = full.width / canvas.width;
  const { x0, y0, x1, y1 } = word.bbox;
  const padX = (y1 - y0) * 1.2, padY = (y1 - y0) * 0.5;
  const sx = Math.max(0, (x0 - padX) * k), sy = Math.max(0, (y0 - padY) * k);
  const sw = Math.min(full.width - sx, (x1 - x0 + padX * 2) * k), sh = Math.min(full.height - sy, (y1 - y0 + padY * 2) * k);
  // Text about 60 px tall reads best.
  const scale = Math.max(1, 60 / ((y1 - y0) * k));
  const big = newCanvas();
  big.width = Math.round(sw * scale);
  big.height = Math.round(sh * scale);
  const ctx = ctx2d(big);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(full, sx, sy, sw, sh, 0, 0, big.width, big.height);
  const reader = await getDigitWorker("cost", lane);
  const txt = await readAmount(reader, big, lane);
  return parseCharacterXp(toEnglish(txt));
}

/**
 * The big "Level 110/120" on the Character screen, read again on its own when the whole screen's
 * pass splits its digits ("Level 1 1 0, 20"): the digits sit just right of the word "Level", about
 * twice its height, on the same baseline.
 */
async function readLevelClose(file: File, canvas: HTMLCanvasElement, words: Word[], lane: number, need?: string): Promise<number | undefined> {
  const word = words.find((w) => /^level$/i.test(w.text.trim()));
  if (!word) return undefined;
  const full = await fullCanvas(file);
  const k = full.width / canvas.width;
  const { x0, y0, x1, y1 } = word.bbox;
  const h = y1 - y0;
  const sx = Math.max(0, (x1 + h * 0.1) * k), sy = Math.max(0, (y1 - h * 2.8) * k);
  const sw = Math.min(full.width - sx, (x1 - x0) * 3.6 * k), sh = Math.min(full.height - sy, h * 3.3 * k);
  if (sw <= 0 || sh <= 0) return undefined;
  // The digits are about twice the word's height; about 60 px tall reads best.
  const scale = Math.min(4, Math.max(0.25, 60 / (h * 2 * k)));
  const big = newCanvas();
  big.width = Math.round(sw * scale);
  big.height = Math.round(sh * scale);
  const ctx = ctx2d(big);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(full, sx, sy, sw, sh, 0, 0, big.width, big.height);
  const reader = await getDigitWorker("cost", lane);
  const text = (await reader.recognize(big)).data.text.replace(/\s+/g, "");
  return parseLevelShown(text.replace(/^(\d{1,3})\/?(\d{1,3})$/, "$1/$2").replace(/\//, " / ").trim(), need);
}

/** The screenshot at its own resolution (capped at 2000 px wide), for reading small text. */
async function fullCanvas(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await bitmapOf(file);
  const scale = Math.min(1, 2000 / bitmap.width);
  const c = newCanvas();
  c.width = Math.round(bitmap.width * scale);
  c.height = Math.round(bitmap.height * scale);
  const ctx = ctx2d(c);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, c.width, c.height);
  bitmap.close();
  return c;
}

/** Icon finding works on a smooth copy this wide: enough detail for exact boxes, small enough to be quick. */
const ICON_WORK = 600;
function smoothDraw(dst: HTMLCanvasElement, src: HTMLCanvasElement) {
  const ctx = ctx2d(dst);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, dst.width, dst.height);
}

const pixels = (c: HTMLCanvasElement) => ctx2d(c).getImageData(0, 0, c.width, c.height);

/** A 12×12 thumbnail of an area, lightly blurred first so devices with different scaling compare alike. */
function thumbnail(src: CanvasImageSource, x: number, y: number, w: number, h: number): Uint8ClampedArray {
  const blurred = newCanvas();
  blurred.width = Math.round(w);
  blurred.height = Math.round(h);
  const bctx = ctx2d(blurred);
  bctx.filter = `blur(${(w / 60).toFixed(2)}px)`;
  bctx.drawImage(src, x, y, w, h, 0, 0, blurred.width, blurred.height);
  const small = newCanvas();
  small.width = small.height = THUMB;
  const sctx = ctx2d(small);
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(blurred, 0, 0, THUMB, THUMB);
  return sctx.getImageData(0, 0, THUMB, THUMB).data;
}

let templatesPromise: Promise<Partial<Record<BagItem, Uint8ClampedArray>>> | null = null;
/** Reference icons for each Backpack item the planner uses (public/art/bag). */
function bagTemplates() {
  templatesPromise ??= Promise.all(
    BAG_ITEMS.map(
      (item) =>
        new Promise<[BagItem, Uint8ClampedArray]>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve([item, thumbnail(img, 0, 0, img.naturalWidth, img.naturalHeight)]);
          img.onerror = reject;
          img.src = `${import.meta.env.BASE_URL}art/bag/${item}.png?v=${__BUILD_ID__}`;
        }),
    ),
  ).then((pairs) => Object.fromEntries(pairs));
  templatesPromise.catch(() => (templatesPromise = null));
  return templatesPromise;
}

/** Ink as a black-on-white canvas with its text scaled to about 36 px tall, which suits the reader. */
function inkCanvas(ink: Ink): HTMLCanvasElement {
  const scale = 36 / Math.max(1, ink.height);
  const pad = 12;
  const src = newCanvas();
  src.width = ink.width;
  src.height = ink.height;
  const sctx = ctx2d(src);
  const img = sctx.createImageData(ink.width, ink.height);
  for (let i = 0; i < ink.ink.length; i++) {
    const v = ink.ink[i] ? 0 : 255;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  sctx.putImageData(img, 0, 0);
  const out = newCanvas();
  out.width = Math.max(1, Math.round(ink.width * scale)) + pad * 2;
  out.height = 36 + pad * 2;
  const ctx = ctx2d(out);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, pad, pad, out.width - pad * 2, 36);
  return out;
}

/**
 * Backpack: find every item icon, identify the ones the planner uses, and read each one's count from
 * its corner plate. Rolla comes from the first number in the top bar.
 */
async function readBackpack(full: HTMLCanvasElement, lane: number): Promise<Pick<ScreenRead, "bag" | "rola">> {
  const work = newCanvas();
  work.width = ICON_WORK;
  work.height = Math.round((full.height * ICON_WORK) / full.width);
  smoothDraw(work, full);
  const scale = full.width / work.width;
  const icons = findIcons(pixels(work)).map((b) => ({ x: b.x * scale, y: b.y * scale, w: b.w * scale, h: b.h * scale }));
  const templates = await bagTemplates();
  const rola = await readTopRola(full, lane);

  // Identify first; if two icons look like the same item, keep the closer match.
  const best = new Map<BagItem, { distance: number; icon: (typeof icons)[number] }>();
  for (const icon of icons) {
    const match = identify(thumbnail(full, icon.x, icon.y, icon.w, icon.h), templates);
    if (match && (!best.has(match.item) || match.distance < best.get(match.item)!.distance)) best.set(match.item, { distance: match.distance, icon });
  }

  const counter = await getDigitWorker("count", lane);
  const bag: Partial<Record<BagItem, number>> = {};
  for (const [item, { icon }] of best) {
    const corner = crop(full, icon.x + icon.w * 0.2, icon.y + icon.h * 0.6, icon.x + icon.w * 0.99, icon.y + icon.h * 0.97);
    const plate = findPlate(pixels(corner));
    if (!plate) continue;
    const plateCanvas = crop(corner, plate.x, plate.y, plate.x + plate.w, plate.y + plate.h);
    // Enlarge before picking out the text, as the counts are small.
    const big = newCanvas();
    big.width = plateCanvas.width * 3;
    big.height = plateCanvas.height * 3;
    const bctx = ctx2d(big);
    bctx.imageSmoothingQuality = "high";
    bctx.drawImage(plateCanvas, 0, 0, big.width, big.height);
    const number = trimNumber(whiteInk(pixels(big)));
    if (!number) continue;
    const text = toEnglish(await readAmount(counter, inkCanvas(number), lane)).replace(/\s/g, "");
    const value = parseAmount(text);
    if (Number.isFinite(value)) bag[item] = value;
  }

  return { bag, rola };
}

/**
 * Reads an amount (black on white), as the screen writes it ("3,01 T."): pass it through toEnglish.
 * With decimal commas, first makes them bolder and puts back any the reader skips.
 */
async function readAmount(reader: Worker, canvas: HTMLCanvasElement, lane: number): Promise<string> {
  if (!wordyNumbers[lane] || zhLane[lane]) return (await reader.recognize(canvas)).data.text;
  const c = ctx2d(canvas), img = c.getImageData(0, 0, canvas.width, canvas.height);
  const bold = boldCommas(img);
  img.data.set(bold.data);
  c.putImageData(img, 0, 0);
  const { data } = await reader.recognize(canvas, {}, { blocks: true, text: true });
  const symbols = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words.flatMap((w) => w.symbols))));
  return symbols.length ? symbolText(symbols, bold.commas, (b) => tShaped(bold, b)) : data.text;
}

/**
 * Rolla: the first amount in the top bar. The K/M after it sits right against a + button and is
 * sometimes dropped, so try the bar as is and enlarged, and prefer a read that keeps its K/M/B.
 */
async function readTopRola(full: HTMLCanvasElement, lane: number): Promise<number | undefined> {
  const top = crop(full, full.width * 0.4, full.height * 0.025, full.width, full.height * 0.1);
  const big = newCanvas();
  big.width = top.width * 2;
  big.height = top.height * 2;
  const ctx = ctx2d(big);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(top, 0, 0, big.width, big.height);
  // The amount alone, cut out as the item counts are: reliably keeps its K.
  const enlarged = newCanvas();
  enlarged.width = top.width * 3;
  enlarged.height = top.height * 3;
  const ectx = ctx2d(enlarged);
  ectx.imageSmoothingQuality = "high";
  ectx.drawImage(top, 0, 0, enlarged.width, enlarged.height);
  const number = firstPillNumber(pixels(enlarged));
  // Chinese: the amount alone can lose its 万 ("129"), which the wider read keeps as digits ("12975").
  let pillDigits = "";
  if (number) {
    // A decimal comma ("1,29M") is a dot here.
    const text = (await (await getDigitWorker("count", lane)).recognize(inkCanvas(number))).data.text.replace(/\s/g, "").replace(/,(\d{1,2})(?=[KMB]$)/, ".$1");
    const value = parseAmount(text);
    if (/^\d[\d.]*[KMB]$/.test(text) && Number.isFinite(value)) return value;
    if (zhLane[lane] && /^\d{1,4}$/.test(text)) pillDigits = text;
  }
  const reader = zhLane[lane] ? await getDigitWorker("topBar", lane) : englishDigits(await getTopWorker(), lane);
  await reader.setParameters(digitMode("topBar", lane));
  let fallback: number | undefined;
  for (const canvas of [top, big, masked(top)]) {
    const text = firstAmount((await reader.recognize(canvas)).data.text);
    const value = text ? parseAmount(text) : NaN;
    if (!Number.isFinite(value)) continue;
    if (/[KMB]$/i.test(text!)) return value;
    if (pillDigits && text!.length > pillDigits.length && text!.startsWith(pillDigits)) return Number(pillDigits) * 1e4;
    fallback ??= value;
  }
  return fallback;
}

/**
 * Furniture Upgrade: find the Upgrade Cost chips, tell each material by its icon's colour, and read
 * the "have/need" amounts on the plate under it.
 */
async function readCosts(full: HTMLCanvasElement, lane: number): Promise<UpgradeCost[]> {
  const work = newCanvas();
  work.width = ICON_WORK;
  work.height = Math.round((full.height * ICON_WORK) / full.width);
  smoothDraw(work, full);
  const s = full.width / work.width;
  const reader = await getDigitWorker("cost", lane);
  const all = pixels(full);
  const costs: UpgradeCost[] = [];
  const chips = findChips(pixels(work));
  const mids = chips.map((c) => (c.x + c.w / 2) * s);
  for (const [k, chip] of chips.entries()) {
    const box = { x: chip.x * s, y: chip.y * s, w: chip.w * s, h: chip.h * s };
    const item = nearestItem(iconColour(all, box));
    // Long amounts ("58,8 T./12 T.", "1,29 Mio./12,6 T.") run wider than the chip: the plate reaches
    // halfway to the next chip, and as far again past the end ones. Text cut at an edge is dropped.
    const half = (chips.length > 1 ? (mids[chips.length - 1] - mids[0]) / (chips.length - 1) : box.w * 1.4) / 2;
    const x0 = Math.max(0, Math.min(box.x, k > 0 ? (mids[k - 1] + mids[k]) / 2 : mids[k] - half * 1.2));
    const x1 = Math.min(full.width, Math.max(box.x + box.w, k < chips.length - 1 ? (mids[k] + mids[k + 1]) / 2 : mids[k] + half * 1.2));
    // The plate is the chip's bottom quarter. Enlarge it on black, then keep the light text.
    // A plate longer than its share of the row: try again reaching a little into the next one's.
    let cutLeft = false;
    for (const [share, more] of [[0.26, 0], [0.22, 0], [0.3, 0], [0.26, 0.35]]) {
      // The first digit was cut at the plate's left edge (",29 Mio."): only reaching wider helps.
      if (cutLeft && !more) continue;
      const ax = Math.max(0, x0 - half * more), pw = Math.min(full.width, x1 + half * more) - ax;
      const ph = box.h * share, pad = 12;
      const big = newCanvas();
      big.width = Math.round(pw * 2) + pad * 2;
      big.height = Math.round(ph * 2) + pad * 2;
      const ctx = ctx2d(big);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, big.width, big.height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(full, ax, box.y + box.h - ph, pw, ph, pad, pad, pw * 2, ph * 2);
      const img = ctx.getImageData(0, 0, big.width, big.height);
      // Long amounts touch where plates meet, and a digit cut there ("1" of "1,29 Mio.") must stay:
      // keep ink touching only the crop's sides.
      const ink = clearEdgeInk(plateInk(img), { x: pad, y: pad, w: pw * 2, h: ph * 2 }, !wordyNumbers[lane] || zhLane[lane]);
      img.data.set(ink.data);
      ctx.putImageData(img, 0, 0);
      const raw = await readAmount(reader, big, lane);
      cutLeft ||= /^\s*[.,]/.test(raw);
      // Portuguese "3,23 mil" ends under the next plate, and the game shows "3,23 mi" or "3,23 m".
      // shortcut: a need in millions (mi) on a chip before the last reads as thousands; check the have/need sizes if that turns up.
      const cutMil = k < chips.length - 1 && /\/\s*\d[\d.,]*\s*mi?\s*$/.test(raw);
      const cost = parseCost(toEnglish(cutMil ? raw.replace(/mi?\s*$/, "mil") : raw));
      // Ending on a comma, the amount was cut off ("58,8 T./7,").
      if (cost && !/,\s*$/.test(raw)) {
        costs.push({ item, ...cost });
        break;
      }
    }
  }
  // A plate that didn't read: read the whole row at once and split it at the slashes. Long amounts
  // (German, Portuguese) run past their chip into the next plate, where cutting per chip breaks them.
  if (costs.length < chips.length && chips.length > 1) {
    const box = { y: chips[0].y * s, h: chips[0].h * s };
    const half = (mids[chips.length - 1] - mids[0]) / (chips.length - 1) / 2;
    const x0 = Math.max(0, mids[0] - half * 1.3), pw = Math.min(full.width, mids[chips.length - 1] + half * 1.3) - x0;
    const ph = box.h * 0.26, pad = 12;
    const big = newCanvas();
    big.width = Math.round(pw * 2) + pad * 2;
    big.height = Math.round(ph * 2) + pad * 2;
    const ctx = ctx2d(big);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, big.width, big.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(full, x0, box.y + box.h - ph, pw, ph, pad, pad, pw * 2, ph * 2);
    const img = ctx.getImageData(0, 0, big.width, big.height);
    img.data.set(clearEdgeInk(plateInk(img), { x: pad, y: pad, w: pw * 2, h: ph * 2 }).data);
    ctx.putImageData(img, 0, 0);
    const rawRow = (await reader.recognize(big)).data.text;
    const row = parseCostRow(toEnglish(rawRow));
    if (row.length === chips.length) return row.map((c, k) => ({ item: nearestItem(iconColour(all, { x: chips[k].x * s, y: chips[k].y * s, w: chips[k].w * s, h: chips[k].h * s })), ...c }));
  }
  return costs;
}

/** `seasonHint` turns EXP into a level when the screenshot set has no season screen. */
/** The readers tried, in order, on a screen the English pass doesn't recognise. */
const OTHER_READERS = ["rus+eng", "chi_sim+eng"];
/** The reader that last recognised a game screen in this browser ("eng" for every Latin-letter language). */
const GAME_READER_KEY = "sxs.gameReader";
function gameReader(): string | null {
  try {
    return localStorage.getItem(GAME_READER_KEY);
  } catch {
    return null;
  }
}
function rememberGameReader(lang: string) {
  try {
    localStorage.setItem(GAME_READER_KEY, lang);
  } catch {
    /* storage off: every reader is tried each time */
  }
}

let active = 0;
/**
 * Reads one screenshot. `lane` (0 or 1) picks which readers to use, so two screenshots can be read
 * at the same time, one in each lane. `live`: it's the player's own game screen, from the app.
 */
export async function readScreenshot(file: File, seasonHint: number, lane = 0, seen?: SeenText, live = false): Promise<ScreenRead> {
  active++;
  try {
    if (seen) {
      const skills = await skillsFromSeen(file, seen);
      if (skills) return skills;
    }
    const l = Math.min(LANES - 1, Math.max(0, lane));
    // Trying every language makes a read several times slower, so try only the game's own. A picked
    // screenshot that still isn't recognised gets them all: the game's language may have changed.
    const known = gameReader();
    if (!known) return await readOne(file, seasonHint, l, OTHER_READERS);
    const read = await readOne(file, seasonHint, l, OTHER_READERS.filter((x) => x === known));
    return read.kind === "unknown" && !live ? await readOne(file, seasonHint, l, OTHER_READERS) : read;
  } catch (e) {
    if (e instanceof ReadError) throw e;
    // A canvas the browser couldn't make shows up as a failed draw or a missing image.
    const msg = String((e as Error)?.message ?? e);
    if (/memory|allocation|canvas|null/i.test(msg)) throw new ReadError("MEM", msg);
    throw new ReadError("READ", msg);
  } finally {
    // Free the canvases once no read is using them.
    if (--active === 0) releaseCanvases();
  }
}

/** Words already read from the screenshot (by the SxS Overlay app), boxes in pixels of a picture `width` wide. */
export type SeenText = { words: { t: string; x0: number; y0: number; x1: number; y1: number }[]; width: number };

/**
 * The Skill screen from words the app already read: they show it's the Skill screen and where its
 * Technique tab is, which is all the text this screen needs. The slots are matched by their icons as
 * usual. Anything else (or no Technique tab) returns undefined, to be read the usual way.
 */
async function skillsFromSeen(file: File, seen: SeenText): Promise<ScreenRead | undefined> {
  if (classify(seen.words.map((w) => w.t).join(" ")) !== "skills") return undefined;
  const tab = seen.words.find((w) => /^technique$/i.test(w.t.replace(/[^a-z]/gi, "")));
  if (!tab || !(seen.width > 0)) return undefined;
  const canvas = await loadCanvas(file);
  const tabY = (((tab.y0 + tab.y1) / 2) * canvas.width) / seen.width;
  const skillSlots = await readSkillSlots(ctx2d(canvas).getImageData(0, 0, canvas.width, canvas.height), tabY);
  return { file: file.name, kind: "skills", skillSlots };
}

async function readOne(file: File, seasonHint: number, lane: number, others: string[]): Promise<ScreenRead> {
  const [worker, two] = await Promise.all([page(lane * 2), page(lane * 2 + 1)]);
  const canvas = await loadCanvas(file);
  const sharpCanvas = masked(canvas);
  // Two readers, one pass each, at the same time: about half the wait of reading one after the other.
  let [plain, sharp] = await Promise.all([recognize(worker, canvas), recognize(two, sharpCanvas)]);
  let text = `${plain.text}\n${sharp.text}`;
  wordyNumbers[lane] = WORDY.test(`${plain.raw}\n${sharp.raw}`);
  zhLane[lane] = false;
  let kind = classify(text);
  if (kind !== "unknown") rememberGameReader("eng");
  let chiRaw = "";
  // Nothing English on it: maybe the game is in Russian or Chinese. Read it again with those readers.
  for (const lang of others) {
    if (kind !== "unknown") break;
    const [r1, r2] = await Promise.all([langPage(lang, lane * 2), langPage(lang, lane * 2 + 1)]);
    const [rp, rs] = await Promise.all([recognize(r1, canvas), recognize(r2, sharpCanvas)]);
    const rtext = `${rp.text}\n${rs.text}`;
    if (lang.startsWith("chi")) chiRaw = `${rp.raw}\n${rs.raw}`;
    if (classify(rtext) !== "unknown") {
      [plain, sharp, text, kind] = [rp, rs, rtext, classify(rtext)];
      rememberGameReader(lang);
      if (lang.startsWith("chi")) zhLane[lane] = wordyNumbers[lane] = true;
    } else if (import.meta.env.DEV) (globalThis as { __langText?: Record<string, string> }).__langText = { ...(globalThis as { __langText?: Record<string, string> }).__langText, [`${file.name} ${lang}`]: `${text}\n----\n${rtext}` };
  }
  let skillSlots: SkillsRead | undefined;
  // The Skill screen's tab names often don't read (light text on a dark bar), but its grid of
  // "Lv. 109" labels does: when there are several, check the slots for skill icons.
  const lvLabels = (text.match(/\bl[vy]\.?\s*\d/gi) ?? []).length;
  if (kind === "skills" || (kind === "unknown" && lvLabels >= 5)) {
    const tab = [...plain.words, ...sharp.words].find((w) => /^technique$/i.test(w.text.replace(/[^a-z]/gi, "")));
    const ctx = ctx2d(canvas);
    const slots = await readSkillSlots(ctx.getImageData(0, 0, canvas.width, canvas.height), tab ? (tab.bbox.y0 + tab.bbox.y1) / 2 : undefined);
    const found = [...slots.skills, ...slots.charms].filter(Boolean).length;
    // Matched icons and plainly empty slots both say it's the Skill screen.
    if (kind === "skills" || found >= 4 || found + slots.empty >= 6) {
      kind = "skills";
      skillSlots = slots;
    }
  }

  // The Backpack has almost no words, so look for its grid of item icons instead.
  let full: HTMLCanvasElement | null = null;
  if (kind === "unknown") {
    full = await fullCanvas(file);
    const work = newCanvas();
    work.width = ICON_WORK;
    work.height = Math.round((full.height * ICON_WORK) / full.width);
    smoothDraw(work, full);
    if (findIcons(pixels(work)).length >= 12) {
      kind = "backpack";
      // A Chinese Backpack has few words but its counts carry 万 ("2.13万").
      if ((chiRaw.match(/万/g) ?? []).length >= 2) zhLane[lane] = wordyNumbers[lane] = true;
    }
  }
  const out: ScreenRead = { file: file.name, kind };
  if (skillSlots) out.skillSlots = skillSlots;
  if (kind === "backpack" && full) Object.assign(out, await readBackpack(full, lane));

  if (kind === "upgrade") {
    full ??= await fullCanvas(file);
    out.upgrade = {
      item: upgradeItem(plain.text) ?? upgradeItem(sharp.text),
      ...upgradeLevels(plain.words),
      costs: await readCosts(full, lane),
    };
    // The other pass when this one missed the pair ("Lv.108 → Lv.109"), or got only one side of it.
    if (out.upgrade.to === undefined) {
      const other = upgradeLevels(sharp.words);
      if (other.to !== undefined || out.upgrade.from === undefined) Object.assign(out.upgrade, other);
    }
    // An upgrade is always one level.
    if (out.upgrade.from !== undefined && out.upgrade.to === undefined) out.upgrade.to = out.upgrade.from + 1;
  }

  if (kind === "bed") {
    const a = parseBed(plain.text), b = parseBed(sharp.text);
    const rate = a.rate ?? b.rate, bedXp = a.bedXp ?? b.bedXp;
    if (rate) out.rate = rate;
    if (bedXp) out.bedXp = bedXp;
  }

  if (kind === "character") {
    // The plain pass reads these digits more faithfully than the cleaned one.
    let xp = parseCharacterXp(plain.text).need ? parseCharacterXp(plain.text) : parseCharacterXp(sharp.text);
    // The EXP line is small grey text: read it again on its own, enlarged, with digits only.
    const close = await readXpClose(file, canvas, [...plain.words, ...sharp.words], lane);
    if (close.need) xp = close;
    Object.assign(out, xp);
    out.levelSeen = parseLevelShown(plain.text, xp.need) ?? parseLevelShown(sharp.text, xp.need) ?? (await readLevelClose(file, canvas, plain.words, lane, xp.need)) ?? parseAvatarLevel(plain.text, xp.need) ?? parseAvatarLevel(sharp.text, xp.need);
    // The big number didn't read: when the EXP fits two levels, the one seen on the screen.
    out.levelSeen ??= xp.need ? levelAmong(text, levelsFromNeed(seasonHint, xp.need)) : undefined;
    const level = pickLevel(seasonHint, xp.need, out.levelSeen);
    if (level) out.level = level;
    out.gear = await readGear(file, lane);
  }

  if (kind === "progression") {
    out.season = parseSeason(text);
    const season = out.season ?? seasonHint;
    const a = parseProgression(sharp.words, season, false, canvas.width);
    const b = parseProgression(plain.words, season, false, canvas.width);
    out.levels = { ...b, ...Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)) };
    // Season 2's points are outlined grey on a pale background: read them again cleaned up for that.
    if (Object.values(out.levels).filter((v) => v !== undefined).length < 5) {
      // On a Chinese screen 分 reads as digits with the English reader.
      const reader = zhLane[lane] ? await langPage("chi_sim+eng", lane * 2 + 1) : two;
      const ow = (await recognize(reader, outlinedText(canvas))).words;
      const set = (l: object) => Object.fromEntries(Object.entries(l).filter(([, v]) => v !== undefined));
      // The plain pass, read loosely too: it can keep a figure the cleaned one lost ("2640 Pkt."). Not
      // the Character's: any figure fits its points, so a misread digit can't be caught.
      const c = parseProgression(ow, season, true, canvas.width);
      const { character: _, ...d } = parseProgression(plain.words, season, true, canvas.width);
      out.levels = { ...set(d), ...set(c), ...set(out.levels) };
      out.levels = fillFromTotal(out.levels, season, progressTotal([...plain.words, ...sharp.words, ...ow], canvas.width, canvas.height));
    }
  }

  if (kind === "cart") {
    const words = [...sharp.words, ...plain.words];
    // All eight lines read cleanly from the whole panel: take them in order, no measuring needed.
    const inOrder = cartValuesInOrder(sharp.words) ?? cartValuesInOrder(plain.words) ?? cartValuesInOrder(words);
    const title = words.find((w) => /cart$/i.test(w.text));
    const rows = inOrder
      ? null
      : (cartRowCentres(words) ?? (title ? cartBarsFromPixels(pixels(canvas), (title.bbox.y0 + title.bbox.y1) / 2) : null));
    if (inOrder) out.cart = inOrder;
    if (rows) {
      const rowWorker = await getDigitWorker("cartRow", lane);
      out.cart = {};
      const used = new Set<Word>();
      for (let k = 0; k < CART_ROWS.length; k++) {
        const y = rows.centres[k];
        // A value already read cleanly from the whole panel ("+10854/h") wins.
        // A line never fills two rows (the plain and masked reads of it count as one).
        const clean = words.find(
          (w) =>
            !used.has(w) &&
            CART_RATE.test(w.text) &&
            Math.abs((w.bbox.y0 + w.bbox.y1) / 2 - y) < rows.pitch * 0.4 &&
            ![...used].some((u) => Math.abs((u.bbox.y0 + u.bbox.y1) / 2 - (w.bbox.y0 + w.bbox.y1) / 2) < rows.pitch * 0.3),
        );
        // Amounts with words and decimal commas ("+1,41 k/h"): the whole-page read misreads them
        // ("+1.40K/h") more often than the row read.
        if (clean && !(wordyNumbers[lane] && !zhLane[lane])) {
          used.add(clean);
          out.cart[CART_ROWS[k]] = parseCartValue(clean.text);
          continue;
        }
        // Otherwise read the row on its own, digits only. A crop edge that clips the next bar can
        // spoil a read, so try a few heights and keep the first that reads as "+N/h".
        let fallback: number | undefined;
        for (const share of [0.4, 0.34, 0.46]) {
          const half = rows.pitch * share;
          if (y + half > sharpCanvas.height) continue;
          const piece = crop(sharpCanvas, Math.max(0, rows.valueX - 15), y - half, sharpCanvas.width * 0.75, y + half);
          const text = (await rowWorker.recognize(piece)).data.text.replace(/\s/g, "");
          // The slash ends the number: "/h" reads differently in Russian ("/ч" as "/.") and Chinese ("/小时").
          const m = text.match(/\+?(\d[\d,.]*[kmb]?)\//i);
          const v = m ? parseCartValue(m[1]) : undefined;
          if (v !== undefined) {
            out.cart[CART_ROWS[k]] = v;
            fallback = undefined;
            break;
          }
          fallback ??= parseCartValue(text);
        }
        if (out.cart[CART_ROWS[k]] === undefined && fallback !== undefined) out.cart[CART_ROWS[k]] = fallback;
      }
    }
    // A note of what was seen, kept in this browser only, to track down misreads on other devices.
    try {
      const plus = (ws: Word[]) => ws.filter((w) => /[+/]/.test(w.text)).map((w) => `${w.text}@${Math.round(w.bbox.x0)},${Math.round((w.bbox.y0 + w.bbox.y1) / 2)}`);
      localStorage.setItem(
        "sxs.debug.cart",
        JSON.stringify({
          at: new Date().toISOString(),
          ua: navigator.userAgent,
          size: [canvas.width, canvas.height],
          plain: plain.text.slice(0, 1500),
          sharp: sharp.text.slice(0, 1500),
          plainWords: plus(plain.words),
          sharpWords: plus(sharp.words),
          title: words.filter((w) => /cart/i.test(w.text)).map((w) => `${w.text}@${Math.round((w.bbox.y0 + w.bbox.y1) / 2)}`),
          rows: rows && { centres: rows.centres.map(Math.round), pitch: Math.round(rows.pitch), valueX: Math.round(rows.valueX) },
          inOrder: !!inOrder,
          cart: out.cart,
          thumbs: [canvas, sharpCanvas].map((c) => {
            const t = newCanvas();
            t.width = 240;
            t.height = Math.round((c.height * 240) / c.width);
            ctx2d(t).drawImage(c, 0, 0, t.width, t.height);
            return t.toDataURL("image/jpeg", 0.7);
          }),
        }),
      );
    } catch {
      // Storage unavailable: no note.
    }
  }

  return out;
}
