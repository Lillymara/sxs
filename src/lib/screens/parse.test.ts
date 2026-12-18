import { describe, expect, it } from "vitest";
import { firstAmount } from "./backpack";
import { boldCommas, parseCost, parseCostRow, symbolText, upgradeLevels } from "./upgrade";
import { cartValuesInOrder, cartRowCentres, parseGearBadges, classify, toEnglish, parseAvatarLevel, levelAmong, levelFromNeed, fillFromTotal, progressTotal, parseLevelShown, pickLevel, parseBed, parseCartValue, parseCharacterXp, parseProgression, parseSeason, type Word } from "./parse";

const word = (text: string, x: number, y: number): Word => ({ text, bbox: { x0: x, y0: y, x1: x + 60, y1: y + 30 } });

// Recognized text from real screenshots, trimmed to what matters.
describe("screenshot parsing", () => {
  it("tells the screens apart", () => {
    expect(classify("Bed @ Quick Claim | Base EXP Yield 66120 | EXP/Hr 76567")).toBe("bed");
    expect(classify("(Q] Cart © Quick Claim | +554/h | +546/h")).toBe("cart");
    expect(classify("Wood | Lv. 99 Lv. 100 | Base Wood Yield 540 545 | Wood/Hr 799 806")).toBe("upgrade");
    expect(classify("Chrono Sand | Lv. 84 Lv. 85 | Base Chrono Sand Yield 40 41 | Chrono Sand/Hr 59 60")).toBe("upgrade");
    expect(classify("S1. Witching Hours | Season Gear Level Season Skill Level | 7600 pts")).toBe("progression");
    expect(classify("438K/1.53M | ATK DEF HP SPD | 278K 296K")).toBe("character");
    expect(classify("S1. Witching Hours | Gear Rating SS | Total Bonus Stats | ATK 0% DEF 0% SPD 0%")).toBe("unknown");
    expect(classify("Item 378K 27.4K")).toBe("unknown");
  });

  it("reads the Bed's EXP per hour", () => {
    expect(parseBed("Production Bonus 15.8% | EXP/Hr 76567 | EXP Reserve 2.75M")).toEqual({ rate: 76567 });
    expect(parseBed("EXP/Hr 365460 | EXP Reserve 13.1M | Yield Progress\n5.73M/13.1M ©")).toEqual({ rate: 365460, bedXp: "5.73M" });
    expect(parseBed("EXP/Hr 337707 | Yield Progress | 98.4K/12.1M")).toEqual({ rate: 337707, bedXp: "98.4K" });
    // shortened rates keep their suffix (549K used to read as 549)
    expect(parseBed("EXP/Hr 549K | EXP Reserve 13.1M")).toEqual({ rate: 549000 });
    expect(parseBed("EXP/Hr 549.2K | Yield Progress | 98.4K/12.1M")).toEqual({ rate: 549200, bedXp: "98.4K" });
    expect(parseBed("EXP/Hr: 1.25M")).toEqual({ rate: 1250000 });
    expect(parseBed("EXP/Hr 549,2K")).toEqual({ rate: 549200 });
    expect(parseBed("EXP/Hr 365,460 Max")).toEqual({ rate: 365460 });
  });

  it("reads character EXP and works out the level from what it needs", () => {
    expect(parseCharacterXp("16/100 438K/1.53M go); Sxpert")).toEqual({ xp: "438K", need: "1.53M" });
    expect(levelFromNeed(1, "1.53M")).toBe(116);
    expect(levelFromNeed(1, "1.48M")).toBe(115);
  });

  it("reads the season, even when S is read as $", () => {
    expect(parseSeason("$1. Witching Hours paving 13176")).toBe(1);
    expect(parseSeason("S2. Crossed Paths")).toBe(2);
  });

  it("reads season levels from each system's points", () => {
    const words = [
      word("1632", 560, 869), word("pts", 640, 869),
      word("7600", 250, 1094), word("pts", 330, 1094), word("1664", 820, 1097), word("pts", 900, 1097),
      word("1120", 300, 1455), word("pts", 380, 1455), word("2280pts", 720, 1443),
    ];
    expect(parseProgression(words, 1)).toEqual({ character: 16.32, gear: 200, skill: 128, fantomon: 80, relic: 40 });
  });

  it("reads all five gear badges, or none", () => {
    // From the second device: right column, left column, interleaved by height.
    const words = [word("+135", 1433, 244), word("4", 1213, 257), word("+140", 443, 350), word("+135", 1504, 497), word("+137", 443, 707), word("+135", 1456, 764)];
    expect(parseGearBadges(words)).toEqual([135, 140, 135, 137, 135]);
    expect(parseGearBadges(words.slice(0, 4))).toBeUndefined();
  });

  it("finds every Cart row from the title and the rows already read", () => {
    const words = [word("Cart", 161, 860), word("+554/h", 313, 1107), word("+546/h", 313, 1233), word("+874/h", 313, 1736)];
    const rows = cartRowCentres(words)!;
    expect(rows.pitch).toBeCloseTo(125.7, 0);
    // Row 2 (Stone) is where +546/h was read.
    expect(Math.abs(rows.centres[2] - 1248)).toBeLessThan(15);
    expect(parseCartValue("+9315/h")).toBe(9315);
    expect(parseCartValue("+1,029/h")).toBe(1029);
    // The Cart shows 1,000 and up as K: "+1K/h" is a thousand an hour, not one.
    expect(parseCartValue("+1K/h")).toBe(1000);
    expect(parseCartValue("+2.17K/h")).toBe(2170);
    expect(parseCartValue("+19.1K/h")).toBe(19100);
    expect(parseCartValue("+1.2M/h")).toBe(1_200_000);
    // A comma the reader saw as a dot is still a thousands separator.
    expect(parseCartValue("+1.029/h")).toBe(1029);
    expect(parseCartValue("+992/h")).toBe(992);
  });

  it("takes Rolla from the start of the Backpack top bar", () => {
    expect(firstAmount("529K+136.3K+11124")).toBe("529K");
    expect(firstAmount("378K+ 43.82K+")).toBe("378K");
  });

  it("takes the Cart's eight lines in order when all are read", () => {
    const w = (text: string, y: number): Word => ({ text, bbox: { x0: 100, x1: 200, y0: y - 10, y1: y + 10 } });
    const values = ["+10125/h", "+550/h", "+550/h", "+1036/h", "+784/h", "+2/h", "+739/h", "+39/h"];
    const words = [w("Cart", 50), ...values.map((t, i) => w(t, 100 + i * 60)), ...values.map((t, i) => w(t, 101 + i * 60))];
    expect(cartValuesInOrder(words)).toEqual({ rola: 10125, wood: 550, stone: 550, ore: 1036, essence: 784, gear: 2, sand: 739, treats: 39 });
    // A line missed: no guessing.
    expect(cartValuesInOrder(words.filter((x) => x.text !== "+784/h"))).toBeUndefined();
  });

  it("keeps the Cart row spacing when both passes read the same line slightly apart (seen in Zen)", () => {
    const w = (text: string, y: number): Word => ({ text, bbox: { x0: 310, x1: 420, y0: y - 15, y1: y + 15 } });
    const words = [
      w("Cart", 883),
      w("+739/h", 1736),
      w("+39/h", 1865),
      w("+10125/h", 1004),
      w("+550/h", 1110),
      w("+739/h", 1739),
      w("+39/h", 1887),
    ];
    const rows = cartRowCentres(words)!;
    expect(rows.pitch).toBeGreaterThan(100);
    expect(rows.pitch).toBeLessThan(140);
    // Rolla is the first row, Treats the last.
    expect(Math.abs(rows.centres[0] - 1004)).toBeLessThan(30);
    expect(Math.abs(rows.centres[7] - 1876)).toBeLessThan(40);
  });
});

describe("the level on the Character screen", () => {
  it("reads the big level number and its cap", () => {
    expect(parseLevelShown("Level 109/110 3.23M/3.54M")).toBe(109);
    expect(parseLevelShown("Champion\nLevel 109 / 110")).toBe(109);
    expect(parseLevelShown("109/110")).toBe(109);
    // EXP figures and impossible pairs aren't levels.
    expect(parseLevelShown("3.23M/3.54M")).toBeUndefined();
    expect(parseLevelShown("Level 189/110")).toBeUndefined();
  });
  it("prefers the shown level, and the EXP figure when the number didn't read", () => {
    expect(pickLevel(1, "1.53M", 116)).toBe(116);
    expect(pickLevel(1, "1.53M", undefined)).toBe(116);
    // The wrong season makes the EXP figure point elsewhere; the shown level still holds.
    expect(pickLevel(2, "1.53M", 116)).toBe(116);
  });
});

describe("white gear badges", () => {
  const w = (text: string, y: number, x = 0): Word => ({ text, bbox: { x0: x, y0: y, x1: x + 40, y1: y + 20 } }) as Word;
  it("accepts a + read as 4, or lost, only when reading loosely", () => {
    const words = [w("+120", 10, 300), w("4", 12), w("+130", 30), w("4120", 60, 300), w("+122", 90), w("120", 100, 300)];
    expect(parseGearBadges(words)).toBeUndefined();
    expect(parseGearBadges(words, true)).toEqual([120, 130, 120, 122, 120]);
  });
  it("drops a fourth digit read from the badge's corner mark", () => {
    const words = [w("+120", 10, 300), w("+130", 30), w("+120", 60, 300), w("+126", 90), w("+1201", 100, 300)];
    expect(parseGearBadges(words)).toBeUndefined();
    expect(parseGearBadges(words, true)).toEqual([120, 130, 120, 126, 120]);
  });
});

describe("Cart rates shown with K", () => {
  const w = (text: string, y: number): Word => ({ text, bbox: { x0: 240, y0: y - 15, x1: 400, y1: y + 15 } });
  it("reads all eight lines of a Cart with K amounts", () => {
    const texts = ["+19.1K/h", "+1K/h", "+992/h", "+2.17K/h", "+2.64K/h", "+2/h", "+1.53K/h", "+168/h"];
    const words = texts.map((t, i) => w(t, 770 + i * 97));
    expect(cartValuesInOrder(words)).toEqual({ rola: 19100, wood: 1000, stone: 992, ore: 2170, essence: 2640, gear: 2, sand: 1530, treats: 168 });
  });
});

describe("Portuguese screens", () => {
  it("reads the Character screen", () => {
    const t = toEnglish("Nível 243/160 80,5 mi/113 mi\nATQ DEF HP VELOCIDADE\n12,7 mi 10,6 mi");
    expect(classify(t)).toBe("character");
    expect(parseCharacterXp(t)).toEqual({ xp: "80.5M", need: "113M" });
  });
  it("reads the Bed screen", () => {
    const t = toEnglish("Cama\nEXP Básica Obtida 4300361\nEXP/H 4816404\nReserva de EXP 173 mi\nProgresso do Rendimento\n619 mil/173 mi");
    expect(classify(t)).toBe("bed");
    expect(parseBed(t)).toEqual({ rate: 4816404, bedXp: "619K" });
  });
  it("leaves English alone", () => {
    const t = "Level 109/110 438K/1.53M EXP/Hr 1,234,567";
    expect(toEnglish(t)).toBe(t);
  });
});

describe("level past the season cap", () => {
  it("reads a level above the cap", () => {
    expect(parseLevelShown("Level 243/160", "113M")).toBe(243);
    expect(parseLevelShown("243/160", "113M")).toBe(243);
    expect(pickLevel(3, "113M", 243)).toBe(243);
  });
  it("still rejects pairs that aren't a level and cap", () => {
    expect(parseLevelShown("243/157", "113M")).toBeUndefined();
    expect(parseLevelShown("Level 243/160")).toBeUndefined();
    // A misread "109/110" whose EXP figure only fits level 109.
    expect(parseLevelShown("Level 189/110", "3.54M")).toBeUndefined();
    expect(parseLevelShown("Level 80/113")).toBeUndefined();
  });
});

describe("avatar level badge", () => {
  it("reads Lv. and the Portuguese Nv.", () => {
    expect(parseAvatarLevel(toEnglish("(9) == 2,76 mi\nNv. 243 i\nDevastador"), "113M")).toBe(243);
    expect(parseAvatarLevel("Lv. 109", "3.54M")).toBe(109);
    expect(parseAvatarLevel("Lv. 189", "3.54M")).toBeUndefined();
  });
});

describe("toEnglish: Chinese", () => {
  it("turns 万 amounts into the English game's 3 figures", () => {
    expect(toEnglish("499万/1159万")).toBe("4.99M/11.5M");
    expect(toEnglish("5.88万 129万 2.17万 46.9万 1502")).toBe("58.8K 1.29M 21.7K 469K 1502");
  });
  it("reads the screens' words", () => {
    expect(classify(toEnglish("攻 击 防御 速度 生命\n88.4万 98.6万"))).toBe("character");
    expect(classify(toEnglish("经验每小时产量 58.3万"))).toBe("bed");
    expect(toEnglish("角色赛季等级 3206分")).toContain("Season Character Level");
    expect(classify(toEnglish("家具升级 罗拉每小时产量 1.3万"))).toBe("upgrade");
  });
});

describe("parseCharacterXp: German", () => {
  it("takes the first unit when the second is cut off", () => {
    expect(parseCharacterXp("5.16M0./11,5\n")).toEqual({ xp: "5.16M", need: "11.5M" });
    expect(parseCharacterXp("5.16M/11.5M")).toEqual({ xp: "5.16M", need: "11.5M" });
    expect(parseCharacterXp("5.16M0./1 15")).toEqual({});
  });
});

describe("levelAmong", () => {
  it("picks the candidate shown on its own", () => {
    expect(levelAmong("now 146 30  4.99M/11.5M", [145, 146])).toBe(146);
    expect(levelAmong("1406 /- 30 516M/11.5M", [145, 146])).toBe(146);
    expect(levelAmong("1456 1466", [145, 146])).toBeUndefined();
    expect(levelAmong("146 145", [145, 146])).toBeUndefined();
    expect(levelAmong("146", [146])).toBeUndefined();
  });
});

describe("parseProgression: loose points words", () => {
  const at = (text: string, x: number, y: number): Word => ({ text, bbox: { x0: x - 20, y0: y - 10, x1: x + 20, y1: y + 10 } });
  it("takes numbers whose points word misread", () => {
    const words = [at("1643", 300, 100), at("pts", 360, 100), at("3330", 150, 300), at("pumas:", 210, 300), at("1750", 450, 300), at("puntss", 510, 300), at("6O8PkE,", 200, 500), at("2640", 400, 500), at("pts", 460, 500), at("414", 300, 700), at("Los", 360, 700)];
    expect(parseProgression(words, 2, true)).toEqual({ character: 16.43, gear: 185, skill: 250, fantomon: 76, relic: 80 });
  });
});

describe("parseProgression: pairs by width", () => {
  const at = (text: string, x: number, y: number): Word => ({ text, bbox: { x0: x - 20, y0: y - 10, x1: x + 20, y1: y + 10 } });
  it("knows the Fantomon and Relic pair when the rows above are missing", () => {
    expect(parseProgression([at("2240pts", 330, 1450), at("4560pts", 740, 1450)], 1, false, 1189)).toEqual({ fantomon: 160, relic: 80 });
  });
});

describe("parseCost: German T. read as 7", () => {
  it("turns the 7. at an amount's end back into K", () => {
    expect(parseCost("1.57./4.26K")).toMatchObject({ haveText: "1.5K", needText: "4.26K" });
    expect(parseCost("1.23K/3.23K")).toMatchObject({ haveText: "1.23K", needText: "3.23K" });
    expect(parseCost("1502/4680")).toMatchObject({ have: 1502, need: 4680 });
  });
});

describe("parseCostRow", () => {
  it("splits a row of touching plates at the slashes", () => {
    expect(parseCostRow("1.5K/4.26K 58.8K/7.91K1.29M/24.6K").map((c) => `${c.haveText}/${c.needText}`)).toEqual(["1.5K/4.26K", "58.8K/7.91K", "1.29M/24.6K"]);
    expect(parseCost("58.8K/4,96")).toBeUndefined();
  });
});

describe("parseProgression: Chinese 分 misread", () => {
  const at = (text: string, x: number, y: number): Word => ({ text, bbox: { x0: x - 20, y0: y - 10, x1: x + 20, y1: y + 10 } });
  it("checks each reading against the points per level", () => {
    const words = [at("1644", 550, 845), at("分", 640, 845), at("3330%", 240, 1086), at("175049", 850, 1083), at("©08%3", 340, 1429), at("2640%5)", 750, 1440)];
    expect(parseProgression(words, 2, true, 1189)).toEqual({ character: 16.44, gear: 185, relic: 80 });
    expect(parseProgression([at("311656", 230, 1089), at("33284%", 850, 1091), at("2240", 340, 1441), at("分", 430, 1441)], 1, true, 1189)).toEqual({ skill: 256, fantomon: 160 });
  });
});

describe("German misreads", () => {
  it("reads T. whose dot became 7 or 1, or was cut off, and a 7 before it", () => {
    expect(toEnglish("58,8T7./7,91T")).toBe("58.8K/7.91K");
    expect(toEnglish("33,47T./21 Mio.")).toBe("33.4K/21M");
    expect(toEnglish("ATK VvTD LP SPD")).toBe("ATK DEF LP SPD");
  });
  it("rejects cut or impossible cost amounts, and mends a misread slash", () => {
    expect(parseCost(".29M/21.7K")).toBeUndefined();
    expect(parseCost("1.5T7K/712K")).toBeUndefined();
    expect(parseCost("1.5K/7109K")).toBeUndefined();
    expect(parseCost("T1.29M/21.7K")).toMatchObject({ have: 1290000, need: 21700 });
    expect(parseCost("1.5K7/4.68K")).toMatchObject({ have: 1500, need: 4680 });
    expect(parseCost("1.5K74.26K")).toMatchObject({ have: 1500, need: 4260 });
  });
  it("finds the level when the slash before the season cap is lost", () => {
    expect(levelAmong("Level 146130 516M/115", [145, 146])).toBe(146);
  });
  it("puts back skipped commas, drops a 7 on a slash, reads a T-shaped 7 as T", () => {
    const s = (text: string, x0: number, x1: number) => ({ text, bbox: { x0, y0: 0, x1, y1: 10 } });
    expect(symbolText([s("3", 0, 10), s("9", 20, 30)], [15])).toBe("3,9");
    expect(symbolText([s("/", 0, 10), s("7", 2, 9), s("1", 12, 20)], [])).toBe("/1");
    expect(symbolText([s("2", 0, 10), s("9", 12, 22), s("7", 30, 40)], [], (b) => b.x0 === 30)).toBe("29T");
  });
  it("finds comma marks hanging below the digits", () => {
    // Two 10 px tall digits and a 4 px mark dropping 3 px below their baseline, black on white.
    const w = 30, h = 16, data = new Uint8ClampedArray(w * h * 4).fill(255);
    const ink = (x: number, y: number) => data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
    for (let y = 2; y < 12; y++) { ink(2, y); ink(20, y); }
    for (let y = 11; y < 15; y++) ink(11, y);
    expect(boldCommas({ width: w, height: h, data }).commas).toEqual([11]);
  });
});

describe("Portuguese misreads", () => {
  it("reads Essência misread as Esséncia", () => {
    expect(toEnglish("Esséncia de Batalha/H 1,69 mil")).toContain("Battle Essence/Hr");
  });
});

describe("Progress Rating total", () => {
  const at = (text: string, x: number, y: number): Word => ({ text, bbox: { x0: x, y0: y, x1: x + 40, y1: y + 20 } });
  it("reads the total under the bar or at the top right", () => {
    expect(progressTotal([at("9972/10400", 900, 1840)], 1189, 2576)).toBe(9972);
    expect(progressTotal([at("25000", 1000, 180)], 1189, 2576)).toBe(25000);
    expect(progressTotal([at("1644", 550, 850)], 1189, 2576)).toBeUndefined();
  });
  it("fills in the one system missing, only when its points fit", () => {
    expect(fillFromTotal({ character: 16.44, skill: 250, fantomon: 76, relic: 80 }, 2, 9972)).toMatchObject({ gear: 185 });
    expect(fillFromTotal({ gear: 307, skill: 256, fantomon: 160, relic: 80 }, 1, 25000)).toMatchObject({ character: 32.06 });
    expect(fillFromTotal({ character: 16.44, skill: 250, fantomon: 76, relic: 80 }, 2, 9973).gear).toBeUndefined();
    expect(fillFromTotal({ character: 16.44, skill: 250, relic: 80 }, 2, 9972)).toEqual({ character: 16.44, skill: 250, relic: 80 });
    // All five read but don't add up: the Character's is redone.
    expect(fillFromTotal({ character: 18.43, gear: 185, skill: 250, fantomon: 76, relic: 80 }, 2, 9971)).toMatchObject({ character: 16.43 });
  });
});

describe("parseProgression: more misreads", () => {
  const at = (text: string, x: number, y: number): Word => ({ text, bbox: { x0: x - 20, y0: y - 10, x1: x + 20, y1: y + 10 } });
  it("reads Q for 0, оч. read ель, and a lone right-hand row as Skill, not Character", () => {
    const char = [at("1644", 600, 850), at("pts", 680, 850)];
    expect(parseProgression([...char, at("6Q8puntes", 320, 1440)], 2, true, 1189)).toEqual({ character: 16.44, fantomon: 76 });
    expect(parseProgression([...char, at("608", 340, 1440), at("ель", 420, 1440)], 2, true, 1189)).toEqual({ character: 16.44, fantomon: 76 });
    expect(parseProgression([at("1750", 860, 1086), at("分", 950, 1086), at("2640", 750, 1440), at("pts", 830, 1440)], 2, true, 1189)).toEqual({ skill: 250, relic: 80 });
    expect(parseProgression([...char, at("17500%,", 860, 1098)], 2, true, 1189)).toEqual({ character: 16.44, skill: 250 });
  });
});

describe("Chinese misread amounts", () => {
  it("leaves a 万 amount with too many figures unconverted, so the cost read is tried again", () => {
    expect(toEnglish("129 万 /1.37 万")).toBe("1.29M /13.7K");
    expect(parseCost(toEnglish("129 万 /1.357 万"))).toBeUndefined();
    expect(toEnglish("2.935 万")).toBe("29.3K");
  });
});

describe("upgradeLevels", () => {
  it("reads a level with a stray mark stuck to it", () => {
    const at = (text: string, x: number): Word => ({ text, bbox: { x0: x, y0: 800, x1: x + 150, y1: 860 } });
    expect(upgradeLevels([at("Lv.72 呈", 290), at("Lv.73", 710)])).toEqual({ from: 72, to: 73 });
  });
});
