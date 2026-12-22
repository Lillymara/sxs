import { describe, expect, it } from "vitest";
import { followRoster, type ServerChoice } from "./server";

const pick = (day1: string, offset = 0): ServerChoice => ({ serverId: "70004-1", name: "Oldroad Barrow", day1, offset, timezone: "" });
const roster = [{ id: "70004-1", opened: "2026-05-19" }];

describe("followRoster", () => {
  it("moves a saved pick to the roster's new opening date", () => {
    expect(followRoster(pick("2026-05-20"), roster)).toEqual(pick("2026-05-19"));
  });

  it("drops an adjustment that already made up the difference, and keeps any other", () => {
    expect(followRoster(pick("2026-05-20", -1), roster)).toEqual(pick("2026-05-19", 0));
    expect(followRoster(pick("2026-05-20", 2), roster)).toEqual(pick("2026-05-19", 2));
  });

  it("leaves picks alone when nothing changed or the server isn't in the roster", () => {
    const same = pick("2026-05-19", 1);
    expect(followRoster(same, roster)).toBe(same);
    const custom = { ...pick("2026-05-20"), serverId: "custom-abc" };
    expect(followRoster(custom, roster)).toBe(custom);
  });
});
