// Automatic alarms: with the option on, every new level-up or Cart upgrade time sets (or moves) its
// alarm by itself, the same alarm "Set an alarm" would make. It works where an alarm can be set
// without a tap: the SxS Overlay app, or a browser that has already allowed notifications.
// Each new time is set once: cancelling an alarm by hand keeps it off until the next new time.
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { accountAlarmId, accountKey, accountUrl, multipleAccounts } from "../lib/accounts";
import { CART_NAMES, cartReadyAt, EMPTY_PLAN, type CartPlan } from "../lib/cartTimer";
import { alarmAt, canAlarm, setAlarm } from "../lib/overlay";
import { pushAlarmAt, pushState, setPushAlarm } from "../lib/push";
import { useAccountName } from "./AccountSwitcher";
import { levelTarget, type LevelTimes } from "./LevelAlarm";

export type AutoKind = "level" | "cart";
const KEY = "sxs.autoAlarms";
const CHANGED = "sxs-auto-alarms";

interface Saved {
  level?: boolean;
  cart?: boolean;
  /** The time each alarm (by its account's id) was last set for automatically. */
  done?: Record<string, number>;
}

function load(): Saved {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Saved;
  } catch {
    return {};
  }
}
function save(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** Where an alarm can be set without a tap: "app", "push" (notifications already allowed), or null. */
function autoWay(): "app" | "push" | null {
  if (canAlarm()) return "app";
  if (pushState() === "ok" && typeof Notification !== "undefined" && Notification.permission === "granted") return "push";
  return null;
}

/** Sets the alarm unless this time was already handled; true once it's set (or already was). */
async function place(id: string, at: number, title: string, text: string, url: string, done: Record<string, number>): Promise<boolean> {
  if (Math.abs((done[id] ?? 0) - at) < 60_000) return true;
  const way = autoWay();
  if (!way) return false;
  const set = way === "app" ? alarmAt(id) : pushAlarmAt(id);
  if (Math.abs(set - at) < 60_000) return true;
  if (way === "app") return setAlarm(id, at, title, text);
  try {
    await setPushAlarm(id, at, title, text, url);
    return true;
  } catch {
    return false;
  }
}

/** Mounted in App: keeps the active account's alarms following its timers while the option is on. */
export function AutoAlarms({ level }: { level: LevelTimes }) {
  const { t } = useT();
  const name = useAccountName();
  const latest = useRef({ level, name, t });
  latest.current = { level, name, t };
  const target = level.usable ? levelTarget(level) : null;
  const levelAt = target?.at ?? 0;

  useEffect(() => {
    let busy = false;
    const run = async () => {
      if (busy) return;
      const s = load();
      if (!s.level && !s.cart) return;
      busy = true;
      try {
        const { level, name, t } = latest.current;
        const done = { ...(s.done ?? {}) };
        const now = Date.now();
        const label = (title: string) => (multipleAccounts() ? `${name}: ${title}` : title);
        if (s.level && level.usable) {
          const goal = levelTarget(level);
          if (goal.at > now + 60_000) {
            const explore = !level.pastCap && goal.level % 2 === 0;
            const id = accountAlarmId("level");
            const title = label(t("la.title", { n: goal.level }));
            if (await place(id, goal.at, title, t(explore ? "la.textExplore" : "la.text", { n: goal.level }), accountUrl("/timer"), done)) done[id] = goal.at;
          }
        }
        if (s.cart) {
          let plan: CartPlan = EMPTY_PLAN;
          try {
            plan = { ...EMPTY_PLAN, ...JSON.parse(localStorage.getItem(accountKey("sxs.cartTimer")) ?? "{}") };
          } catch {
            /* keep the empty plan */
          }
          const at = cartReadyAt(plan, now);
          if (at !== null && at > now + 60_000) {
            const to = Number(plan.from) ? Number(plan.from) + 1 : 0;
            const text = plan.item && to ? t("ct.alarmText", { item: CART_NAMES[plan.item], lv: to }) : t("ct.alarmTextPlain");
            const id = accountAlarmId("cart");
            if (await place(id, at, label(t("ct.alarmTitle")), text, accountUrl("/cart"), done)) done[id] = at;
          }
        }
        const before = load();
        if (JSON.stringify(before.done ?? {}) !== JSON.stringify(done)) save({ ...before, done });
      } finally {
        busy = false;
      }
    };
    void run();
    // The Cart plan can change from the timers bar or the Cart page; look again every little while.
    const id = setInterval(() => void run(), 15_000);
    window.addEventListener(CHANGED, run);
    return () => {
      clearInterval(id);
      window.removeEventListener(CHANGED, run);
    };
  }, [levelAt]);

  return null;
}

/** "Set this alarm by itself …", under the Level Timer's and the Cart timer's alarm. */
export function AutoAlarmToggle({ kind }: { kind: AutoKind }) {
  const { t } = useT();
  const [on, setOn] = useState(() => !!load()[kind]);
  useEffect(() => {
    const update = () => setOn(!!load()[kind]);
    window.addEventListener(CHANGED, update);
    return () => window.removeEventListener(CHANGED, update);
  }, [kind]);
  const app = canAlarm();
  const push = !app && pushState() === "ok";
  if (!app && !push) return null;
  const allowed = app || (typeof Notification !== "undefined" && Notification.permission === "granted");

  return (
    <div className="auto-alarm">
      <label>
        <input type="checkbox" checked={on} onChange={(e) => save({ ...load(), [kind]: e.target.checked })} />
        <span>{t(kind === "level" ? "auto.level" : "auto.cart")}</span>
      </label>
      {on && !allowed && <p className="hint">{t("auto.allowFirst")}</p>}
    </div>
  );
}
