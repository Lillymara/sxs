// Alarms as web push notifications, for phones and browsers without the SxS Overlay app: iPhones
// (with the site added to the Home Screen), Android browsers and desktops. The push service
// (worker/, at push.lmthings.com) keeps each alarm and sends it when it's due.

const API = "https://push.lmthings.com";
const LOCAL = "sxs.pushAlarms";

/** Running as an installed app (Home Screen), not in a browser tab. */
export const standalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/**
 * What push can do here: "ok"; "install" (an iPhone in Safari: push only works once the site is on
 * the Home Screen); "denied" (notifications blocked); "unsupported".
 */
export type PushState = "ok" | "install" | "denied" | "unsupported";
export function pushState(): PushState {
  if (isIos() && !standalone()) return "install";
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return "ok";
}

export class PushError extends Error {
  constructor(public code: "denied" | "server" | "limit" | "unsupported") {
    super(code);
  }
}

const bytes = (b64u: string) => {
  const bin = atob(b64u.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64u.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0)) as Uint8Array<ArrayBuffer>;
};
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

// Fetched ahead of a tap, so the tap can go straight to the permission prompt: iPhones only show it
// when it's asked for right away.
let ready: Promise<{ reg: ServiceWorkerRegistration; key: Uint8Array<ArrayBuffer> }> | null = null;
export function preparePush() {
  if (!supported() || ready) return;
  const reg = Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, no) => setTimeout(() => no(new PushError("unsupported")), 10_000)),
  ]);
  const key = fetch(`${API}/key`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new PushError("server"))))
    .then((j: { key: string }) => bytes(j.key));
  ready = Promise.all([reg, key]).then(([reg, key]) => ({ reg, key }));
  ready.catch(() => (ready = null));
}

/** This browser's push subscription, made (after asking permission) when `ask` is set. */
async function subscription(ask: boolean): Promise<PushSubscription | null> {
  if (!supported()) throw new PushError("unsupported");
  // Ask before anything else waits, while the tap still counts.
  if (ask && Notification.permission === "default" && (await Notification.requestPermission()) !== "granted") throw new PushError("denied");
  if (Notification.permission === "denied") throw new PushError("denied");
  preparePush();
  if (!ready) throw new PushError("server");
  const { reg, key } = await ready;
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with an older key can't be sent to any more.
  if (sub && !same(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  if (sub || !ask) return sub;
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

function local(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(LOCAL) ?? "{}");
  } catch {
    return {};
  }
}
function remember(id: string, at: number) {
  try {
    const all = local();
    if (at) all[id] = at;
    else delete all[id];
    localStorage.setItem(LOCAL, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
}

/** When this alarm rings, as last known here (0 when none, or it has rung). */
export function pushAlarmAt(id: string): number {
  const at = local()[id] ?? 0;
  return at > Date.now() ? at : 0;
}

async function call(method: string, path: string, body: unknown): Promise<{ at: number }> {
  const res = await fetch(`${API}${path}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (res.status === 429) throw new PushError("limit");
  if (!res.ok) throw new PushError("server");
  return res.json();
}

/** Sets (or moves) an alarm. Call it straight from a tap: it may ask to allow notifications. */
export async function setPushAlarm(id: string, at: number, title: string, text: string, url: string): Promise<number> {
  const sub = await subscription(true);
  if (!sub) throw new PushError("server");
  const r = await call("PUT", `/alarms/${id}`, { subscription: sub.toJSON(), at, title, text, url });
  remember(id, r.at);
  return r.at;
}

export async function cancelPushAlarm(id: string): Promise<void> {
  const sub = await subscription(false).catch(() => null);
  if (sub) await call("DELETE", `/alarms/${id}`, { endpoint: sub.endpoint });
  remember(id, 0);
}

/** Asks the push service whether the alarm is still set (it may have rung, or been set elsewhere). */
export async function refreshPushAlarm(id: string): Promise<number> {
  if (!pushAlarmAt(id)) return 0;
  const sub = await subscription(false).catch(() => null);
  if (!sub) {
    remember(id, 0);
    return 0;
  }
  const r = await call("POST", "/status", { endpoint: sub.endpoint, id }).catch(() => ({ at: pushAlarmAt(id) }));
  remember(id, r.at);
  return pushAlarmAt(id);
}
