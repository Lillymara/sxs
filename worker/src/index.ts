// SxS Tools push service (push.lmthings.com): keeps the alarms players set on the site and sends each
// one as a web push notification when it's due. Stores only the browser's push address and the
// alarm's time and words, and deletes them once the alarm has rung.
import { DurableObject } from "cloudflare:workers";
import { b64u, keysFromJwk, send, type ServerKeys, type Subscription } from "./webpush";
import { CODE_CHARS, CODE_LENGTH, mergeDocs, normalizeCode, type SyncDoc } from "../../src/lib/loadoutMerge";

interface Env {
  ALARMS: DurableObjectNamespace<Alarms>;
  SYNCS: DurableObjectNamespace<Syncs>;
  /** The VAPID private key as a JWK (x, y and d), set with `wrangler secret put VAPID_JWK`. */
  VAPID_JWK: string;
}

const SUBJECT = "https://sxs.lmthings.com";
const ORIGINS = ["https://sxs.lmthings.com", "http://127.0.0.1:5173", "http://localhost:5173"];
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
const MAX_PER_ENDPOINT = 10;
const MAX_AHEAD = 30 * 24 * 3_600_000;

interface Row {
  endpoint: string;
  id: string;
  at: number;
  sub: string;
  title: string;
  text: string;
  url: string;
}

/** Every alarm, in one SQLite-backed Durable Object that wakes at the earliest one due. */
export class Alarms extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS alarms (endpoint TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, sub TEXT NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL, url TEXT NOT NULL, PRIMARY KEY (endpoint, id))",
    );
  }

  /** Sets or moves an alarm. False when that browser already has too many. */
  async put(row: Row): Promise<boolean> {
    const others = this.sql.exec("SELECT COUNT(*) AS n FROM alarms WHERE endpoint = ? AND id != ?", row.endpoint, row.id).one().n as number;
    if (others >= MAX_PER_ENDPOINT) return false;
    this.sql.exec(
      "INSERT OR REPLACE INTO alarms (endpoint, id, at, sub, title, text, url) VALUES (?, ?, ?, ?, ?, ?, ?)",
      row.endpoint, row.id, row.at, row.sub, row.title, row.text, row.url,
    );
    await this.wake();
    return true;
  }

  async remove(endpoint: string, id: string): Promise<void> {
    this.sql.exec("DELETE FROM alarms WHERE endpoint = ? AND id = ?", endpoint, id);
    await this.wake();
  }

  async at(endpoint: string, id: string): Promise<number> {
    const rows = this.sql.exec("SELECT at FROM alarms WHERE endpoint = ? AND id = ?", endpoint, id).toArray();
    return rows.length ? (rows[0].at as number) : 0;
  }

  /** Wake up for the earliest alarm (or not at all when there are none). */
  private async wake() {
    const next = this.sql.exec("SELECT MIN(at) AS at FROM alarms").one().at as number | null;
    if (next === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(next);
  }

  /** Sends every alarm that's due, then sleeps until the next one. */
  async alarm(): Promise<void> {
    const due = this.sql.exec("SELECT * FROM alarms WHERE at <= ? ORDER BY at LIMIT 200", Date.now() + 1000).toArray() as unknown as Row[];
    const keys = keysFromJwk(JSON.parse(this.env.VAPID_JWK));
    for (const row of due) {
      let status = 0;
      try {
        status = await send(JSON.parse(row.sub) as Subscription, { title: row.title, body: row.text, tag: row.id, url: row.url }, keys, SUBJECT);
      } catch {
        status = 0;
      }
      if (status === 404 || status === 410) {
        // That browser unsubscribed: forget all its alarms.
        this.sql.exec("DELETE FROM alarms WHERE endpoint = ?", row.endpoint);
      } else {
        this.sql.exec("DELETE FROM alarms WHERE endpoint = ? AND id = ?", row.endpoint, row.id);
      }
    }
    await this.wake();
  }
}

// ---- Loadout sync ----
// "My loadouts" shared between a player's devices under a sync code. Stores only the loadouts (and
// which were deleted when), keyed by the code; a code unused for a year is deleted.

const SYNC_MAX_BYTES = 400_000;
const SYNC_MAX_ITEMS = 300;
const SYNC_MAX_DELETED = 1000;
const SYNC_IDLE = 365 * 24 * 3_600_000;

/** A sync document from a request, keeping only well-formed loadouts; null when it isn't one. */
function cleanDoc(d: unknown): SyncDoc | null {
  const doc = d as SyncDoc;
  if (!doc || !Array.isArray(doc.items) || doc.items.length > SYNC_MAX_ITEMS) return null;
  const items = doc.items.filter(
    (x) =>
      !!x && typeof x === "object" && typeof x.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(x.id) && Number.isFinite(x.savedAt) &&
      (x.editedAt === undefined || Number.isFinite(x.editedAt)),
  );
  const deleted: Record<string, number> = {};
  const entries = Object.entries(doc.deleted && typeof doc.deleted === "object" ? doc.deleted : {}).slice(0, SYNC_MAX_DELETED);
  for (const [id, at] of entries) if (/^[A-Za-z0-9_-]{1,40}$/.test(id) && Number.isFinite(at)) deleted[id] = at;
  return { items, deleted };
}

function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH * 2));
  let code = "";
  // Rejection sampling, so every character is equally likely.
  for (const b of bytes) if (b < 240 && code.length < CODE_LENGTH) code += CODE_CHARS[b % CODE_CHARS.length];
  return code.length === CODE_LENGTH ? code : newCode();
}

/** Every sync code's loadouts, in one SQLite-backed Durable Object. */
export class Syncs extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS docs (code TEXT PRIMARY KEY, doc TEXT NOT NULL, updated INTEGER NOT NULL)");
  }

  /** A new code holding this device's loadouts. */
  async create(doc: SyncDoc): Promise<{ code: string; doc: SyncDoc }> {
    let code = newCode();
    while (this.sql.exec("SELECT 1 FROM docs WHERE code = ?", code).toArray().length) code = newCode();
    const merged = mergeDocs(doc, { items: [], deleted: {} });
    this.sql.exec("INSERT INTO docs (code, doc, updated) VALUES (?, ?, ?)", code, JSON.stringify(merged), Date.now());
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 24 * 3_600_000);
    return { code, doc: merged };
  }

  /** Merges a device's loadouts into the code's and returns the result; null for an unknown code. */
  async merge(code: string, doc: SyncDoc): Promise<SyncDoc | null> {
    const rows = this.sql.exec("SELECT doc FROM docs WHERE code = ?", code).toArray();
    if (!rows.length) return null;
    const merged = mergeDocs(JSON.parse(rows[0].doc as string) as SyncDoc, doc);
    const text = JSON.stringify(merged);
    if (text.length > SYNC_MAX_BYTES || merged.items.length > SYNC_MAX_ITEMS) return null;
    this.sql.exec("UPDATE docs SET doc = ?, updated = ? WHERE code = ?", text, Date.now(), code);
    return merged;
  }

  /** Once a day: forget codes nobody has used for a year. */
  async alarm(): Promise<void> {
    this.sql.exec("DELETE FROM docs WHERE updated < ?", Date.now() - SYNC_IDLE);
    await this.ctx.storage.setAlarm(Date.now() + 24 * 3_600_000);
  }
}

const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors(origin) } });

function cors(origin: string | null): Record<string, string> {
  return origin && ORIGINS.includes(origin)
    ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400", Vary: "Origin" }
    : {};
}

const validId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9-]{1,32}$/.test(id);

function validEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 1000) return false;
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

function validSubscription(s: unknown): s is Subscription {
  const sub = s as Subscription;
  return (
    !!sub && validEndpoint(sub.endpoint) && typeof sub.keys?.p256dh === "string" && typeof sub.keys?.auth === "string" &&
    /^[A-Za-z0-9_-]{80,100}$/.test(sub.keys.p256dh) && /^[A-Za-z0-9_-]{16,32}$/.test(sub.keys.auth)
  );
}

const clean = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/[\r\n]+/g, " ").trim().slice(0, max) : "");

let cachedKey: { jwk: string; keys: ServerKeys } | null = null;
const serverKeys = (env: Env) => {
  if (cachedKey?.jwk !== env.VAPID_JWK) cachedKey = { jwk: env.VAPID_JWK, keys: keysFromJwk(JSON.parse(env.VAPID_JWK)) };
  return cachedKey.keys;
};

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get("Origin");
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    const url = new URL(req.url);
    const store = env.ALARMS.get(env.ALARMS.idFromName("all"));

    // Loadout sync: POST /sync makes a code; PUT /sync/CODE merges this device's loadouts into it.
    const sm = url.pathname.match(/^\/sync(?:\/([^/]+))?$/);
    if (sm && (req.method === "POST" || req.method === "PUT")) {
      const text = await req.text();
      if (text.length > SYNC_MAX_BYTES) return json({ error: "too big" }, 413, origin);
      let doc: SyncDoc | null = null;
      try {
        doc = cleanDoc(JSON.parse(text));
      } catch {
        doc = null;
      }
      if (!doc) return json({ error: "bad request" }, 400, origin);
      const syncs = env.SYNCS.get(env.SYNCS.idFromName("all"));
      if (req.method === "POST" && !sm[1]) return json(await syncs.create(doc), 200, origin);
      const code = normalizeCode(sm[1] ?? "");
      if (req.method === "PUT" && code) {
        const merged = await syncs.merge(code, doc);
        return merged ? json({ doc: merged }, 200, origin) : json({ error: "unknown code" }, 404, origin);
      }
      return json({ error: "bad request" }, 400, origin);
    }

    if (req.method === "GET" && url.pathname === "/key") {
      if (!env.VAPID_JWK) return json({ error: "not set up" }, 503, origin);
      return json({ key: b64u.encode(serverKeys(env).publicRaw) }, 200, origin);
    }

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return json({ error: "bad request" }, 400, origin);
    }

    if (req.method === "POST" && url.pathname === "/status") {
      if (!validEndpoint(body.endpoint) || !validId(body.id)) return json({ error: "bad request" }, 400, origin);
      return json({ at: await store.at(body.endpoint, body.id) }, 200, origin);
    }

    const m = url.pathname.match(/^\/alarms\/([^/]+)$/);
    if (m && validId(m[1])) {
      const id = m[1];
      if (req.method === "PUT") {
        const at = Number(body.at), now = Date.now();
        const link = typeof body.url === "string" && /^\/[A-Za-z0-9/_-]{0,64}$/.test(body.url) ? body.url : "/";
        if (!validSubscription(body.subscription) || !Number.isFinite(at) || at <= now || at > now + MAX_AHEAD) return json({ error: "bad request" }, 400, origin);
        const sub = body.subscription;
        const ok = await store.put({
          endpoint: sub.endpoint,
          id,
          at: Math.round(at),
          sub: JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }),
          title: clean(body.title, 80) || "SxS Tools",
          text: clean(body.text, 200),
          url: link,
        });
        return ok ? json({ at: Math.round(at) }, 200, origin) : json({ error: "too many alarms" }, 429, origin);
      }
      if (req.method === "DELETE") {
        if (!validEndpoint(body.endpoint)) return json({ error: "bad request" }, 400, origin);
        await store.remove(body.endpoint, id);
        return json({ at: 0 }, 200, origin);
      }
    }
    return json({ error: "not found" }, 404, origin);
  },
} satisfies ExportedHandler<Env>;
