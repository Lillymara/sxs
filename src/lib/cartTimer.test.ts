import { describe, expect, it } from "vitest";
import { cartWait, shotTime, slack, timeFromName, type CartPlan } from "./cartTimer";
import { clearEdgeInk, nearestItem, parseCost, upgradeItem, upgradeLevels } from "./screens/upgrade";
import { classify, type Word } from "./screens/parse";

const word = (text: string, x0: number, y0: number, h: number): Word => ({ text, bbox: { x0, y0, x1: x0 + 100, y1: y0 + h } });

describe("Furniture Upgrade screen", () => {
  // As read from a real Wood upgrade screenshot.
  const text = "Furniture Upgrade\nWood\nLv.82 #p Lv.83\nBase Wood Yield 455 460\nProduction Bonus 42%\nWood/Hr 646 653\nWood Reserve 23.2K 235K\n";

  it("is told apart from the Bed and the Cart", () => {
    expect(classify(text)).toBe("upgrade");
    expect(classify("Base EXP Yield 455\nEXP/Hr 646")).toBe("bed");
    expect(classify("QA Cart @ Quick Claim\n©\n")).toBe("cart");
  });

  it("finds the item and its level", () => {
    expect(upgradeItem(text)).toBe("wood");
    expect(upgradeItem("Base Essence Yield 1\nEssence/Hr 2")).toBe("essence");
    expect(upgradeItem("Base Chrono Sand Yield 1\nChrono Sand/Hr 2")).toBe("sand");
    expect(upgradeItem("Base Rolla Yield 8.6K\nRolla/Hr 12.9K")).toBe("rola");
    expect(upgradeItem("Base Raw Ore Yield 820\nRaw Ore/Hr 1.41K")).toBe("ore");
    expect(upgradeItem("Base Battle Essence Yield 1.01K\nBattle Essence/Hr 1.67K")).toBe("essence");
    expect(upgradeItem("Base Treats Yield 81\nTreats/Hr 114")).toBe("treats");
    // The tab strip's small "Lv. 77" labels are ignored; the big pair is the level.
    const words = [word("Lv.", 306, 354, 31), word("Lv.84", 539, 344, 42), word("Lv.82", 364, 987, 70), word("Lv.83", 864, 987, 70)];
    expect(upgradeLevels(words)).toEqual({ from: 82, to: 83 });
  });

  it("reads the cost chips as shown", () => {
    expect(parseCost("13.2K/2.78K")).toEqual({ have: 13200, need: 2780, haveText: "13.2K", needText: "2.78K" });
    expect(parseCost("769K/7.57K\n")?.have).toBe(769000);
    expect(parseCost("769K17.57K.")).toBeUndefined();
  });

  it("names materials by icon colour", () => {
    expect(nearestItem([140, 105, 75])).toBe("wood");
    expect(nearestItem([159, 155, 148])).toBe("stone");
    expect(nearestItem([204, 178, 126])).toBe("rola");
  });
});

describe("Cart upgrade wait", () => {
  const plan: CartPlan = {
    item: "wood",
    from: "82",
    costs: [
      { item: "wood", have: "13.2K", need: "2.78K" },
      { item: "stone", have: "5.3K", need: "6.54K" },
      { item: "rola", have: "769K", need: "7.57K" },
    ],
    rates: { wood: "646", stone: "660", rola: "12212" },
    at: 0,
  };

  it("counts the game's rounding against you", () => {
    expect(slack("5.3K")).toBe(50);
    expect(slack("6.54K")).toBe(5);
    expect(slack("769K")).toBe(500);
    expect(slack("1.2M")).toBe(50_000);
    expect(slack("646")).toBe(0);
  });

  it("waits for the slowest material", () => {
    const w = cartWait(plan);
    expect(w.lines.map((l) => l.short)).toEqual([0, 1240, 0]);
    // 6,545 − 5,250 = 1,295 Stone at 660/h.
    expect(w.hours).toBeCloseTo(1295 / 660, 6);
  });

  it("asks for a missing rate", () => {
    const w = cartWait({ ...plan, rates: { wood: "646" } });
    expect(w.hours).toBeNull();
    expect(w.missingRates).toEqual(["stone"]);
  });
});

describe("screenshot time", () => {
  const now = new Date(2026, 10, 28, 18, 0).getTime();
  it("comes from the file name when it has one", () => {
    expect(timeFromName("Screenshot_20261128_173012_Sword_x_Staff.jpg")).toBe(new Date(2026, 10, 28, 17, 30, 12).getTime());
    expect(shotTime({ name: "Screenshot_20261128_173012_Sword_x_Staff.jpg", lastModified: now }, now)).toBe(new Date(2026, 10, 28, 17, 30, 12).getTime());
  });
  it("falls back to the file's date, then now", () => {
    expect(shotTime({ name: "IMG.jpg", lastModified: now - 60_000 }, now)).toBe(now - 60_000);
    expect(shotTime({ name: "IMG.jpg", lastModified: now - 10 * 86_400_000 }, now)).toBe(now);
  });
});

describe("Upgrade Cost plate", () => {
  it("drops ink touching the crop's edge and keeps the digits", () => {
    // 6×3 white picture; ink (0) at the left edge, and one digit pixel in the middle.
    const W = 6, H = 3, data = new Uint8ClampedArray(W * H * 4).fill(255);
    const set = (x: number, y: number) => { const i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = 0; };
    set(0, 0); set(0, 1); set(1, 1); set(3, 1);
    const out = clearEdgeInk({ width: W, height: H, data }, { x: 0, y: 0, w: W, h: H });
    const at = (x: number, y: number) => out.data[(y * W + x) * 4];
    expect([at(0, 0), at(0, 1), at(1, 1)]).toEqual([255, 255, 255]);
    expect(at(3, 1)).toBe(0);
  });
});
