// Reads planner values out of text recognized from game screenshots. Pure functions over
// recognized words, so they can be tested without running the recognizer.
import { getRule } from "../../data/seasons";
import { getSeason, parseAmount, seasons } from "../xp";

export interface Word {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

export type ScreenKind = "bed" | "cart" | "progression" | "character" | "backpack" | "upgrade" | "skills" | "unknown";

/**
 * A Portuguese, Spanish, French, German or Russian game screen's text in the English words and numbers the readers know
 * ("Nível" → "Level", "Madera/h" → "Wood/Hr", "80,5 mi" → "80.5M", "1,69K" → "1.69K"). English
 * passes through unchanged. Spanish, Portuguese, French, German, Russian and Chinese: every screen.
 */
const SEASON_LEVEL: [RegExp, string][] = [
  [/personaje|personagem/, "Character"],
  [/equipamiento|equipamento/, "Gear"],
  [/habilidad/, "Skill"],
  [/fantomon/, "Fantomon"],
  [/rel[ií]quia/u, "Relic"],
];
const FR_SEASON: [RegExp, string][] = [
  [/personnage/, "Character"],
  [/[ée]quipement/u, "Gear"],
  [/comp[ée]tence/u, "Skill"],
  [/fantomon/, "Fantomon"],
  [/relique/, "Relic"],
];
const DE_SEASON: [RegExp, string][] = [
  [/charakter/, "Character"],
  [/ausr[üu]stung/u, "Gear"],
  [/f[äa]higkeit/u, "Skill"],
  [/fantomon/, "Fantomon"],
  [/relikt/, "Relic"],
];
const ITEMS: [RegExp, string][] = [
  [/\broherz/gi, "Raw Ore "],
  [/\bkampfessenz/gi, "Battle Essence "],
  [/\bchrono-sand\b/gi, "Chrono Sand"],
  [/\bleckereien/gi, "Treats "],
  [/\bholz/gi, "Wood "],
  [/\bstein(?!\p{L}*vorrat)/giu, "Stone"],
  [/\bminerai\s+brut\b/gi, "Raw Ore"],
  [/\bessence\s+de\s+combat\b/gi, "Battle Essence"],
  [/\bsable\s+chrono\b/gi, "Chrono Sand"],
  [/\bfriandises\b/gi, "Treats"],
  [/\bbois\b/gi, "Wood"],
  [/\bpierre\b/gi, "Stone"],
  [/\bminerale?s?\s+brutos?\b/gi, "Raw Ore"],
  [/\bmin[ée]rio\s+bruto\b/giu, "Raw Ore"],
  // "Essência" often reads "Esséncia".
  [/\bess[êée]ncia\s+de\s+batalha\b/giu, "Battle Essence"],
  [/\bareia\s+crono\b/gi, "Chrono Sand"],
  [/\b(?:guloseimas?|petiscos)\b/gi, "Treats"],
  [/\bmoeda\b/gi, "Rolla"],
  [/\bpedra\b/gi, "Stone"],
  [/\besencia\s+de\s+batalla\b/gi, "Battle Essence"],
  [/\bcronoarena\b/gi, "Chrono Sand"],
  [/\bgolosinas\b/gi, "Treats"],
  [/\bmadei?ra\b/gi, "Wood"],
  [/\bpiedra\b/gi, "Stone"],
];
// Russian: no \b (it only knows Latin letters), so "no letter before" instead.
const RU_SEASON: [string, string][] = [["персонаж", "Character"], ["снаряжени", "Gear"], ["навык", "Skill"], ["фантомон", "Fantomon"], ["реликви", "Relic"]];
const RU: [RegExp, string][] = [
  [/(?<!\p{L})ролл\p{L}*/giu, "Rolla"],
  [/(?<!\p{L})древесин\p{L}*/giu, "Wood"],
  [/(?<!\p{L})кам(?:ень|ня)(?!\p{L})/giu, "Stone"],
  [/(?<!\p{L})сыр\p{L}*\s+руд\p{L}*/giu, "Raw Ore"],
  [/(?<!\p{L})боев\p{L}*\s+эссенци\p{L}*/giu, "Battle Essence"],
  [/(?<!\p{L})хроно-пес\p{L}*/giu, "Chrono Sand"],
  [/(?<!\p{L})лакомств\p{L}*/giu, "Treats"],
  [/(?<!\p{L})оч\.?(?!\p{L})/giu, "pts"],
  [/улучшение\s+мебели/giu, "Furniture Upgrade"],
  [/прогресс\s+добычи/giu, "Yield Progress"],
  [/базовый\s+доход\s+ОП(?!\p{L})/gu, "Base EXP Yield"],
  [/(?<!\p{L})ОП(?!\p{L})/gu, "EXP"],
  [/(?<!\p{L})запас(?!\p{L})/giu, "Reserve"],
  [/\/\s*ч(?:ас)?\.?(?!\p{L})/giu, "/h"],
  [/(?<!\p{L})повозка(?!\p{L})/giu, "Cart"],
  [/быстрый\s+сбор/giu, "Quick Claim"],
  [/забрать\s+все/giu, "Claim All"],
  [/(?<!\p{L})уровень(?!\p{L})/giu, "Level"],
  [/(?<!\p{L})Ур\.(?=\s*\d|\s*$)/gmu, "Lv."],
  [/(?<!\p{L})АТК(?!\p{L})/gu, "ATK"],
  [/(?<!\p{L})ЗАЩ(?!\p{L})/gu, "DEF"],
  [/(?<!\p{L})СКР(?!\p{L})/gu, "SPD"],
];
function fromRussian(text: string): string {
  // Cyrillic К/М/В after a number are the K/M/B suffixes ("52,8К").
  let t = text
    .replace(/(\d)\s*([КМВ])(?!\p{L})/gu, (_, d: string, u: string) => d + ({ К: "K", М: "M", В: "B" }[u] ?? u))
    .replace(/сезонный\s+уровень\s+(\p{L}+)/giu, (m, what: string) => {
      const hit = RU_SEASON.find(([stem]) => what.toLowerCase().startsWith(stem));
      return hit ? `Season ${hit[1]} Level` : m;
    });
  for (const [re, en] of RU) t = t.replace(re, en);
  return t;
}

// Chinese: no spaces between words, and amounts in 万 (10,000) and 亿 (100 million).
const ZH_SEASON: [string, string][] = [["角色", "Character"], ["装备", "Gear"], ["技能", "Skill"], ["幻兽", "Fantomon"], ["古遗物", "Relic"]];
const ZH: [RegExp, string][] = [
  [/粗炼石/g, " Raw Ore "],
  [/历战精华/g, " Battle Essence "],
  [/时之砂/g, " Chrono Sand "],
  [/冻干/g, " Treats "],
  [/罗拉/g, " Rolla "],
  [/木材|木头/g, " Wood "],
  [/石头|石块/g, " Stone "],
  [/家具升级/g, " Furniture Upgrade "],
  [/经验每小时产量/g, " EXP/Hr "],
  [/经验基准产量/g, " Base EXP Yield "],
  [/产出进度/g, " Yield Progress "],
  [/每小时产量/g, "/Hr "],
  [/基准产量/g, " Yield "],
  [/储量/g, " Reserve "],
  [/\/\s*小时/g, "/h "],
  [/小推车/g, " Cart "],
  [/一键领取/g, " Claim All "],
  [/快捷领取/g, " Quick Claim "],
  [/攻击/g, " ATK "],
  [/防御/g, " DEF "],
  [/速度/g, " SPD "],
  [/生命/g, " HP "],
];
/** 3 figures, cut not rounded, as the English game shows them: 1159万 → 11.5M. */
function shortAmount(v: number): string {
  const [div, unit] = v >= 1e9 ? [1e9, "B"] : v >= 1e6 ? [1e6, "M"] : v >= 1e3 ? [1e3, "K"] : [1, ""];
  const x = v / div;
  const places = Math.max(0, 3 - String(Math.floor(x)).length);
  return `${(Math.floor(x * 10 ** places + 1e-9) / 10 ** places).toString()}${unit}`;
}
function fromChinese(text: string): string {
  let t = text
    .replace(/([\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, "$1")
    // With a decimal point the game shows 3 figures at most. A 4th that is a 5 is 万 read twice
    // ("2.935 万" = 2.93万); any other is a misread ("1.357 万" for 1.37万), left unconverted.
    .replace(/(\d[\d.]*)\s*(万|亿)/g, (m, n: string, u: string) => {
      if (n.includes(".") && n.replace(/\D/g, "").length > 3) {
        if (!n.endsWith("5")) return m;
        n = n.slice(0, -1);
      }
      return shortAmount(Number(n) * (u === "万" ? 1e4 : 1e8));
    })
    // The second character often misreads ("幻曾").
    .replace(/(角.|装.|技.|幻.|古遗.)总?赛季(?:等级|强化)/g, (_, what: string) => ` Season ${ZH_SEASON.find(([k]) => k[0] === what[0])![1]} Level `)
    .replace(/(\d)\s*分/g, "$1 pts ")
    .replace(/(\d{1,3})\s*级/g, " Lv.$1 ")
    .replace(/等级/g, " Level ");
  for (const [re, en] of ZH) t = t.replace(re, en);
  return t.trim();
}

export function toEnglish(text: string): string {
  let t = /[\u4e00-\u9fff]/.test(text) ? fromChinese(text) : text;
  t = (/[а-яё]/i.test(t) ? fromRussian(t) : t)
    .replace(/(\d[\d.,]*)\s*(mil|mi|bi)\b/gi, (_, n: string, u: string) =>
      // Portuguese writes 80,5 (a dot only separates thousands); a misread 80.5 is left alone.
      `${n.includes(",") ? n.replace(/\./g, "").replace(",", ".") : n}${{ mil: "K", mi: "M", bi: "B" }[u.toLowerCase() as "mil"]}`)
    // A decimal comma before K/M/B (English writes 1.69K; 1,234 stays a thousands separator).
    .replace(/(\d),\.(?=\d)/g, "$1.")
    // German writes "884 T." and "4,75 Mio.", and "/Std." for per hour.
    // Its dot often reads 7 or 1 ("58,8T7."), or is cut off at a crop's edge ("4,96 T").
    // A 7 can show up before it too: "33,4 T." read "33,47T." (amounts have 3 figures at most).
    .replace(/(\d+,\d+)7\s*(?=T\.)/g, (m, n: string) => (n.replace(/\D/g, "").length >= 3 ? n : m))
    .replace(/(\d)\s*T(?:[71]?\.|(?=\/|\s*$))/g, "$1K")
    .replace(/(\d)\s*Mi[o0]\.?/g, "$1M")
    .replace(/(\d)\s*Mrd\.?/g, "$1B")
    .replace(/\/\s*[S5]\s*td[.:!}]?/g, "/h")
    .replace(/\bPkt\./g, "pts")
    .replace(/\bsaison-(\p{L}+?)-?level\b/giu, (m, what: string) => {
      const hit = DE_SEASON.find(([re]) => re.test(what.toLowerCase()));
      return hit ? `Season ${hit[1]} Level` : m;
    })
    // Often misread ("Mdbelstiick-Aufristung").
    .replace(/\bm\S{0,2}belst\S{1,3}ck-?aufr\S{1,2}stung\b/giu, "Furniture Upgrade")
    .replace(/\bertragsfortschritt\b/gi, "Yield Progress")
    .replace(/\bbasis-EXP-ertrag\b/gi, "Base EXP Yield")
    .replace(/wagen\b/gi, "Cart")
    .replace(/\bschnell\s+einfordern\b/gi, "Quick Claim")
    .replace(/\balle\s+beanspruchen\b/gi, "Claim All")
    .replace(/\bANGR\b/g, "ATK")
    .replace(/\bv?VTD\b/gi, "DEF")
    .replace(/\bGESCHW\b/g, "SPD")
    // French writes "884 k" and "1,69 k".
    .replace(/(\d)\s*k(?![\p{L}])/gu, "$1K")
    .replace(/(\d)\s+([MB])(?![\p{L}])/gu, "$1$2")
    // Again, for the amounts the German and French suffixes just made.
    .replace(/(\d),(\d{1,2})(?=[KMB](?![a-z]))/g, "$1.$2")
    .replace(/(\d),(\d{1,2})(?=\s*[KMB](?![a-z]))/g, "$1.$2")
    // "Nivel de Personaje de Temporada"; the reader often drops or garbles the "Temporada" line.
    .replace(/\bn[ií]vel\s+de\s+(\p{L}+)\s+d[ea]\b(?:\W+(?:\p{Lu}\s+)?temporada\b)?/giu, (m, what: string) => {
      const hit = SEASON_LEVEL.find(([re]) => re.test(what.toLowerCase()));
      return hit ? `Season ${hit[1]} Level` : m;
    })
    // French: "Niveau de personnage de Saison", "Niveau d'équipement de Saison".
    .replace(/\bniveau\s+(?:de\s+|d['’]\s*)(\p{L}+)\s+de\s+saison\b/giu, (m, what: string) => {
      const hit = FR_SEASON.find(([re]) => re.test(what.toLowerCase()));
      return hit ? `Season ${hit[1]} Level` : m;
    })
    .replace(/\bam[ée]lioration\s+de\s+mobilier\b/giu, "Furniture Upgrade")
    .replace(/\bprogression\s+du\s+rendement\b/gi, "Yield Progress")
    .replace(/\bgain\s+d['’]\s*EXP\s+de\s+base\b/gi, "Base EXP Yield")
    .replace(/\bcharrette\b/gi, "Cart")
    .replace(/\br[ée]cup[ée]ration\s+rapide\b/giu, "Quick Claim")
    .replace(/\btout\s+r[ée]cup[ée]rer\b/giu, "Claim All")
    .replace(/\br[ée]serve\b/giu, "Reserve")
    .replace(/\bniveau\b/gi, "Level")
    .replace(/\bNiv\.(?=\s*\d|\s*$)/gm, "Lv.")
    .replace(/\bD[ÉE]F\b/gu, "DEF")
    .replace(/\bVIT\b/gi, "SPD")
    .replace(/\bpuntos\b/gi, "pts")
    .replace(/\bponto\(?s?\)?/gi, "pts")
    .replace(/\baprimoramento\s+de\s+m\S?vel\b/giu, "Furniture Upgrade")
    .replace(/\bcarrinho\b/gi, "Cart")
    .replace(/\bresgate\s+r[áa]pido\b/giu, "Quick Claim")
    .replace(/\bresgatar\s+tudo\b/gi, "Claim All")
    .replace(/\bmejora\s+de\s+inmobiliario\b/gi, "Furniture Upgrade")
    .replace(/\bprogres(?:o|so)\s+d[eo]\s+(?:producci[oó]n|rendimento)\b/gi, "Yield Progress")
    .replace(/\bEXP\s+B[aá]sica\s+Obtida\b/gi, "Base EXP Yield")
    .replace(/\breclamar\s+todo\b/gi, "Claim All")
    .replace(/\bobtener\s+todo\b/gi, "Quick Claim")
    .replace(/carro\b/gi, "Cart")
    .replace(/\breserva\s+de\b/gi, "Reserve")
    .replace(/\bn[iíl1]vel\b/gi, "Level")
    .replace(/\bNv\.(?=\s*\d|\s*$)/gm, "Lv.")
    .replace(/\bATQ\b/g, "ATK")
    .replace(/\b(?:VELOCIDADE|VEL)\b/g, "SPD");
  for (const [re, en] of ITEMS) t = t.replace(re, en);
  // "Wood/h", "EXP/H" → "/Hr"; Cart rates ("+13K/h") keep their /h.
  return t.replace(/(\p{L}{3,})\s*\/\s*h\b(?!r)/giu, "$1/Hr");
}

/** Which game screen this is, from its words. */
export function classify(text: string): ScreenKind {
  const t = text.toLowerCase();
  // The Skill screen (a loadout): its Technique / Charm / Shard tabs.
  if (/\btechnique\b/.test(t) && /\bcharm\b/.test(t) && /\bshard\b/.test(t)) return "skills";
  if (/exp\s*\/?\s*hr/.test(t) || /base exp yield/.test(t)) return "bed";
  if (/season (gear|skill|relic|fantomon|character) level/.test(t)) return "progression";
  // A Cart item's Furniture Upgrade screen ("Base Wood Yield", "Wood/Hr", "Upgrade Cost").
  // The item's name can be more than one word ("Base Chrono Sand Yield").
  if ((/base (\w+ ){1,3}yield/.test(t) || /furniture upgrade/.test(t)) && /\/\s*hr\b/.test(t)) return "upgrade";
  // "Quick Claim" and "Claim All" are on the Cart panel only; they still read when its rows don't.
  if (/cart/.test(t) && (/\/h\b/.test(t) || /quick\s*claim|claim\s*all/.test(t))) return "cart";
  // The title can fail to read; "Claim All" with per-hour rates is still the Cart.
  if (/claim\s*all/.test(t) && /\d\/h\b/.test(t)) return "cart";
  // The season's Gear tab also lists ATK/DEF/SPD bonuses, but isn't the Character screen.
  if (/gear rating|total bonus stats/.test(t)) return "unknown";
  if (/\batk\b/.test(t) && /\bdef\b/.test(t) && /\bspd\b/.test(t)) return "character";
  return "unknown";
}

const midY = (w: Word) => (w.bbox.y0 + w.bbox.y1) / 2;
const midX = (w: Word) => (w.bbox.x0 + w.bbox.x1) / 2;
/** Common misreads in game fonts: S read as $ or 5, O as 0, l/I as 1. */
const digits = (s: string) => s.replace(/[oO]/g, "0").replace(/[lI|]/g, "1").replace(/[^\d]/g, "");

/** Bed: EXP per hour, and the EXP waiting to be claimed (Yield Progress, like "5.73M/13.1M"). */
export function parseBed(text: string): { rate?: number; bedXp?: string } {
  // The bed shows big rates shortened ("549K", "1.2M"): keep the suffix and decimals, or 549K reads as 549.
  const m = text.match(/EXP\s*\/?\s*Hr\s*[:|]?\s*(\d[\d,.]*)\s*([KMB])?(?![a-z])/i);
  const rate = !m ? NaN : m[2] ? parseAmount(m[1].replace(/,(?=\d{1,2}$)/, ".") + m[2]) : m[1].length >= 3 ? Number(digits(m[1])) : NaN;
  const out: { rate?: number; bedXp?: string } = Number.isFinite(rate) && rate > 0 ? { rate } : {};
  const y = text.match(/Yield\s*Progress\W*?(\d[\d.,]*\s*[KMB]?)\s*\/\s*\d[\d.,]*\s*[KMB]?/i);
  if (y) out.bedXp = y[1].replace(/\s/g, "").replace(/,(?=\d{1,2}[KMB]?$)/i, ".");
  return out;
}

/** Character screen: EXP into the level and EXP the level needs, e.g. "438K/1.53M". */
export function parseCharacterXp(text: string): { xp?: string; need?: string } {
  for (const m of text.matchAll(/(\d[\d.,]*\s*[KMB]?)\s*\/\s*(\d[\d.,]*\s*[KMB])\b/gi)) {
    const need = m[2].replace(/\s/g, "");
    if (Number.isFinite(parseAmount(need))) return { xp: m[1].replace(/\s/g, ""), need };
  }
  // German "5,16 Mio./11,5" can lose the second unit at the crop's edge: it is the first one's.
  const m = text.match(/(\d[\d.]*)\s*([KMB])\S{0,3}\s*\/\s*(\d+(?:[.,]\d{1,2})?)(?![\d.,])/i);
  if (m && Number(m[3].replace(",", ".")) > Number(m[1])) return { xp: m[1] + m[2].toUpperCase(), need: m[3].replace(",", ".") + m[2].toUpperCase() };
  return {};
}

/**
 * The level whose EXP requirement shows as `need` (e.g. "1.53M", rounded to 3 figures).
 * Only one level of a season's table rounds to a given figure, which is more reliable than
 * reading the big stylized level number.
 */
export function levelFromNeed(season: number, need: string, hint?: number): number | undefined {
  const matches = levelsFromNeed(season, need);
  if (!matches.length) return undefined;
  if (matches.length === 1 || hint === undefined) return matches[0];
  return matches.reduce((a, b) => (Math.abs(b - hint) < Math.abs(a - hint) ? b : a));
}

/** Every level of the season whose EXP to the next level shows as `need` (several can share a figure). */
export function levelsFromNeed(season: number, need: string): number[] {
  const table = getSeason(season);
  const target = parseAmount(need);
  if (!table || !Number.isFinite(target)) return [];
  // The game cuts to three figures (1,486,091 shows as 1.48M); allow rounding too, just in case.
  const shown = (x: number, round: boolean) => {
    for (const u of [1e9, 1e6, 1e3]) {
      if (x >= u) {
        const v = x / u;
        const places = Math.max(0, 3 - String(Math.floor(v)).length);
        const f = 10 ** places;
        return ((round ? Math.round(v * f) : Math.floor(v * f)) / f) * u;
      }
    }
    return x;
  };
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6 * Math.max(1, b);
  let matches: number[] = [];
  for (const round of [false, true]) {
    table.expToNext.forEach((e, i) => {
      if (near(shown(e, round), target)) matches.push(table.minLevel + i);
    });
    if (matches.length) break;
    matches = [];
  }
  return matches;
}

/**
 * The level the Character screen shows in big digits, "Level 109/110" (the second number is the
 * level cap). Past the season's cap the level keeps going above it ("Level 243/160"); that only
 * counts when the screen's EXP figure (`need`) fits that level in some season, since "189/110" is
 * more often a misread "109/110". Undefined when it doesn't read.
 */
export function parseLevelShown(text: string, need?: string): number | undefined {
  const labelled = text.match(/level\s*[:.]?\s*(\d{1,3})\s*\/\s*(\d{1,3})\b/i);
  const bare = [...text.matchAll(/(?:^|\s)(\d{1,3})\s*\/\s*(\d{1,3})(?=\s|$)/g)];
  for (const m of [labelled, ...bare]) {
    if (!m) continue;
    const a = Number(m[1]), b = Number(m[2]);
    // Unlabelled, only a season cap (110, 130…) counts: stray "1/7" from icons isn't a level.
    if (m !== labelled && b % 10 !== 0) continue;
    if (a >= 1 && b >= a && b - a <= 30) return a;
    if (need && a > b && b % 10 === 0 && seasons.some((t) => levelsFromNeed(t.season, need).includes(a))) return a;
  }
  return undefined;
}

/**
 * When the EXP figure fits more than one level (11.5M is both 145 and 146), the one of them that shows
 * up as a number of its own somewhere on the screen ("146 30" where "146/130" lost its slash).
 */
export function levelAmong(text: string, candidates: number[]): number | undefined {
  if (candidates.length < 2) return undefined;
  // "146/130" can lose its slash ("146130"): the season cap after it is a round 3-digit figure.
  const found = candidates.filter((c) => new RegExp(`(?<![\\d.,])${c}(?:/?\\d\\d0)?(?![\\d.,]|[KMB])`).test(text));
  if (found.length === 1) return found[0];
  // Not on its own: a 4-digit figure with one digit too many ("146" read "1406") still has its digits in order.
  const fours = text.match(/(?<![\d.,])\d{4}(?![\d.,]|[KMB])/g) ?? [];
  const inOrder = (c: number) => fours.some((f) => new RegExp(String(c).split("").join("\\d?")).test(f));
  const loose = candidates.filter(inOrder);
  return loose.length === 1 ? loose[0] : undefined;
}

/**
 * The level on the Character screen's avatar badge ("Lv. 243"), small but plain text that reads more
 * reliably than the big outlined number. With an EXP figure, only a level that figure fits in some season.
 */
export function parseAvatarLevel(text: string, need?: string): number | undefined {
  const m = text.match(/\bLv\.\s*(\d{1,3})\b/);
  const level = m ? Number(m[1]) : NaN;
  if (!(level >= 1)) return undefined;
  return !need || seasons.some((t) => levelsFromNeed(t.season, need).includes(level)) ? level : undefined;
}

/**
 * The player's level from both clues: the EXP the level needs (exact, but it depends on the season and
 * a misread digit changes it) and the big level number (read on its own). When they agree, or the EXP
 * figure fits several levels, the shown number decides; when they disagree, the shown number wins:
 * it has already passed a check against the level cap beside it, while the EXP figure only points
 * to another level when the season picked is wrong or a digit misread.
 */
export function pickLevel(season: number, need: string | undefined, shown: number | undefined): number | undefined {
  const fromNeed = need ? levelsFromNeed(season, need) : [];
  const table = getSeason(season);
  const shownOk = shown !== undefined && (!table || (shown >= table.minLevel && shown <= table.minLevel + table.expToNext.length));
  if (shownOk) return shown;
  return fromNeed[0];
}

/** Season number from the progression screen title, "S1. Witching Hours" (often read as "$1."). */
export function parseSeason(text: string): number | undefined {
  const m = text.match(/(?:^|\s)[S$5]\s?([1-9])\s*[.,]\s*[A-Z]/);
  const s = m ? Number(m[1]) : NaN;
  return getRule(s) ? s : undefined;
}

export interface SeasonLevels {
  character?: number;
  gear?: number;
  skill?: number;
  fantomon?: number;
  relic?: number;
}

/**
 * The Progress Rating: the five systems' points added up. Under the bar as "9972/10400" while the
 * season runs, or the big figure at the top right ("25000").
 */
export function progressTotal(words: Word[], width: number, height: number): number | undefined {
  const bar = words.map((w) => w.text.trim().match(/^(\d{3,6})\/(\d{4,6})$/)).find((m) => m && Number(m[1]) <= Number(m[2]));
  if (bar) return Number(bar[1]);
  const top = words.find((w) => /^\d{4,6}$/.test(w.text.trim()) && w.bbox.y1 < height * 0.12 && w.bbox.x0 > width * 0.6);
  return top ? Number(top.text.trim()) : undefined;
}

/**
 * The one system whose points didn't read, from the Progress Rating minus the others. When all five
 * read but don't add up, the Character's is the one redone: the others are checked against their
 * points per level, and any figure fits the Character's.
 */
export function fillFromTotal(levels: SeasonLevels, season: number, total: number | undefined): SeasonLevels {
  const w = getRule(season)?.weights;
  const keys = ["character", "gear", "skill", "fantomon", "relic"] as const;
  if (w && total && keys.every((k) => levels[k] !== undefined) && keys.reduce((a, k) => a + Math.round(levels[k]! * w[k]), 0) !== total)
    return fillFromTotal({ ...levels, character: undefined }, season, total);
  const missing = keys.filter((k) => levels[k] === undefined);
  if (!w || !total || missing.length !== 1) return levels;
  const k = missing[0];
  const left = total - keys.reduce((a, x) => a + (levels[x] === undefined ? 0 : Math.round(levels[x]! * w[x])), 0);
  const v = Math.round((left / w[k]) * 100) / 100;
  // Character levels carry the points' last two digits (32.06); the others are whole.
  return left > 0 && v < 1000 && (k === "character" || Number.isInteger(v)) ? { ...levels, [k]: v } : levels;
}

/**
 * Progression screen: season levels per system, from each system's points (which read far more
 * reliably than the green level numbers). Layout: Character on top; Gear and Skill below it, left
 * and right; Fantomon and Relic at the bottom, left and right. Each total must divide by the
 * system's points per level, which also confirms the read.
 */
export function parseProgression(words: Word[], season: number, loose = false, width?: number): SeasonLevels {
  const rule = getRule(season);
  if (!rule) return {};
  // `alts`: when the points word misread into the number, the readings it could be (each checked
  // against the system's points per level); such a guess is never the Character's.
  const pts: { value: number; x: number; y: number; alts?: number[] }[] = [];
  words.forEach((w, i) => {
    // `loose`: the points word itself misread ("3330 pumas", "608Pkt,", "1843 ou."): a number whose
    // next letters start like pts, puntos, pontos, points, Pkt. or оч. ("ou").
    if (loose) {
      const m = w.text.replace(/(?<=\d)[OoQ](?=\d)/g, "0").match(/^(\d{3,6})(?![.,]\d)(\D.*)?$/);
      const after = m && (m[2] && /[a-z]/i.test(m[2]) ? m[2] : words[i + 1]?.text);
      if (m && m[1].length <= 5 && after && /^\W{0,2}(p|[оеo0][члu]|分|[fr]kt)/i.test(after)) pts.push({ value: Number(m[1]), x: midX(w), y: midY(w) });
      // Chinese 分 read as "%" ("3330%", "33284%" for 3328分). Read as digits ("175049") it isn't
      // used: a wrong cut can still divide evenly ("311656" → 3116 → Gear 82).
      else if (m && /^[%)]/.test(m[2] ?? ""))
        pts.push({ value: NaN, x: midX(w), y: midY(w), alts: [5, 4, 3].map((n) => Number(m[1].slice(0, n))).filter((v, k, a) => v >= 100 && a.indexOf(v) === k) });
      return;
    }
    if (!/^pts/i.test(w.text) && !/\dpts\W*$/i.test(w.text)) return;
    const own = w.text.match(/^(\d+)pts\W*$/i);
    const prev = words[i - 1];
    const raw = own ? own[1] : prev && /^\d{2,6}$/.test(digits(prev.text)) ? digits(prev.text) : "";
    if (raw) pts.push({ value: Number(raw), x: midX(w), y: midY(w) });
  });
  // One figure is enough when the width places it (it must then fit just one system).
  if (pts.length < (width ? 1 : 2)) return {};
  // Group into rows by height: top row is Character, then Gear/Skill, then Fantomon/Relic.
  const sorted = [...pts].sort((a, b) => a.y - b.y);
  const rows: (typeof pts)[] = [];
  for (const p of sorted) {
    const row = rows.find((r) => Math.abs(r[0].y - p.y) < 40);
    if (row) row.push(p);
    else rows.push([p]);
  }
  rows.forEach((r) => r.sort((a, b) => a.x - b.x));
  const out: SeasonLevels = {};
  const fit = (p: (typeof pts)[number], weight: number) => {
    // shortcut: no system reaches level 1000, a loose bound; use the seasons' real caps if misreads get past it.
    const ok = (v: number) => v % weight === 0 && v / weight < 1000;
    const v = p.alts ? p.alts.find(ok) : p.value;
    return v !== undefined && ok(v) ? v / weight : undefined;
  };
  const w = rule.weights;
  // Character is the top row on its own; with its points unread, a lone lower row isn't it.
  // With the screen's width, it must also sit in the middle (a lone Skill row is on the right).
  const charRow = rows[0]?.length === 1 && !rows[0][0].alts && (!width || Math.abs(rows[0][0].x - width / 2) < width * 0.15) ? rows[0] : undefined;
  const pairs = rows.filter((r) => r.length === 2);
  if (charRow) out.character = charRow[0].value / w.character;
  // With the screen's width, a pair tells itself apart: Gear and Skill sit about half the width
  // apart, Fantomon and Relic about a third. Without it, the upper pair is Gear and Skill.
  const wide = (r: typeof pts, k: number) => (width ? r[1].x - r[0].x > width * 0.42 : k === 0);
  pairs.forEach((r, k) => {
    if (wide(r, k)) {
      out.gear ??= fit(r[0], w.gear);
      out.skill ??= fit(r[1], w.skill);
    } else {
      out.fantomon ??= fit(r[0], w.fantomon);
      out.relic ??= fit(r[1], w.relic);
    }
  });
  // A lone figure below the top (its row partner unread): left is Gear or Fantomon, right Skill or
  // Relic; it counts only when the points fit just one of the two.
  if (width)
    for (const r of rows.filter((r) => r.length === 1 && r !== charRow)) {
      const [a, b] = r[0].x < width / 2 ? (["gear", "fantomon"] as const) : (["skill", "relic"] as const);
      const fa = fit(r[0], w[a]), fb = fit(r[0], w[b]);
      if (fa !== undefined && fb === undefined) out[a] ??= fa;
      if (fb !== undefined && fa === undefined) out[b] ??= fb;
    }
  return out;
}

/** Cart rows, top to bottom, as the Cart screen lists them. */
export const CART_ROWS = ["rola", "wood", "stone", "ore", "essence", "gear", "sand", "treats"] as const;

/**
 * Where each Cart row sits: the first row's centre is 0.93 row-pitches below the "Cart" title, and
 * rows are evenly spaced. The pitch comes from the rows already read, so a missed row can still be
 * found and read on its own.
 */
/** Cart rows are ~100–130 px apart at the reader's 1200 px width; two readings closer than this are one line. */
const MIN_ROW_GAP = 45;

export function cartRowCentres(words: Word[]): { centres: number[]; pitch: number; valueX: number } | null {
  const title = words.find((w) => /cart$/i.test(w.text));
  // Values from both passes, with readings of the same line (a few dozen pixels apart at most) merged.
  const raw = words.filter((w) => /^\+\d/.test(w.text)).map(midY).sort((a, b) => a - b);
  const values: number[] = [];
  for (const y of raw) if (!values.length || y - values[values.length - 1] >= MIN_ROW_GAP) values.push(y);
  if (!title || values.length < 2) return null;
  const top = midY(title);
  // Fit evenly spaced rows to every value found: the first row sits about 0.93 rows below the title,
  // and each value belongs to the nearest of the eight rows. A misplaced reading costs a little; a
  // value that would fall outside the eight rows costs a lot.
  let best = { cost: Infinity, first: 0, pitch: 0 };
  for (let pitch = 60; pitch <= 170; pitch += 0.5) {
    for (let lead = 0.75; lead <= 1.1; lead += 0.01) {
      const first = top + pitch * lead;
      let cost = Math.abs(lead - 0.93) * pitch * 0.5;
      for (const y of values) {
        const k = Math.round((y - first) / pitch);
        cost += k < 0 || k > CART_ROWS.length - 1 ? pitch : Math.abs(y - (first + k * pitch));
      }
      if (cost < best.cost) best = { cost, first, pitch };
    }
  }
  const { pitch } = best;
  const xs = words.filter((w) => /^\+\d/.test(w.text)).map((w) => w.bbox.x0);
  // Predicted centres drift a little down the list, so snap each to a value already read near it.
  const centres = CART_ROWS.map((_, k) => {
    const guess = best.first + pitch * k;
    const near = values.find((y) => Math.abs(y - guess) < pitch * 0.4);
    return near ?? guess;
  });
  return { centres, pitch, valueX: Math.min(...xs) };
}

/**
 * The Cart's rows from the picture when no "+N/h" reads at all: down the middle of the panel, each
 * row is a coloured bar between thin white gaps. Takes the first eight bars of a similar height below
 * the title. `p` is the reader's 1200 px wide copy; `titleY` is the "Cart" title's centre in it.
 */
export function cartBarsFromPixels(p: { width: number; height: number; data: Uint8ClampedArray }, titleY: number): { centres: number[]; pitch: number; valueX: number } | null {
  const x = Math.round(p.width * 0.55);
  const runs: { y0: number; y1: number }[] = [];
  let start = -1;
  for (let y = Math.round(titleY + p.width * 0.03); y < p.height; y++) {
    const i = (y * p.width + x) * 4;
    const r = p.data[i], g = p.data[i + 1], b = p.data[i + 2];
    const panel = Math.min(r, g, b) >= 215 && Math.max(r, g, b) - Math.min(r, g, b) < 24;
    if (!panel && start < 0) start = y;
    if (panel && start >= 0) {
      if (y - start >= p.width * 0.03) runs.push({ y0: start, y1: y });
      start = -1;
    }
  }
  if (runs.length < CART_ROWS.length) return null;
  const bars = runs.slice(0, CART_ROWS.length);
  const heights = bars.map((b) => b.y1 - b.y0).sort((a, b) => a - b);
  const median = heights[heights.length >> 1];
  if (heights[0] < median * 0.7 || heights[heights.length - 1] > median * 1.3) return null;
  const centres = bars.map((b) => (b.y0 + b.y1) / 2);
  const pitch = (centres[centres.length - 1] - centres[0]) / (centres.length - 1);
  return { centres, pitch, valueX: Math.round(p.width * 0.26) };
}

/**
 * Character screen: each gear piece's "+140" badge, read from the gear area. Only trusted when all
 * five pieces are found, so a partial read never fills in a wrong set.
 */
export function parseGearBadges(words: Word[], loose = false): number[] | undefined {
  // Loose (white digits): the "+" sometimes reads as a 4 ("4120") or not at all ("120"), and the
  // badge's corner mark as a fourth digit ("+1201"): gear levels have at most three.
  const value = (t: string): number | undefined => {
    if (/^\+[1-9]\d{0,2}$/.test(t)) return Number(t.slice(1));
    if (loose && /^\+[1-9]\d{3}$/.test(t)) return Number(t.slice(1, 4));
    if (loose && /^4[1-9]\d{2}$/.test(t)) return Number(t.slice(1));
    if (loose && /^[1-9]\d{2}$/.test(t)) return Number(t);
    return undefined;
  };
  const levels = words
    .filter((w) => value(w.text) !== undefined)
    .sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0)
    .map((w) => value(w.text)!);
  return levels.length === 5 ? levels : undefined;
}

/**
 * The Cart's rows straight from the panel's text: every "+N/h" in order from top to bottom. Two reads
 * of the same row (plain and masked image) are merged by height. Only used when exactly one value per
 * row was found, so a missed or extra line never shifts the rows.
 */
export function cartValuesInOrder(words: Word[]): Partial<Record<(typeof CART_ROWS)[number], number>> | undefined {
  const hits = words
    .filter((w) => CART_RATE.test(w.text))
    .map((w) => ({ y: midY(w), h: w.bbox.y1 - w.bbox.y0, v: parseCartValue(w.text) ?? NaN }))
    .sort((a, b) => a.y - b.y);
  const rows: { y: number; v: number }[] = [];
  for (const hit of hits) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(hit.y - last.y) < Math.max(hit.h, 8)) continue;
    rows.push(hit);
  }
  if (rows.length !== CART_ROWS.length) return undefined;
  return Object.fromEntries(CART_ROWS.map((k, i) => [k, rows[i].v]));
}

/** A whole Cart rate as one word: "+9315/h", "+1,029/h", "+1.029/h" (a comma read as a dot), "+1.2K/h". */
export const CART_RATE = /^\+\d[\d,.]*[kmb]?\/h$/i;

/**
 * A Cart row's value, from its own recognized text like "+9315/h". A dot or comma before exactly three
 * digits is a thousands separator ("+1.036/h" is 1036, not 1: the reader often sees the game's comma
 * as a dot); with K/M/B it's a decimal point ("+1.2K/h" is 1200).
 */
export function parseCartValue(text: string): number | undefined {
  const m = text.replace(/\s/g, "").match(/\+?(\d[\d,.]*)([kmb]?)/i);
  if (!m) return undefined;
  // With K/M/B a comma before one or two digits is a decimal comma ("+1,69K/h"); otherwise commas group thousands.
  const digits = m[2] ? m[1].replace(/,(?=\d{1,2}$)/, ".").replace(/,/g, "") : m[1].replace(/[.,](?=\d{3}(?!\d))/g, "");
  const v = parseAmount(digits.replace(/\.$/, "") + m[2]);
  return Number.isFinite(v) ? v : undefined;
}
