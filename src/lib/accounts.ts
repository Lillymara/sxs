// Game accounts: players with more than one account (on other servers, often in other seasons) keep
// each one's server, character, timers and plans apart, and switch between them in one tap. Shared
// things (colors, language, loadouts, builds) stay the same for every account.
//
// The first account keeps the plain storage keys it always had ("sxs.character"), so nothing moves
// for anyone; every other account's copy is "sxs.character@<id>". Alarms do the same: the first
// account's Cart alarm is still "cart", another's is "cart-<id>".

export interface Account {
  id: string;
  /** Blank: "Account 1", "Account 2"… by position. */
  name: string;
}
export interface Accounts {
  active: string;
  list: Account[];
}

export const ACCOUNTS_KEY = "sxs.accounts";
export const FIRST = "1";
export const ACCOUNT_EVENT = "sxs-account";

/** Storage that belongs to one account. Everything else is shared. */
export const ACCOUNT_KEYS = new Set([
  "sxs.character",
  "sxs.planner",
  "sxs.server",
  "sxs.serverSeason",
  "sxs.cartTimer",
  "sxs.levelAlarm",
  "sxs.dawnium",
  "sxs.progress",
  "sxs.reminders",
]);

/** Every alarm a page can set (AlarmControls ids). */
export const ALARM_IDS = ["level", "cart", "reset", "season", "event"];

/** A dot color per account, by position, so they can be told apart at a glance. */
export const ACCOUNT_COLORS = ["#38bdf8", "#f472b6", "#a3e635", "#fbbf24", "#c084fc", "#fb923c", "#2dd4bf", "#f87171"];
export const MAX_ACCOUNTS = ACCOUNT_COLORS.length;

const DEFAULT: Accounts = { active: FIRST, list: [{ id: FIRST, name: "" }] };

export function loadAccounts(): Accounts {
  try {
    const raw = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) ?? "null") as Accounts | null;
    if (!raw || !Array.isArray(raw.list) || !raw.list.length) return DEFAULT;
    const list = raw.list.filter((a) => a && typeof a.id === "string" && /^[a-z0-9]{1,8}$/.test(a.id)).map((a) => ({ id: a.id, name: String(a.name ?? "").slice(0, 24) }));
    if (!list.length) return DEFAULT;
    return { active: list.some((a) => a.id === raw.active) ? raw.active : list[0].id, list };
  } catch {
    return DEFAULT;
  }
}

function save(a: Accounts) {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(a));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(ACCOUNT_EVENT));
}

export const activeAccount = () => loadAccounts().active;
/** More than one account: alarms and the timers bar then say which account they're for. */
export const multipleAccounts = () => loadAccounts().list.length > 1;

/** The storage key for `key` in this account (the active one unless given). */
export function accountKey(key: string, account = activeAccount()): string {
  return account === FIRST || !ACCOUNT_KEYS.has(key) ? key : `${key}@${account}`;
}

/** The alarm id for `id` in this account. Push alarm ids allow [a-z0-9-], up to 32. */
export function accountAlarmId(id: string, account = activeAccount()): string {
  return account === FIRST ? id : `${id}-${account}`;
}

/** Reads one of an account's saved values (the same shape usePersistentState keeps). */
export function readAccount<T>(key: string, account: string): Partial<T> | null {
  try {
    const raw = localStorage.getItem(accountKey(key, account));
    return raw ? (JSON.parse(raw) as Partial<T>) : null;
  } catch {
    return null;
  }
}

export function switchAccount(id: string) {
  const a = loadAccounts();
  if (a.active === id || !a.list.some((x) => x.id === id)) return;
  save({ ...a, active: id });
}

/** Adds an account and switches to it; its id, or null when there are already as many as allowed. */
export function addAccount(name = ""): string | null {
  const a = loadAccounts();
  if (a.list.length >= MAX_ACCOUNTS) return null;
  let id = "";
  do id = Math.random().toString(36).slice(2, 7);
  while (!/^[a-z0-9]{5}$/.test(id) || a.list.some((x) => x.id === id) || id === FIRST);
  save({ active: id, list: [...a.list, { id, name: name.trim().slice(0, 24) }] });
  return id;
}

/** Saved as typed (spaces and all, so typing isn't fought); shown trimmed. */
export function renameAccount(id: string, name: string) {
  const a = loadAccounts();
  save({ ...a, list: a.list.map((x) => (x.id === id ? { ...x, name: name.slice(0, 24) } : x)) });
}

/** Removes an account and its saved data (not the last one). Its alarms are the caller's to cancel. */
export function removeAccount(id: string) {
  const a = loadAccounts();
  if (a.list.length < 2 || !a.list.some((x) => x.id === id)) return;
  for (const key of ACCOUNT_KEYS)
    try {
      localStorage.removeItem(accountKey(key, id));
    } catch {
      /* storage unavailable */
    }
  const list = a.list.filter((x) => x.id !== id);
  save({ active: a.active === id ? list[0].id : a.active, list });
}

/** The account a notification link names: /cart/a-<id>. */
export const accountFromPath = (path: string) => /^\/[^/]*\/a-([a-z0-9]{1,8})\/?$/.exec(path)?.[1] ?? null;
/** The page a notification for this account opens (only says the account when there are several). */
export function accountUrl(url: string, account = activeAccount()): string {
  return multipleAccounts() ? `${url.replace(/\/+$/, "")}/a-${account}` : url;
}
