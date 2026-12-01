// Short share links: the sync service (worker/) keeps an id for each loadout code, so a pasted link is
// l.lmthings.com/AbC123 instead of a long code with the name and notes packed in. If the service can't
// be reached in time, the long link (which needs nothing stored) is used instead.
import { GALLERY_API } from "./gallery";
import { encodeShort, SHARE_ORIGIN, type Loadout } from "./loadout";

const KEY = "sxs.shortLinks";
const KEEP = 200;
const WAIT_MS = 2500;

function readCache(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

function remember(code: string, id: string) {
  try {
    const all = Object.entries(readCache()).filter(([c]) => c !== code);
    all.push([code, id]);
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(all.slice(-KEEP))));
  } catch {
    /* storage blocked: it's only a shortcut */
  }
}

/** The loadout's share link: short when the service gives an id, the long one otherwise. */
export async function shortLink(l: Loadout): Promise<string> {
  const code = encodeShort(l);
  const long = `${SHARE_ORIGIN}/${code}`;
  const known = readCache()[code];
  if (known) return `${SHARE_ORIGIN}/${known}`;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), WAIT_MS);
    const res = await fetch(`${GALLERY_API}/link`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
      signal: ctl.signal,
    });
    clearTimeout(timer);
    const id = res.ok ? ((await res.json()) as { id?: string }).id : undefined;
    if (!id || !/^[A-Za-z0-9]{6}$/.test(id)) return long;
    remember(code, id);
    return `${SHARE_ORIGIN}/${id}`;
  } catch {
    return long;
  }
}

/** Copies text that's still being worked out, keeping the click's permission to use the clipboard
 *  (Safari only allows it straight after the click). */
export async function copyLater(text: Promise<string>): Promise<void> {
  try {
    if (typeof ClipboardItem !== "undefined") {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((s) => new Blob([s], { type: "text/plain" })) })]);
      return;
    }
  } catch {
    /* try plain text below */
  }
  await navigator.clipboard.writeText(await text);
}
