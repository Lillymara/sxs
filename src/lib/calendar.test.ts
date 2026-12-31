import { describe, expect, it } from "vitest";
import serverRows from "../data/servers.json";
import { effectiveDay1 } from "../pages/calendar/server";
import { buildEntries, dungeonDifficulties, loadServers, parseDay, searchServers, seasonStatus, serverDayAt, serverIdFromPlayerId } from "./calendar";

const servers = loadServers(serverRows as Parameters<typeof loadServers>[0]);

describe("server calendar", () => {
  const day1 = parseDay("2026-05-19")!;

  it("anchors Day 1 at the 13:00 UTC reset", () => {
    expect(day1.toISOString()).toBe("2026-05-19T13:00:00.000Z");
    expect(serverDayAt(day1, new Date("2026-05-20T12:59:00Z"))).toBe(1);
    expect(serverDayAt(day1, new Date("2026-05-20T13:00:00Z"))).toBe(2);
    expect(parseDay("2026-02-30")).toBeNull();
  });

  // Checks calendar dates for First Dawn on 2026-10-17.
  it("finds the season and its end", () => {
    const s = seasonStatus(day1, new Date("2026-10-17T15:00:00Z"));
    expect(s.day).toBe(152);
    expect(s.season.number).toBe(3);
    expect(s.dayOfSeason).toBe(40);
    expect(s.seasonEnds?.toISOString()).toBe("2026-12-18T13:00:00.000Z");
  });

  it("adds Nexus merges to season starts", () => {
    const firstDawn = servers.find((s) => s.name === "First Dawn")!;
    const s2 = buildEntries(day1, firstDawn).find((e) => e.type === "season" && e.title.startsWith("Season 2"))!;
    expect(s2.mergeServers).toEqual(["Silvercrest", "Stormwall"]);
  });

  it("matches server names despite typos", () => {
    expect(searchServers(servers, "first dwan")[0].name).toBe("First Dawn");
    expect(searchServers(servers, "")).toEqual([]);
  });

  it("splits dungeon difficulty requirements", () => {
    expect(dungeonDifficulties("Normal 3.55M + Lv130 · Hard 5M")).toEqual([
      { name: "Normal", requirement: "3.55M Power · Lv 130" },
      { name: "Hard", requirement: "5M Power" },
    ]);
    expect(dungeonDifficulties("Normal · Hard (36K Power)")[1].requirement).toBe("36K Power");
  });

  it("runs Godspire's batch a day later, so Season 2 starts Nov 26", () => {
    for (const name of ["Godspire", "Crimson Fort", "Ancient Ruin", "Mistwaste"]) {
      const s = servers.find((x) => x.name === name)!;
      const d1 = effectiveDay1({ serverId: s.id, name, day1: s.opened, offset: 0, timezone: "" })!;
      expect(seasonStatus(d1, new Date("2026-11-20T00:00:00Z")).seasonEnds?.toISOString()).toBe("2026-11-26T13:00:00.000Z");
    }
  });
});

describe("SEA reset", () => {
  it("resets at 6:00 AM UTC+7, 23:00 UTC the day before", async () => {
    const { resetRegion } = await import("../data/calendar");
    const { nextResetAfter, parseDay } = await import("./calendar");
    const sea = resetRegion("SEA 8-1");
    expect(parseDay("2026-11-30", sea.resetHour)?.toISOString()).toBe("2026-11-29T23:00:00.000Z");
    expect(nextResetAfter(new Date("2026-12-17T23:30:00Z"), sea.resetHour).toISOString()).toBe("2026-12-18T23:00:00.000Z");
    expect(nextResetAfter(new Date("2026-12-17T22:30:00Z"), sea.resetHour).toISOString()).toBe("2026-12-17T23:00:00.000Z");
    expect(resetRegion("70008-1").resetHour).toBe(13);
  });
});

describe("SEA dates set by hand", () => {
  it("keep the SEA reset once unlinked from the server", async () => {
    const { unlinkedId } = await import("../pages/calendar/server");
    expect(unlinkedId("SEA 8-1")).toBe("SEA");
    expect(unlinkedId("custom-sea-abc")).toBe("SEA");
    expect(unlinkedId("SEA")).toBe("SEA");
    expect(unlinkedId("70008-1")).toBe("");
    expect(effectiveDay1({ serverId: "SEA", name: "Crowcry Plain", day1: "2026-12-01", offset: 0, timezone: "" })?.toISOString()).toBe("2026-11-30T23:00:00.000Z");
  });
});

describe("serverIdFromPlayerId", () => {
  it("reads the Nexus and server number out of a player ID", () => {
    expect(serverIdFromPlayerId("700420212345")).toBe("70042-2");
    expect(serverIdFromPlayerId(" 7004 2160 0001\n")).toBe("70042-16");
  });

  it("turns down anything that isn't 12 digits starting with 7", () => {
    for (const bad of ["", "Jadespring", "7000420200001", "70042020156", "800420201565"]) expect(serverIdFromPlayerId(bad)).toBeNull();
  });
});
