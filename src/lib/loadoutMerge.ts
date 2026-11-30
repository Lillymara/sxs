// Merging two copies of "My loadouts" (this device's and the sync code's), used by both the site and
// the sync service (worker/). Each loadout keeps its newest version; a deletion wins over any version
// saved before it. No imports, so the Worker can bundle it as it is.

/** The fields merging needs; the rest of each loadout is carried along untouched. */
export interface SyncItem {
  id: string;
  /** When it was last saved from the editor (ms). */
  savedAt: number;
  /** When it was last renamed (ms), if later than its save. */
  editedAt?: number;
}

export interface SyncDoc<T extends SyncItem = SyncItem> {
  items: T[];
  /** When each deleted loadout was deleted (ms), by id, so the deletion reaches the other devices. */
  deleted: Record<string, number>;
}

/** Deletions are remembered this long; a device away for longer may bring a deleted loadout back. */
export const KEEP_DELETED = 180 * 24 * 3_600_000;

export const changedAt = (item: SyncItem) => Math.max(item.savedAt || 0, item.editedAt || 0);

export function mergeDocs<T extends SyncItem>(a: SyncDoc<T>, b: SyncDoc<T>, now = Date.now()): SyncDoc<T> {
  const deleted: Record<string, number> = {};
  for (const d of [a.deleted ?? {}, b.deleted ?? {}])
    for (const [id, at] of Object.entries(d)) if (at > now - KEEP_DELETED && at > (deleted[id] ?? 0)) deleted[id] = at;
  const byId = new Map<string, T>();
  for (const item of [...(a.items ?? []), ...(b.items ?? [])]) {
    const have = byId.get(item.id);
    if (!have || changedAt(item) > changedAt(have)) byId.set(item.id, item);
  }
  const items = [...byId.values()].filter((item) => !(deleted[item.id] >= changedAt(item)));
  // Newest saved first, as the list shows them.
  items.sort((x, y) => y.savedAt - x.savedAt);
  return { items, deleted };
}

/** Sync codes: 10 characters without look-alikes (no 0/O, 1/I/L, U), shown as "K7QF2-9XMBD". */
export const CODE_CHARS = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
export const CODE_LENGTH = 10;

/** A typed or pasted code in its stored form, or "" when it isn't one. */
export function normalizeCode(text: string): string {
  const code = text.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_CHARS.includes(c)) ? code : "";
}

export const showCode = (code: string) => `${code.slice(0, 5)}-${code.slice(5)}`;
