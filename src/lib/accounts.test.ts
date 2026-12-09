import { beforeEach, describe, expect, it } from "vitest";
import {
  FIRST,
  accountAlarmId,
  accountFromPath,
  accountKey,
  accountUrl,
  activeAccount,
  addAccount,
  loadAccounts,
  readAccount,
  removeAccount,
  renameAccount,
  switchAccount,
} from "./accounts";

// A bare localStorage and window for node.
const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
  window: { dispatchEvent: () => true },
});

describe("game accounts", () => {
  beforeEach(() => store.clear());

  it("starts with one account that keeps the plain keys and alarm ids", () => {
    expect(loadAccounts()).toEqual({ active: FIRST, list: [{ id: FIRST, name: "" }] });
    expect(accountKey("sxs.character")).toBe("sxs.character");
    expect(accountAlarmId("cart")).toBe("cart");
    expect(accountUrl("/cart")).toBe("/cart");
  });

  it("gives another account its own keys, alarms and notification link; shared keys stay shared", () => {
    const id = addAccount("Alt")!;
    expect(activeAccount()).toBe(id);
    expect(accountKey("sxs.cartTimer")).toBe(`sxs.cartTimer@${id}`);
    expect(accountKey("sxs.loadouts")).toBe("sxs.loadouts");
    expect(accountKey("sxs.accent")).toBe("sxs.accent");
    expect(accountAlarmId("season")).toMatch(/^[a-z0-9-]{1,32}$/);
    expect(accountUrl("/cart")).toBe(`/cart/a-${id}`);
    expect(accountUrl("/cart", FIRST)).toBe("/cart/a-1");
    expect(accountFromPath(`/cart/a-${id}`)).toBe(id);
    expect(accountFromPath("/l/AbC123")).toBeNull();
  });

  it("reads each account's own saved values", () => {
    store.set("sxs.server", JSON.stringify({ name: "Main server" }));
    const id = addAccount()!;
    store.set(`sxs.server@${id}`, JSON.stringify({ name: "Alt server" }));
    expect(readAccount<{ name: string }>("sxs.server", FIRST)?.name).toBe("Main server");
    expect(readAccount<{ name: string }>("sxs.server", id)?.name).toBe("Alt server");
  });

  it("switches, renames and removes (with the account's data), never the last one", () => {
    const id = addAccount()!;
    store.set(`sxs.character@${id}`, "{}");
    switchAccount(FIRST);
    expect(activeAccount()).toBe(FIRST);
    renameAccount(id, "  Second  ");
    expect(loadAccounts().list[1].name).toBe("  Second  ");
    removeAccount(id);
    expect(store.has(`sxs.character@${id}`)).toBe(false);
    expect(loadAccounts().list).toHaveLength(1);
    removeAccount(FIRST);
    expect(loadAccounts().list).toHaveLength(1);
  });

  it("removing the active account switches to the first left", () => {
    const id = addAccount()!;
    removeAccount(id);
    expect(activeAccount()).toBe(FIRST);
  });

  it("ignores a broken saved list", () => {
    store.set("sxs.accounts", "{nope");
    expect(activeAccount()).toBe(FIRST);
    store.set("sxs.accounts", JSON.stringify({ active: "zz", list: [{ id: "../x", name: 3 }] }));
    expect(loadAccounts().list).toEqual([{ id: FIRST, name: "" }]);
  });
});
