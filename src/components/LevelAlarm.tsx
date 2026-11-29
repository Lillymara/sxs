// Level-up alarm under the Level Timer: rings when you'll reach your next level, or your next even
// level (when new areas usually open to explore).
import { useEffect } from "react";
import type { CalcOutcome } from "../lib/xp";
import { formatDuration, formatEta } from "../lib/xp";
import { usePersistentState } from "../lib/storage";
import { useT } from "../i18n";
import { AlarmControls } from "./AlarmControls";

interface Props {
  outcome: CalcOutcome | undefined;
  /** Hours from now to reach a level, or undefined past the season's data. */
  hoursTo: (level: number) => number | undefined;
  /** Changes whenever the character's numbers do. */
  inputsKey: string;
  now: Date;
}

type Pick = "even" | "next";
interface Saved {
  key: string;
  /** When each level is due (ms), fixed when the numbers were entered so it doesn't slide with the clock. */
  next: number;
  even: number;
  pick: Pick;
}

export function LevelAlarm({ outcome, hoursTo, inputsKey, now }: Props) {
  const { t } = useT();
  const [saved, setSaved] = usePersistentState<Saved>("sxs.levelAlarm", { key: "", next: 0, even: 0, pick: "even" });
  const r = outcome?.ok ? outcome.result : undefined;
  const usable = !!r && !r.banked && r.hoursToNext > 0;
  const next = r?.nextLevel ?? 0;
  const even = next % 2 === 0 ? next : next + 1;

  useEffect(() => {
    if (!usable || saved.key === inputsKey) return;
    const base = Date.now();
    const evenHours = even === next ? r!.hoursToNext : hoursTo(even);
    setSaved((s) => ({
      ...s,
      key: inputsKey,
      next: base + r!.hoursToNext * 3_600_000,
      even: evenHours === undefined ? 0 : base + evenHours * 3_600_000,
    }));
  }, [usable, inputsKey, saved.key, even, next, r, hoursTo, setSaved]);

  if (!usable || saved.key !== inputsKey) return null;
  const pick: Pick = saved.even ? saved.pick : "next";
  const level = pick === "even" ? even : next;
  const at = pick === "even" ? saved.even : saved.next;
  const left = (at - now.getTime()) / 3_600_000;
  const explore = level % 2 === 0;
  const title = t("la.title", { n: level });
  const text = t(explore ? "la.textExplore" : "la.text", { n: level });

  return (
    <section className="card">
      <h2 className="card-title">{t("la.head")}</h2>
      {even !== next && saved.even > 0 && (
        <div className="segmented" role="group" aria-label={t("la.head")}>
          <button type="button" aria-pressed={pick === "even"} onClick={() => setSaved((s) => ({ ...s, pick: "even" }))}>
            {t("la.pickEven", { n: even })}
          </button>
          <button type="button" aria-pressed={pick === "next"} onClick={() => setSaved((s) => ({ ...s, pick: "next" }))}>
            {t("la.pickNext", { n: next })}
          </button>
        </div>
      )}
      {left > 0 ? (
        <>
          <p className="la-when">{t("la.when", { n: level, time: formatDuration(left), eta: formatEta(left, now) })}</p>
          <p className="hint">{t(explore ? "la.hintExplore" : "la.hint")}</p>
          <AlarmControls id="level" url="/timer" at={at} title={title} text={text} now={now} />
        </>
      ) : (
        <p className="la-when">{t("la.past", { n: level })}</p>
      )}
    </section>
  );
}
