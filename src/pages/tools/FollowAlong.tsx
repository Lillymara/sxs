// Follow along: in the SxS Overlay app, the panel shrinks to a strip across the top of the screen
// (over the game's name and power bar) and walks through a loadout one slot at a time, so it can be
// put together on the game's Skill screen without opening and closing the panel for every slot.
// From app 0.4.7 the strip starts at the very top of the screen: its first line sits beside the
// camera hole (the skill you picked, where it goes, and the buttons), and one more line has the whole
// loadout as icons to tap, so it covers about half as much of the game.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GameArt } from "../../components/GameArt";
import { useT } from "../../i18n";
import { BAR_HOLE_EVENT, barHole, hidePanel, setStrip, setTopStrip, type BarHole } from "../../lib/overlay";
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
  const prog = useRef<HTMLDivElement>(null);
  // At the very top of the screen the app says where the camera hole is.
  const [hole, setHole] = useState<BarHole | null>(barHole);
  // Icon size in the top strip, so the whole loadout fits across the screen (34px when there's room).
  const [dotPx, setDotPx] = useState(34);
  useEffect(() => {
    const update = () => setHole(barHole());
    window.addEventListener(BAR_HOLE_EVENT, update);
    return () => window.removeEventListener(BAR_HOLE_EVENT, update);
  }, []);
  const done = at >= steps.length;
  const skills = steps.filter((s) => s.kind === "skill").length;
  const charms = steps.filter((s) => s.kind === "charm").length;

  // The app sizes the strip to fit; the page underneath stays still while it's up.
  useLayoutEffect(() => {
    const h = root.current?.offsetHeight;
    if (h) setTopStrip(h + 2);
  }, [done, hole]);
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

  // Shrinks the icons in the top strip until every slot fits across the row. Each change of kind adds
  // a divider (1px line, 3px margins, 4px gap), and the slot you're on is drawn 12% bigger.
  useLayoutEffect(() => {
    if (!hole) return;
    const fit = () => {
      const row = prog.current;
      if (!row) return;
      const n = steps.length;
      const seps = steps.filter((x, i) => i > 0 && x.kind !== steps[i - 1].kind).length;
      const room = row.clientWidth - 8 - seps * 11 - 5 * (n - 1);
      setDotPx(Math.max(20, Math.min(34, Math.floor(room / Math.max(1, n)))));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [hole, steps]);

  // Keeps the step you're on in view along the row of slots.
  useEffect(() => {
    const row = prog.current;
    const now = row?.querySelector<HTMLElement>(".fa-dot.now");
    if (!row || !now) return;
    row.scrollTo({ left: now.offsetLeft - row.clientWidth / 2 + now.offsetWidth / 2, behavior: "smooth" });
  }, [at, hole]);

  const checkText =
    check === "reading"
      ? t("fa.checking")
      : check === "notSkills"
        ? t("fa.notSkills")
        : check === "failed"
          ? t("bar.failed")
          : check
            ? t("fa.same", { n: check.same, total: check.of })
            : "";
  const dots = (
    <div className="fa-prog" ref={prog} style={hole ? ({ "--dot": `${dotPx}px` } as React.CSSProperties) : undefined}>
      {steps.map((x, i) => (
        <span key={i} className="fa-dot-wrap">
          {i > 0 && x.kind !== steps[i - 1].kind && <span className="fa-sep" />}
          <button
            type="button"
            className={`fa-dot${(!hole && i < at) || matched.has(i) ? " done" : ""}${i === at ? " now" : ""}`}
            onClick={() => setAt(i)}
            aria-label={x.name}
            aria-current={i === at ? "step" : undefined}
          >
            <GameArt path={x.art} name={x.name} alt="" />
          </button>
        </span>
      ))}
    </div>
  );

  if (hole) {
    // Line 1 beside the camera hole: the skill you picked (its name, where it goes) on one side, the
    // buttons on the other (or both beside it when it's near an edge). Line 2 is the whole loadout as
    // icons: tap one to see its name. The columns are in the page's pixels, as the app measured them.
    const pad = 8;
    const w = window.innerWidth;
    const none = hole.r <= hole.l;
    const left = hole.l - 6 - pad;
    const right = w - pad - (hole.r + 6);
    const btnW = 102;
    const split = !none && left >= 96 && right >= btnW;
    const cols = none
      ? "minmax(0, 1fr) auto"
      : split
        ? `${left}px ${hole.r - hole.l + 12}px minmax(0, 1fr)`
        : left > right
          ? `minmax(0, 1fr) auto ${w - pad - (hole.l - 6)}px` // name, buttons | hole
          : `${hole.r + 6 - pad}px minmax(0, 1fr) auto`; // hole | name, buttons
    const col = none ? { where: 1, btn: 2 } : split ? { where: 1, btn: 3 } : left > right ? { where: 1, btn: 2 } : { where: 2, btn: 3 };
    return createPortal(
      <div className="fa fa-top" ref={root} role="dialog" aria-label={`${t("fa.title")} · ${title}`} style={{ padding: `0 ${pad}px 7px` }}>
        <div className="fa-top-line" style={{ gridTemplateColumns: cols, minHeight: Math.max(32, hole.b + 2) }}>
          <div className="fa-where" style={{ gridColumn: col.where }} role="status">
            {checkText ? (
              <span className="fa-tab">{checkText}</span>
            ) : done ? (
              <>
                <span className="fa-name">{t("fa.allSet")}</span>
                <span className="fa-step">{t("fa.title")} · {title}</span>
              </>
            ) : (
              <>
                <span className="fa-name">{s.name}</span>
                {/* The slot says which tab it's on; the Fantomon's tip is what helps. */}
                <span className={s.kind === "pet" ? "fa-tab" : "fa-step"}>{s.kind === "pet" ? tab : where}</span>
              </>
            )}
          </div>
          <div className="fa-top-btns" style={{ gridColumn: col.btn }}>
            <button type="button" onClick={checkGame} disabled={check === "reading"} aria-label={t("fa.check")} title={t("fa.check")}>
              ↻
            </button>
            <button type="button" onClick={() => leave(false)} aria-label={t("fa.expand")} title={t("fa.expand")}>
              ⤢
            </button>
            <button type="button" onClick={() => leave(true)} aria-label={t("fa.close")} title={t("fa.close")}>
              ✕
            </button>
          </div>
        </div>
        {dots}
      </div>,
      document.body,
    );
  }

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
      {dots}
    </div>,
    document.body,
  );
}
