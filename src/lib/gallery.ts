// Community builds: loadouts players publish for everyone to see, kept by the sync service
// (worker/, at push.lmthings.com). A published loadout remembers its post id and the secret token that
// lets this player change or take it down; both sync with the loadout to their other devices.

export const GALLERY_API = (import.meta.env.DEV && safeGet("sxs.devSyncApi")) || "https://push.lmthings.com";

function safeGet(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export interface Post {
  id: string;
  /** The loadout's short link code: build, name and notes. */
  code: string;
  cls: string;
  author: string;
  likes: number;
  created: number;
  liked?: boolean;
  reports?: number;
}

/** What a published loadout keeps about its post. */
export interface PostRef {
  id: string;
  token: string;
  /** The code and author name as published, to tell when they've changed since. */
  code: string;
  author?: string;
}

/** Why publishing failed, as the service says it: "words", "limit", "duplicate", "empty", "untitled", "offline". */
export type PublishError = string;

/** A random id for this device, so each device can like a post once. */
export function voterId(): string {
  try {
    let v = localStorage.getItem("sxs.voter");
    if (!v) {
      const bytes = crypto.getRandomValues(new Uint8Array(18));
      v = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      localStorage.setItem("sxs.voter", v);
    }
    return v;
  } catch {
    return "";
  }
}

async function call<T>(path: string, method: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(`${GALLERY_API}${path}`, {
      method,
      headers: body === undefined ? headers : { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) return { ok: false, error: data.error ?? String(res.status) };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "offline" };
  }
}

const auth = (key: string) => ({ Authorization: `Bearer ${key}` });

export function listPosts(sort: "likes" | "week" | "new", classes: string[], skills: number[], offset: number) {
  const q = new URLSearchParams({ sort, offset: String(offset), voter: voterId() });
  if (classes.length) q.set("cls", classes.join(","));
  if (skills.length) q.set("skill", skills.join(","));
  return call<{ posts: Post[]; more: boolean }>(`/gallery?${q}`, "GET");
}

/** The review key, when the site's owner has entered it on this device (it lifts the daily publishing limit). */
export function savedReviewKey(): string {
  try {
    return localStorage.getItem("sxs.reviewKey") ?? "";
  } catch {
    return "";
  }
}

export async function publish(code: string, author: string): Promise<{ ok: true; ref: PostRef } | { ok: false; error: PublishError }> {
  const key = savedReviewKey();
  const r = await call<{ id: string; token: string }>("/gallery", "POST", { code, author }, key ? auth(key) : {});
  return r.ok ? { ok: true, ref: { id: r.data.id, token: r.data.token, code, author } } : r;
}

export async function updatePost(ref: PostRef, code: string, author: string): Promise<{ ok: true; ref: PostRef } | { ok: false; error: PublishError }> {
  const r = await call<{ ok: boolean }>(`/gallery/${ref.id}`, "PUT", { code, author, token: ref.token });
  return r.ok ? { ok: true, ref: { ...ref, code, author } } : r;
}

/** Takes a post down. True when it's gone (or already was). */
export async function unpublish(ref: PostRef): Promise<boolean> {
  const r = await call<{ ok: boolean }>(`/gallery/${ref.id}`, "DELETE", { token: ref.token });
  return r.ok || r.error === "not found" || r.error === "404";
}

export const likePost = (id: string, on: boolean) => call<{ likes: number }>(`/gallery/${id}/like`, "POST", { voter: voterId(), on });
export const reportPost = (id: string) => call<{ ok: boolean }>(`/gallery/${id}/report`, "POST", {});

// Reviewing reports (for the site's owner, with the key set on the service).
export const reportedPosts = (key: string) => call<{ posts: Post[] }>("/gallery-review", "GET", undefined, auth(key));
export const reviewPost = (key: string, id: string, keep: boolean) => call<{ ok: boolean }>(`/gallery-review/${id}`, "POST", { keep }, auth(key));
