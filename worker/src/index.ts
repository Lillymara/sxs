// SxS Tools push service (push.lmthings.com): keeps the alarms players set on the site and sends each
// one as a web push notification when it's due. Stores only the browser's push address and the
// alarm's time and words, and deletes them once the alarm has rung.
import { DurableObject } from "cloudflare:workers";
import { b64u, keysFromJwk, send, type ServerKeys, type Subscription } from "./webpush";
import { CODE_CHARS, CODE_LENGTH, mergeDocs, normalizeCode, type SyncDoc } from "../../src/lib/loadoutMerge";
import { decodeShort, encodeShort } from "../../src/lib/loadout";
import { AUTHOR_MAX, textProblem } from "../../src/lib/publicText";

interface Env {
  ALARMS: DurableObjectNamespace<Alarms>;
  SYNCS: DurableObjectNamespace<Syncs>;
  GALLERY: DurableObjectNamespace<Gallery>;
  /** The key for reviewing reported loadouts, set with `wrangler secret put GALLERY_ADMIN`. */
  GALLERY_ADMIN?: string;
  /** A Discord webhook URL told when a build is hidden by reports, set with `wrangler secret put REPORT_WEBHOOK`. */
  REPORT_WEBHOOK?: string;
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


// ---- Community builds ----
// Loadouts players publish for everyone to see. Each is stored as its short link code (the build,
// name and notes), with an optional author name, its likes, and a secret token that only the
// publishing device holds, to change or take it down. Three reports hide a post until it's reviewed.

const PAGE = 20;
const POSTS_PER_DAY = 10;
const HIDE_AT = 3;
const DAY = 24 * 3_600_000;

export interface Post {
  id: string;
  code: string;
  cls: string;
  author: string;
  likes: number;
  created: number;
  liked?: boolean;
  reports?: number;
}

const newId = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let id = "";
  for (const b of bytes) if (b < 240 && id.length < 8) id += CODE_CHARS[b % CODE_CHARS.length];
  return id.length === 8 ? id : newId();
};

const LINK_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz0123456789";
const LINK_LENGTH = 6;
const LINKS_PER_DAY = 300;
const newLinkId = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let id = "";
  for (const b of bytes) if (b < 244 && id.length < LINK_LENGTH) id += LINK_CHARS[b % LINK_CHARS.length];
  return id.length === LINK_LENGTH ? id : newLinkId();
};

async function sha256(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Every published loadout, in one SQLite-backed Durable Object. */
export class Gallery extends DurableObject<Env> {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS posts (id TEXT PRIMARY KEY, code TEXT NOT NULL, cls TEXT NOT NULL, author TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL, likes INTEGER NOT NULL DEFAULT 0, reports INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, token TEXT NOT NULL, ip TEXT NOT NULL)",
    );
    this.sql.exec("CREATE INDEX IF NOT EXISTS posts_likes ON posts (hidden, likes DESC, created DESC)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS posts_new ON posts (hidden, created DESC)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS likes (post TEXT NOT NULL, voter TEXT NOT NULL, PRIMARY KEY (post, voter))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS reports (post TEXT NOT NULL, ip TEXT NOT NULL, PRIMARY KEY (post, ip))");
    // Added later: when each like was given (for "this week"), and each post's skills (to search by skill).
    const cols = (table: string) => this.sql.exec(`PRAGMA table_info(${table})`).toArray().map((r) => r.name as string);
    if (!cols("likes").includes("at")) this.sql.exec("ALTER TABLE likes ADD COLUMN at INTEGER NOT NULL DEFAULT 0");
    if (!cols("posts").includes("skills")) {
      this.sql.exec("ALTER TABLE posts ADD COLUMN skills TEXT NOT NULL DEFAULT ''");
      for (const r of this.sql.exec("SELECT id, code FROM posts").toArray())
        this.sql.exec("UPDATE posts SET skills = ? WHERE id = ?", skillList(r.code as string), r.id as string);
    }
    this.sql.exec("CREATE INDEX IF NOT EXISTS likes_at ON likes (at)");
    // Short share links (l.lmthings.com/<id>): an id standing for a loadout code, so pasted links stay short.
    this.sql.exec("CREATE TABLE IF NOT EXISTS links (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, ip TEXT NOT NULL, created INTEGER NOT NULL)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS links_ip ON links (ip, created)");
  }

  /** The short id for a loadout code: the same one every time for the same code. */
  async link(code: string, ip: string): Promise<{ id: string } | { error: string }> {
    const had = this.sql.exec("SELECT id FROM links WHERE code = ?", code).toArray();
    if (had.length) return { id: had[0].id as string };
    const today = this.sql.exec("SELECT COUNT(*) AS n FROM links WHERE ip = ? AND created > ?", ip, Date.now() - DAY).one().n as number;
    if (today >= LINKS_PER_DAY) return { error: "limit" };
    let id = newLinkId();
    while (this.sql.exec("SELECT 1 FROM links WHERE id = ?", id).toArray().length) id = newLinkId();
    this.sql.exec("INSERT INTO links (id, code, ip, created) VALUES (?, ?, ?, ?)", id, code, ip, Date.now());
    return { id };
  }

  async resolve(id: string): Promise<string | null> {
    const r = this.sql.exec("SELECT code FROM links WHERE id = ?", id).toArray();
    return r.length ? (r[0].code as string) : null;
  }

  /** `unlimited`: the reviewer (with the review key) may publish any number a day. */
  async publish(code: string, cls: string, author: string, ip: string, unlimited = false): Promise<{ id: string; token: string } | { error: string }> {
    const today = this.sql.exec("SELECT COUNT(*) AS n FROM posts WHERE ip = ? AND created > ?", ip, Date.now() - DAY).one().n as number;
    if (today >= POSTS_PER_DAY && !unlimited) return { error: "limit" };
    const same = this.sql.exec("SELECT id FROM posts WHERE code = ?", code).toArray();
    if (same.length) return { error: "duplicate" };
    let id = newId();
    while (this.sql.exec("SELECT 1 FROM posts WHERE id = ?", id).toArray().length) id = newId();
    const token = b64u.encode(crypto.getRandomValues(new Uint8Array(24)));
    const now = Date.now();
    this.sql.exec(
      "INSERT INTO posts (id, code, cls, author, created, updated, token, ip, skills) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, code, cls, author, now, now, await sha256(token), ip, skillList(code),
    );
    return { id, token };
  }

  /** Changes a post (only with its token); its likes stay. */
  async update(id: string, token: string, code: string, cls: string, author: string): Promise<boolean> {
    const n = this.sql.exec(
      "UPDATE posts SET code = ?, cls = ?, author = ?, skills = ?, updated = ? WHERE id = ? AND token = ?",
      code, cls, author, skillList(code), Date.now(), id, await sha256(token),
    ).rowsWritten;
    return n > 0;
  }

  /** Takes a post down: with its token, or as the reviewer (`token` null). */
  async remove(id: string, token: string | null): Promise<boolean> {
    const n = token === null
      ? this.sql.exec("DELETE FROM posts WHERE id = ?", id).rowsWritten
      : this.sql.exec("DELETE FROM posts WHERE id = ? AND token = ?", id, await sha256(token)).rowsWritten;
    if (n) {
      this.sql.exec("DELETE FROM likes WHERE post = ?", id);
      this.sql.exec("DELETE FROM reports WHERE post = ?", id);
    }
    return n > 0;
  }

  /** `skills`: posts using any of these (one skill can have several ids). */
  async list(sort: "likes" | "week" | "new", classes: string[], skills: number[], offset: number, voter: string): Promise<{ posts: Post[]; more: boolean }> {
    const where =
      (classes.length ? ` AND cls IN (${classes.map(() => "?").join(",")})` : "") +
      (skills.length ? ` AND (${skills.map(() => "skills LIKE ?").join(" OR ")})` : "");
    const args: (string | number)[] = [...classes, ...skills.map((id) => `%,${id},%`)];
    const week = "(SELECT COUNT(*) FROM likes WHERE likes.post = posts.id AND likes.at > ?)";
    const order = sort === "new" ? "created DESC" : sort === "week" ? `${week} DESC, likes DESC, created DESC` : "likes DESC, created DESC";
    if (sort === "week") args.push(Date.now() - 7 * DAY);
    const rows = this.sql.exec(
      `SELECT id, code, cls, author, likes, created FROM posts WHERE hidden = 0${where} ORDER BY ${order} LIMIT ? OFFSET ?`,
      ...args, PAGE + 1, offset,
    ).toArray() as unknown as Post[];
    const posts = rows.slice(0, PAGE);
    if (voter && posts.length) {
      const liked = new Set(
        this.sql.exec(`SELECT post FROM likes WHERE voter = ? AND post IN (${posts.map(() => "?").join(",")})`, voter, ...posts.map((p) => p.id))
          .toArray().map((r) => r.post as string),
      );
      for (const p of posts) p.liked = liked.has(p.id);
    }
    return { posts, more: rows.length > PAGE };
  }

  /** Likes or unlikes a post (once per device); the post's like count after. */
  async like(id: string, voter: string, on: boolean): Promise<number | null> {
    if (!this.sql.exec("SELECT 1 FROM posts WHERE id = ?", id).toArray().length) return null;
    const changed = on
      ? this.sql.exec("INSERT OR IGNORE INTO likes (post, voter, at) VALUES (?, ?, ?)", id, voter, Date.now()).rowsWritten
      : this.sql.exec("DELETE FROM likes WHERE post = ? AND voter = ?", id, voter).rowsWritten;
    if (changed) this.sql.exec(`UPDATE posts SET likes = MAX(0, likes ${on ? "+" : "-"} 1) WHERE id = ?`, id);
    return this.sql.exec("SELECT likes FROM posts WHERE id = ?", id).one().likes as number;
  }

  /** One report per network; enough of them hide the post until it's reviewed. */
  /** Null for an unknown post; else the post when this report just hid it (to tell the reviewer), or false. */
  async report(id: string, ip: string): Promise<Post | false | null> {
    const before = this.sql.exec("SELECT hidden FROM posts WHERE id = ?", id).toArray();
    if (!before.length) return null;
    if (this.sql.exec("INSERT OR IGNORE INTO reports (post, ip) VALUES (?, ?)", id, ip).rowsWritten)
      this.sql.exec("UPDATE posts SET reports = reports + 1, hidden = CASE WHEN reports + 1 >= ? THEN 1 ELSE hidden END WHERE id = ?", HIDE_AT, id);
    const after = this.sql.exec("SELECT id, code, cls, author, likes, created, reports, hidden FROM posts WHERE id = ?", id).one();
    return !before[0].hidden && after.hidden ? (after as unknown as Post) : false;
  }

  /** Posts waiting for review: hidden ones first, then any with a report. */
  async reported(): Promise<Post[]> {
    return this.sql.exec("SELECT id, code, cls, author, likes, created, reports FROM posts WHERE reports > 0 ORDER BY hidden DESC, reports DESC LIMIT 100")
      .toArray() as unknown as Post[];
  }

  /** The reviewer keeps a reported post: it shows again and its reports are cleared. */
  async keep(id: string): Promise<boolean> {
    this.sql.exec("DELETE FROM reports WHERE post = ?", id);
    return this.sql.exec("UPDATE posts SET reports = 0, hidden = 0 WHERE id = ?", id).rowsWritten > 0;
  }
}

/** A published loadout's code and class, cleaned, or what's wrong with it. */
function checkPost(code: unknown, author: unknown): { code: string; cls: string; author: string } | { error: string } {
  const l = typeof code === "string" && code.length < 2000 ? decodeShort(code) : null;
  if (!l) return { error: "bad request" };
  if (![...l.skills, ...l.charms].some(Boolean)) return { error: "empty" };
  const name = typeof author === "string" ? author.replace(/\s+/g, " ").trim().slice(0, AUTHOR_MAX) : "";
  l.title = l.title.trim();
  if (!l.title) return { error: "untitled" };
  if ([l.title, l.notes, name].some((x) => textProblem(x))) return { error: "words" };
  return { code: encodeShort(l), cls: l.cls, author: name };
}

/** A post's skills and charms as ",id,id,", to search by skill. */
function skillList(code: string): string {
  const l = decodeShort(code);
  const ids = l ? [...l.skills, ...l.charms].filter(Boolean) : [];
  return ids.length ? `,${ids.join(",")},` : "";
}

/** Tells the reviewer (a Discord channel's webhook) that reports have hidden a build. */
async function alertHidden(env: Env, post: Post): Promise<void> {
  const hook = env.REPORT_WEBHOOK;
  if (!hook || !/^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\//.test(hook)) return;
  const l = decodeShort(post.code);
  const quote = (s: string) => s.replace(/[`*_~|>@]/g, "").slice(0, 300);
  const lines = [
    `🚩 A community build was hidden after ${post.reports} reports.`,
    `**${quote(l?.title ?? "?")}** · ${post.cls}${post.author ? ` · by ${quote(post.author)}` : ""}`,
    l?.notes.trim() ? `> ${quote(l.notes.trim()).replace(/\n+/g, "\n> ")}` : "",
    "Review it (Keep or Delete): <https://sxs.lmthings.com/builds?review>",
  ].filter(Boolean);
  try {
    await fetch(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: lines.join("\n"), allowed_mentions: { parse: [] } }) });
  } catch {
    /* the review page still lists it */
  }
}

const validVoter = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{16,40}$/.test(v);

const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors(origin) } });

function cors(origin: string | null): Record<string, string> {
  return origin && ORIGINS.includes(origin)
    ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Access-Control-Max-Age": "86400", Vary: "Origin" }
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
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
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

    // Short share links: POST /link {code} gives an id; GET /link/ID gives the code back.
    const lm = url.pathname.match(/^\/link(?:\/([A-Za-z0-9]{6}))?$/);
    if (lm) {
      const gallery = env.GALLERY.get(env.GALLERY.idFromName("all"));
      if (req.method === "GET" && lm[1]) {
        const code = await gallery.resolve(lm[1]);
        return code
          ? new Response(JSON.stringify({ code }), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=31536000, immutable", ...cors(origin) } })
          : json({ error: "not found" }, 404, origin);
      }
      if (req.method === "POST" && !lm[1]) {
        let code: unknown = null;
        try {
          const text = await req.text();
          code = text.length < 4000 ? (JSON.parse(text) as { code?: unknown }).code : null;
        } catch {
          code = null;
        }
        const l = typeof code === "string" && code.length < 3000 ? decodeShort(code) : null;
        if (!l) return json({ error: "bad request" }, 400, origin);
        const ip = await sha256(`sxs:${req.headers.get("CF-Connecting-IP") ?? "local"}`);
        const r = await gallery.link(encodeShort(l), ip);
        return json(r, "error" in r ? 429 : 200, origin);
      }
      return json({ error: "bad request" }, 400, origin);
    }

    // Community builds.
    const gm = url.pathname.match(/^\/gallery(?:\/([A-Z0-9]{8}))?(?:\/(like|report))?$/);
    const am = url.pathname.match(/^\/gallery-review(?:\/([A-Z0-9]{8}))?$/);
    if (gm || am) {
      const gallery = env.GALLERY.get(env.GALLERY.idFromName("all"));
      const ip = await sha256(`sxs:${req.headers.get("CF-Connecting-IP") ?? "local"}`);
      if (gm && req.method === "GET" && !gm[1]) {
        const s = url.searchParams.get("sort");
        const sort = s === "new" || s === "week" ? s : "likes";
        const skills = (url.searchParams.get("skill") ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0 && n < 100_000).slice(0, 12);
        const classes = (url.searchParams.get("cls") ?? "").split(",").filter((c) => /^[A-Za-z0-9]{2,30}$/.test(c)).slice(0, 40);
        const offset = Math.min(10_000, Math.max(0, Number(url.searchParams.get("offset")) || 0));
        const voter = url.searchParams.get("voter");
        return json(await gallery.list(sort, classes, skills, offset, validVoter(voter) ? voter : ""), 200, origin);
      }
      let body: Record<string, unknown> = {};
      try {
        const text = await req.text();
        if (text.length > 4000) return json({ error: "too big" }, 413, origin);
        body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        return json({ error: "bad request" }, 400, origin);
      }
      const key = req.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "";
      const reviewer = !!env.GALLERY_ADMIN && key.length >= 16 && (await sha256(key)) === (await sha256(env.GALLERY_ADMIN));
      if (am) {
        if (!reviewer) return json({ error: "not allowed" }, 403, origin);
        if (req.method === "GET" && !am[1]) return json({ posts: await gallery.reported() }, 200, origin);
        if (req.method === "POST" && am[1]) {
          const ok = body.keep === true ? await gallery.keep(am[1]) : await gallery.remove(am[1], null);
          return json({ ok }, ok ? 200 : 404, origin);
        }
        return json({ error: "bad request" }, 400, origin);
      }
      const id = gm![1];
      const action = gm![2];
      if (!id && req.method === "POST") {
        const p = checkPost(body.code, body.author);
        if ("error" in p) return json(p, p.error === "bad request" ? 400 : 422, origin);
        const r = await gallery.publish(p.code, p.cls, p.author, ip, reviewer);
        return json(r, "error" in r ? (r.error === "limit" ? 429 : 409) : 200, origin);
      }
      if (id && !action && req.method === "PUT") {
        const p = checkPost(body.code, body.author);
        if ("error" in p) return json(p, p.error === "bad request" ? 400 : 422, origin);
        const ok = typeof body.token === "string" && (await gallery.update(id, body.token, p.code, p.cls, p.author));
        return json({ ok }, ok ? 200 : 404, origin);
      }
      if (id && !action && req.method === "DELETE") {
        const ok = typeof body.token === "string" && (await gallery.remove(id, body.token));
        return json({ ok }, ok ? 200 : 404, origin);
      }
      if (id && action === "like" && req.method === "POST" && validVoter(body.voter)) {
        const likes = await gallery.like(id, body.voter, body.on !== false);
        return likes === null ? json({ error: "not found" }, 404, origin) : json({ likes }, 200, origin);
      }
      if (id && action === "report" && req.method === "POST") {
        const r = await gallery.report(id, ip);
        if (r) ctx.waitUntil(alertHidden(env, r));
        return json({ ok: r !== null }, r !== null ? 200 : 404, origin);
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
