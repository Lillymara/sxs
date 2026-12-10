// Level-up alarm under the Level Timer: rings when you'll reach your next level, or your next even
// level (when new areas usually open to explore).
import { AutoAlarmToggle } from "./AutoAlarms";
import { useEffect } from "react";
import type { CalcOutcome } from "../lib/xp";
import { formatDuration, formatEta } from "../lib/xp";
import { usePersistentState } from "../lib/storage";
import { useT } from "../i18n";
import { AlarmControls } from "./AlarmControls";
import { KeepOnScreen } from "./TimersBar";

type Pick = "even" | "next";
export interface Saved {
  key: string;
  /** When each level is due (ms), fixed when the numbers were entered so it doesn't slide with the clock. */
  next: number;
  even: number;
  pick: Pick;
  /** The levels those are for, so the timers bar can show another account's countdown. */
  nextLv?: number;
  evenLv?: number;
}

export interface LevelTimes {
  /** False when there's no countdown to show (no numbers yet, or XP banked for the next level). */
  usable: boolean;
  /** The next level and the next even one (the same when the next is even). */
  next: number;
  even: number;
  /** At or past the season's max level: no more areas open by level, so no even-level target. */
  pastCap: boolean;
  saved: Saved;
  setPick: (p: Pick) => void;
}

/**
 * When you'll reach your next level and your next even level, fixed when your numbers change, so the
 * countdown runs down instead of sliding with the clock. Kept in App, so the Level Timer and the
 * timers bar share one copy.
 */
export function useLevelTimes(outcome: CalcOutcome | undefined, hoursTo: (level: number) => number | undefined, inputsKey: string, seasonMax?: number): LevelTimes {
  const [saved, setSaved] = usePersistentState<Saved>("sxs.levelAlarm", { key: "", next: 0, even: 0, pick: "even" });
  const r = outcome?.ok ? outcome.result : undefined;
  const next = r?.nextLevel ?? 0;
  // Past the season's max level, areas open by season time or unlock items, not by level: one level at a time.
  const pastCap = seasonMax !== undefined && next > seasonMax;
  const even = pastCap || next % 2 === 0 ? next : next + 1;
  const evenHours = !r ? undefined : even === next ? r.hoursToNext : hoursTo(even);
  // Usable while either level is still ahead: EXP waiting in the Bed can make the next one ready now.
  const usable = !!r && !r.banked && (r.hoursToNext > 0 || (evenHours ?? 0) > 0);

  useEffect(() => {
    if (!usable || saved.key === inputsKey) return;
    const base = Date.now();
    setSaved((s) => ({
      ...s,
      key: inputsKey,
      next: base + r!.hoursToNext * 3_600_000,
      even: evenHours === undefined ? 0 : base + evenHours * 3_600_000,
      nextLv: next,
      evenLv: even,
      // The next level is ready now: count down to the even one.
      pick: r!.hoursToNext > 0 ? s.pick : "even",
    }));
  }, [usable, inputsKey, saved.key, evenHours, r, next, even, setSaved]);

  return { usable: usable && saved.key === inputsKey, next, even, pastCap, saved, setPick: (pick) => setSaved((s) => ({ ...s, pick })) };
}

/** Another account's level countdown, from what its Level Timer saved: null when there's none. */
export function savedLevelTarget(saved: Partial<Saved> | null): { level: number; at: number } | null {
  if (!saved?.next) return null;
  const pick: Pick = saved.even ? (saved.pick ?? "even") : "next";
  const at = pick === "even" ? saved.even! : saved.next;
  const level = pick === "even" ? saved.evenLv : saved.nextLv;
  return level ? { level, at } : null;
}

/** The level and time the countdown is for: the even level when picked (and known), else the next. */
export function levelTarget(lt: LevelTimes): { level: number; at: number } {
  const pick: Pick = lt.saved.even ? lt.saved.pick : "next";
  return pick === "even" ? { level: lt.even, at: lt.saved.even } : { level: lt.next, at: lt.saved.next };
}

interface Props {
  times: LevelTimes;
  now: Date;
}

export function LevelAlarm({ times, now }: Props) {
  const { t } = useT();
  const { usable, next, even, pastCap, saved, setPick } = times;
  if (!usable) return null;
  const pick: Pick = saved.even ? saved.pick : "next";
  const level = pick === "even" ? even : next;
  const at = pick === "even" ? saved.even : saved.next;
  const left = (at - now.getTime()) / 3_600_000;
  const explore = !pastCap && level % 2 === 0;
  const title = t("la.title", { n: level });
  const text = t(explore ? "la.textExplore" : "la.text", { n: level });

  return (
    <section className="card">
      <h2 className="card-title">{t("la.head")}</h2>
      {even !== next && saved.even > 0 && saved.next > now.getTime() && (
        <div className="segmented" role="group" aria-label={t("la.head")}>
          <button type="button" aria-pressed={pick === "even"} onClick={() => setPick("even")}>
            {t("la.pickEven", { n: even })}
          </button>
          <button type="button" aria-pressed={pick === "next"} onClick={() => setPick("next")}>
            {t("la.pickNext", { n: next })}
          </button>
        </div>
      )}
      {left > 0 ? (
        <>
          <p className="la-when">{t("la.when", { n: level, time: formatDuration(left), eta: formatEta(left, now) })}</p>
          <p className="hint">{t(explore ? "la.hintExplore" : "la.hint")}</p>
          <AlarmControls id="level" url="/timer" at={at} title={title} text={text} now={now} />
          <AutoAlarmToggle kind="level" />
          <KeepOnScreen />
        </>
      ) : (
        <p className="la-when">{t("la.past", { n: level })}</p>
      )}
    </section>
  );
}
