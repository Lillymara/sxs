// Follow along: in the SxS Overlay app, the panel shrinks to a strip across the top of the screen
// (over the game's name and power bar) and walks through a loadout one slot at a time, so it can be
// put together on the game's Skill screen without opening and closing the panel for every slot.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GameArt } from "../../components/GameArt";
import { useT } from "../../i18n";
import { hidePanel, setStrip } from "../../lib/overlay";
import { readGameScreen } from "../../lib/gameShot";

export interface FollowStep {
  kind: "skill" | "charm" | "pet";
  /** The skill's id, to check against the game's screen; 0 for the pet. */
  id: number;
  /** Which slot in its column (1-based); the pet has none. */
  slot: number;
  name: string;
  art: string;
}

interface Props {
  title: string;
  steps: FollowStep[];
  onExit: () => void;
}

export function FollowAlong({ title, steps, onExit }: Props) {
  const { t } = useT();
  const [at, setAt] = useState(0);
  /** Steps the game screen already shows as set, from the last check. */
  const [matched, setMatched] = useState<Set<number>>(new Set());
  const [check, setCheck] = useState<"" | "reading" | "notSkills" | "failed" | { same: number; of: number }>("");
  const root = useRef<HTMLDivElement>(null);
  const done = at >= steps.length;
  const skills = steps.filter((s) => s.kind === "skill").length;
  const charms = steps.filter((s) => s.kind === "charm").length;

  // The app sizes the strip to fit; the page underneath stays still while it's up.
  useLayoutEffect(() => {
    const h = root.current?.offsetHeight;
    if (h) setStrip(h + 2);
  }, [done]);
  useEffect(() => {
    document.documentElement.classList.add("fa-on");
    return () => document.documentElement.classList.remove("fa-on");
  }, []);

  /** The next step from `i` that the game doesn't already show. */
  const nextFrom = (i: number, m = matched) => {
    while (i < steps.length && m.has(i)) i++;
    return i;
  };
  /** Reads the game's Skill screen and marks the slots already set the same way. */
  const checkGame = async () => {
    setCheck("reading");
    try {
      const r = await readGameScreen(1, { skills: true });
      if (r.kind !== "skills" || !r.skillSlots) return setCheck("notSkills");
      const slots = r.skillSlots;
      const m = new Set<number>();
      // A slot matches when this loadout's skill is (about) the closest icon there: icons can look alike.
      const near = (slot: number, id: number) => {
        const opts = slots.options[slot] ?? [];
        const mine = opts.find((o) => o.id === id);
        return !!mine && mine.d <= (opts[0]?.d ?? 0) + 0.02;
      };
      steps.forEach((x, i) => {
        if (x.kind === "skill" && near(x.slot - 1, x.id)) m.add(i);
        if (x.kind === "charm" && near(x.slot + 3, x.id)) m.add(i);
      });
      setMatched(m);
      setAt(nextFrom(0, m));
      setCheck({ same: m.size, of: steps.filter((x) => x.kind !== "pet").length });
    } catch {
      setCheck("failed");
    }
  };
  useEffect(() => {
    if (!check || check === "reading") return;
    const id = setTimeout(() => setCheck(""), 4000);
    return () => clearTimeout(id);
  }, [check]);

  const leave = (close: boolean) => {
    if (close) hidePanel();
    else setStrip(0);
    onExit();
  };

  const s = steps[Math.min(at, steps.length - 1)];
  const where =
    s.kind === "skill"
      ? t("fa.skill", { n: s.slot, total: skills })
      : s.kind === "charm"
        ? t("fa.charm", { n: s.slot, total: charms })
        : t("fa.pet");
  const tab = t(s.kind === "skill" ? "fa.tabSkill" : s.kind === "charm" ? "fa.tabCharm" : "fa.tabPet");

  return createPortal(
    <div className="fa" ref={root} role="dialog" aria-label={t("fa.title")}>
      <div className="fa-head">
        <span className="fa-title">
          <b>{t("fa.title")}</b> · {title}
        </span>
        <button type="button" onClick={checkGame} disabled={check === "reading"} aria-label={t("fa.check")} title={t("fa.check")}>
          ↻
        </button>
        <button type="button" onClick={() => setAt((a) => Math.max(0, a - 1))} disabled={at === 0}>
          ‹ {t("fa.back")}
        </button>
        <button type="button" onClick={() => leave(false)} aria-label={t("fa.expand")} title={t("fa.expand")}>
          ⤢
        </button>
        <button type="button" onClick={() => leave(true)} aria-label={t("fa.close")} title={t("fa.close")}>
          ✕
        </button>
      </div>
      {check ? (
        <div className="fa-main">
          <p className="fa-check-status" role="status">
            {check === "reading"
              ? t("fa.checking")
              : check === "notSkills"
                ? t("fa.notSkills")
                : check === "failed"
                  ? t("bar.failed")
                  : t("fa.same", { n: check.same, total: check.of })}
          </p>
        </div>
      ) : done ? (
        <div className="fa-main">
          <span className="fa-big fa-check" aria-hidden>
            ✓
          </span>
          <div className="fa-info">
            <div className="fa-name">{t("fa.allSet")}</div>
            <div className="fa-step">{t("fa.allSetText")}</div>
          </div>
        </div>
      ) : (
        <div className="fa-main">
          <GameArt path={s.art} name={s.name} alt="" className="fa-big" />
          <div className="fa-info">
            <div className="fa-step">{where}</div>
            <div className="fa-name">{s.name}</div>
            <div className="fa-tab">{tab}</div>
          </div>
          <button type="button" className="fa-next" onClick={() => setAt((a) => nextFrom(a + 1))}>
            ✓ {nextFrom(at + 1) >= steps.length ? t("fa.done") : t("fa.next")}
          </button>
        </div>
      )}
      <div className="fa-prog">
        {steps.map((x, i) => (
          <span key={i} className="fa-dot-wrap">
            {i > 0 && x.kind !== steps[i - 1].kind && <span className="fa-sep" />}
            <button
              type="button"
              className={`fa-dot${i < at || matched.has(i) ? " done" : ""}${i === at ? " now" : ""}`}
              onClick={() => setAt(i)}
              aria-label={x.name}
              aria-current={i === at ? "step" : undefined}
            >
              <GameArt path={x.art} name={x.name} alt="" />
            </button>
          </span>
        ))}
      </div>
    </div>,
    document.body,
  );
}
