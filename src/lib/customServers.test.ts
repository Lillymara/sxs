import { describe, expect, it } from "vitest";
import { loadServers, type Server } from "./calendar";
import { makeCustomServer, parseCustomServers, rosterMatch, withCustom } from "./customServers";

const roster: Server[] = [{ id: "70047-12", name: "Faerie Inn", opened: "2026-11-15", nexus: "70047", number: 12, merges: [[], [], [], []] }];

describe("custom servers", () => {
  it("builds a custom server from the form, ignoring bad optional fields", () => {
    expect(makeCustomServer({ name: "  Moon Harbor ", opened: "2026-11-20", nexus: "7004", number: 3 }, 0)).toEqual({
      id: "custom-0",
      name: "Moon Harbor",
      opened: "2026-11-20",
      nexus: "",
      number: 3,
      merges: [[], [], [], []],
      custom: true,
    });
  });

  it("drops malformed saved entries instead of failing", () => {
    expect(parseCustomServers("not json")).toEqual([]);
    expect(parseCustomServers(JSON.stringify([{ id: "x", name: "No prefix" }, { id: "custom-1", name: " " }, null]))).toEqual([]);
    expect(parseCustomServers(JSON.stringify([{ id: "custom-1", name: "Ok", opened: "soon" }]))[0].opened).toBe("");
  });

  it("hides a custom server once the roster has it, by Nexus and number or by name", () => {
    const byNumber = makeCustomServer({ name: "Fairy Inn", opened: "", nexus: "70047", number: 12 }, 1);
    const byName = makeCustomServer({ name: "faerie  inn", opened: "" }, 2);
    const fresh = makeCustomServer({ name: "Moon Harbor", opened: "2026-11-20" }, 3);
    expect(rosterMatch(roster, byNumber)?.id).toBe("70047-12");
    expect(rosterMatch(roster, byName)?.id).toBe("70047-12");
    expect(withCustom(roster, [byNumber, byName, fresh]).map((s) => s.id)).toEqual(["70047-12", fresh.id]);
  });

  it("matches a name only in the same region, since SEA servers reuse NA names", () => {
    const both = [...roster, ...loadServers([["Faerie Inn", "2026-12-01", "SEA 9", 3, [[], [], [], []]]])];
    expect(rosterMatch(both, makeCustomServer({ name: "Faerie Inn", opened: "", nexus: "SEA" }, 4))?.id).toBe("SEA 9-3");
    expect(rosterMatch(both, makeCustomServer({ name: "Faerie Inn", opened: "" }, 5))?.id).toBe("70047-12");
  });
});

describe("SEA servers added by hand", () => {
  it("keep their SEA nexus and get the SEA reset", async () => {
    const { resetRegion } = await import("../data/calendar");
    const s = makeCustomServer({ name: "Crowcry Plain", opened: "2026-11-30", nexus: "SEA 8", number: 1 }, 0);
    expect(s.id).toBe("custom-sea-0");
    expect(s.nexus).toBe("SEA 8");
    expect(resetRegion(s.id).utc).toBe("23:00");
    expect(resetRegion(makeCustomServer({ name: "X", opened: "" }, 0).id).utc).toBe("13:00");
  });
});
