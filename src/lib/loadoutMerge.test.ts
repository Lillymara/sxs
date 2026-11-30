import { describe, expect, it } from "vitest";
import { mergeDocs, normalizeCode, showCode, type SyncItem } from "./loadoutMerge";

type L = SyncItem & { title: string };
const l = (id: string, savedAt: number, title = id, editedAt?: number): L => ({ id, savedAt, title, ...(editedAt ? { editedAt } : {}) });
const now = 1_000_000_000_000;

describe("merging loadouts from two devices", () => {
  it("keeps loadouts from both, newest saved first", () => {
    const m = mergeDocs({ items: [l("a", now - 3)], deleted: {} }, { items: [l("b", now - 1), l("c", now - 2)], deleted: {} }, now);
    expect(m.items.map((x) => x.id)).toEqual(["b", "c", "a"]);
  });

  it("keeps the newer version of a loadout edited on both", () => {
    const m = mergeDocs({ items: [l("a", now - 5, "old")], deleted: {} }, { items: [l("a", now - 1, "new")], deleted: {} }, now);
    expect(m.items).toEqual([l("a", now - 1, "new")]);
    // A rename counts as an edit.
    const r = mergeDocs({ items: [l("a", now - 5, "renamed", now - 1)], deleted: {} }, { items: [l("a", now - 3, "saved")], deleted: {} }, now);
    expect(r.items[0].title).toBe("renamed");
  });

  it("drops a loadout deleted on the other device, unless it was saved again after", () => {
    const gone = mergeDocs({ items: [l("a", now - 5)], deleted: {} }, { items: [], deleted: { a: now - 2 } }, now);
    expect(gone.items).toEqual([]);
    expect(gone.deleted).toEqual({ a: now - 2 });
    const back = mergeDocs({ items: [l("a", now - 1)], deleted: {} }, { items: [], deleted: { a: now - 2 } }, now);
    expect(back.items.map((x) => x.id)).toEqual(["a"]);
  });

  it("forgets deletions after 180 days", () => {
    const old = now - 181 * 24 * 3_600_000;
    expect(mergeDocs({ items: [], deleted: { a: old } }, { items: [], deleted: {} }, now).deleted).toEqual({});
  });

  it("gives the same result whichever side is first", () => {
    const a = { items: [l("a", now - 4), l("b", now - 2, "b1")], deleted: { c: now - 1 } };
    const b = { items: [l("b", now - 3, "b0"), l("c", now - 5)], deleted: {} };
    expect(mergeDocs(a, b, now)).toEqual(mergeDocs(b, a, now));
  });
});

describe("sync codes", () => {
  it("accepts a code typed with spaces, a dash or in lower case", () => {
    expect(normalizeCode("k7qf2-9xmbd")).toBe("K7QF29XMBD");
    expect(normalizeCode(" K7QF2 9XMBD ")).toBe("K7QF29XMBD");
    expect(showCode("K7QF29XMBD")).toBe("K7QF2-9XMBD");
  });
  it("rejects the wrong length and look-alike characters", () => {
    expect(normalizeCode("K7QF2-9XMB")).toBe("");
    expect(normalizeCode("K7QF2-9XMB0")).toBe(""); // 0 isn't used (looks like O)
  });
});
