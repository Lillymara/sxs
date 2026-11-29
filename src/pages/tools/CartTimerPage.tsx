// Cart Upgrade Timer: reads the Cart and an item's Furniture Upgrade screen, says when you'll have the
// materials for that upgrade, and sets a phone alarm for it through the SxS Overlay app.
import { useEffect, useRef, useState } from "react";
import { rich, useT } from "../../i18n";
import { usePersistentState } from "../../lib/storage";
import { formatDuration, formatEta } from "../../lib/xp";
import { CART_ITEMS, type CartItem } from "../../lib/screens/upgrade";
import type { ScreenRead } from "../../lib/screens/read";
import { cartWait, EMPTY_PLAN, shotTime, type CartPlan, type CostLine } from "../../lib/cartTimer";
import { alarmAt, canAlarm, cancelAlarm, dataUrlFile, downloadCalendarEvent, overlay, setAlarm, type OverlayShot } from "../../lib/overlay";
import type { ToolProps } from "./props";

/** Game names, kept in English like the rest of the game's terms. */
const NAMES: Record<CartItem, string> = { rola: "Rola", wood: "Wood", stone: "Stone", ore: "Ore", essence: "Essence", sand: "Sand", treats: "Treats" };
const ALARM = "cart";
const APP_LINK = "https://github.com/Lillymara/sxs-overlay/releases/latest";

type Status = { file: string; state: "reading" | "done" | "failed"; read?: ScreenRead; code?: string };

/** "2026-11-28T14:30" for a datetime-local field, in the player's own time zone. */
const localInput = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export function CartTimerPage({ now }: ToolProps) {
  const { t, locale } = useT();
  const [plan, setPlan] = usePersistentState<CartPlan>("sxs.cartTimer", EMPTY_PLAN);
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [grabbing, setGrabbing] = useState(false);
  const [error, setError] = useState("");
  const inOverlay = !!overlay();
  const alarms = canAlarm();
  const [alarm, setAlarmState] = useState(() => alarmAt(ALARM));
  // The app is the one that knows: refresh whenever the clock ticks (it may have rung meanwhile).
  useEffect(() => setAlarmState(alarmAt(ALARM)), [now]);

  const busy = statuses.some((s) => s.state === "reading");
  const fmt = (n: number) => Math.round(n).toLocaleString(locale);
  const set = (patch: Partial<CartPlan>) => setPlan((p) => ({ ...p, ...patch }));
  const setCost = (i: number, patch: Partial<CostLine>) => setPlan((p) => ({ ...p, costs: p.costs.map((c, k) => (k === i ? { ...c, ...patch } : c)) }));

  /** Reads each screenshot in turn and fills in what it found. */
  const read = async (files: File[], at?: number) => {
    if (!files.length) return;
    setError("");
    const { readScreenshot } = await import("../../lib/screens/read");
    for (const file of files) {
      setStatuses((s) => [...s, { file: file.name, state: "reading" }]);
      const done = (patch: Partial<Status>) => setStatuses((s) => s.map((x, k) => (k === s.length - 1 ? { ...x, ...patch } : x)));
      try {
        const r = await readScreenshot(file, 1);
        done({ state: "done", read: r });
        if (r.kind === "cart" && r.cart) {
          const rates = Object.fromEntries(Object.entries(r.cart).filter(([k]) => k !== "gear").map(([k, v]) => [k, String(v)]));
          setPlan((p) => ({ ...p, rates: { ...p.rates, ...rates } }));
        }
        if (r.kind === "upgrade" && r.upgrade) {
          const u = r.upgrade;
          setPlan((p) => ({
            ...p,
            item: u.item ?? p.item,
            from: u.from !== undefined ? String(u.from) : p.from,
            costs: u.costs.length ? u.costs.map((c) => ({ item: c.item, have: c.haveText, need: c.needText })) : p.costs,
            at: at ?? shotTime(file),
          }));
        }
      } catch (e) {
        done({ state: "failed", code: (e as { code?: string })?.code ?? "READ" });
      }
    }
  };

  // The app's answer to "Read the game screen": a picture of the screen right now.
  const readLatest = useRef(read);
  readLatest.current = read;
  useEffect(() => {
    if (!inOverlay) return;
    const onShot = (e: Event) => {
      const shot = ((e as CustomEvent<OverlayShot>).detail ?? {}) as OverlayShot;
      setGrabbing(false);
      if (!shot.image) return setError(shot.error ?? t("si.screenFail"));
      try {
        void readLatest.current([dataUrlFile(shot.image, t("ct.gameScreen"))], Date.now());
      } catch {
        setError(t("si.screenDamaged"));
      }
    };
    window.addEventListener("sxs-overlay-shot", onShot);
    return () => window.removeEventListener("sxs-overlay-shot", onShot);
  }, [inOverlay, t]);
  useEffect(() => {
    if (!grabbing) return;
    const id = setTimeout(() => setGrabbing(false), 90_000);
    return () => clearTimeout(id);
  }, [grabbing]);

  const wait = cartWait(plan);
  const at = plan.at || now.getTime();
  const readyAt = wait.hours === null ? null : at + wait.hours * 3_600_000;
  const left = readyAt === null ? null : (readyAt - now.getTime()) / 3_600_000;
  const to = Number(plan.from) ? Number(plan.from) + 1 : 0;
  const alarmTitle = t("ct.alarmTitle");
  const alarmText = plan.item && to ? t("ct.alarmText", { item: NAMES[plan.item], lv: to }) : t("ct.alarmTextPlain");
  const clock = (ms: number) => formatEta(0, new Date(ms), true);

  const onSetAlarm = () => {
    if (readyAt === null) return;
    setError("");
    if (!setAlarm(ALARM, readyAt, alarmTitle, alarmText)) setError(t("ct.alarmFailed"));
    setAlarmState(alarmAt(ALARM));
  };

  return (
    <div className="tool cart-timer">
      <section className="card">
        <h2 className="card-title">{t("ct.readTitle")}</h2>
        <p className="lede-small">{rich(t("ct.how"))}</p>
        <div className="ct-buttons">
          <label className={`shot-drop${busy ? " busy" : ""}`}>
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={busy}
              onChange={(e) => {
                const input = e.target;
                const picked = [...(input.files ?? [])];
                // Copy picked files straight away: some phone browsers only let a page read them briefly.
                void Promise.all(picked.map((f) => f.arrayBuffer().then((b) => new File([b], f.name, { type: f.type, lastModified: f.lastModified })).catch(() => f))).then((copies) => {
                  input.value = "";
                  void read(copies);
                });
              }}
            />
            <span>{busy ? t("si.reading") : t("ct.choose")}</span>
          </label>
          {inOverlay && (
            <button
              type="button"
              className={`shot-drop${busy || grabbing ? " busy" : ""}`}
              disabled={busy || grabbing}
              onClick={() => {
                setError("");
                setGrabbing(true);
                overlay()?.capture();
              }}
            >
              <span>{grabbing ? t("si.readingScreen") : t("si.readScreen")}</span>
            </button>
          )}
        </div>
        {inOverlay && <p className="hint">{t("ct.overlayHint")}</p>}
        {statuses.length > 0 && (
          <ul className="shot-status">
            {statuses.map((s, i) => (
              <li key={i}>
                <span className="shot-file">{s.file}</span>
                <span className={s.state === "failed" || s.read?.kind === "unknown" || (s.read && !["cart", "upgrade"].includes(s.read.kind)) ? "bad" : s.state === "done" ? "ok-text" : "hint"}>
                  {s.state === "reading"
                    ? t("si.readingShort")
                    : s.state === "failed"
                      ? t("si.couldnt", { code: s.code ?? "READ" })
                      : s.read?.kind === "cart"
                        ? t("ct.readCart")
                        : s.read?.kind === "upgrade"
                          ? s.read.upgrade?.costs.length
                            ? t("ct.readUpgrade", { item: s.read.upgrade.item ? NAMES[s.read.upgrade.item] : "?", lv: s.read.upgrade.from ?? "?" })
                            : t("ct.readNoCosts")
                          : t("ct.readOther")}
                </span>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="error">{error}</p>}
      </section>

      <section className="card">
        <h2 className="card-title">{t("ct.upgradeTitle")}</h2>
        <div className="fields">
          <label className="field">
            <span>{t("ct.item")}</span>
            <select value={plan.item} onChange={(e) => set({ item: e.target.value as CartItem | "" })}>
              <option value="">—</option>
              {CART_ITEMS.map((k) => (
                <option key={k} value={k}>
                  {NAMES[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t("ct.level")}</span>
            <input inputMode="numeric" value={plan.from} onChange={(e) => set({ from: e.target.value.replace(/\D/g, "") })} placeholder="82" />
          </label>
        </div>

        <h3 className="subhead">{t("ct.costs")}</h3>
        {plan.costs.length === 0 && <p className="hint">{t("ct.noCosts")}</p>}
        <div className="ct-costs">
          {plan.costs.map((c, i) => (
            <fieldset className="ct-cost" key={i}>
              <label className="field">
                <span>{t("ct.material")}</span>
                <select value={c.item} onChange={(e) => setCost(i, { item: e.target.value as CartItem })}>
                  {CART_ITEMS.map((k) => (
                    <option key={k} value={k}>
                      {NAMES[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t("ct.have")}</span>
                <input value={c.have} onChange={(e) => setCost(i, { have: e.target.value })} placeholder="5.3K" />
              </label>
              <label className="field">
                <span>{t("ct.need")}</span>
                <input value={c.need} onChange={(e) => setCost(i, { need: e.target.value })} placeholder="6.54K" />
              </label>
              <label className="field">
                <span>{t("ct.rate")}</span>
                <input
                  inputMode="numeric"
                  value={plan.rates[c.item] ?? ""}
                  onChange={(e) => set({ rates: { ...plan.rates, [c.item]: e.target.value } })}
                  placeholder="660"
                />
              </label>
              <button type="button" className="link-button ct-remove" onClick={() => set({ costs: plan.costs.filter((_, k) => k !== i) })} aria-label={t("ct.remove")}>
                ✕
              </button>
            </fieldset>
          ))}
        </div>
        <p className="ct-row-actions">
          <button
            type="button"
            className="fill-btn"
            onClick={() => set({ costs: [...plan.costs, { item: CART_ITEMS.find((k) => !plan.costs.some((c) => c.item === k)) ?? "rola", have: "", need: "" }], at: plan.at || Date.now() })}
          >
            {t("ct.add")}
          </button>
        </p>
        <label className="field ct-at">
          <span>{t("ct.at")}</span>
          <input
            type="datetime-local"
            value={localInput(at)}
            onChange={(e) => {
              const ms = new Date(e.target.value).getTime();
              if (Number.isFinite(ms)) set({ at: ms });
            }}
          />
          <small>
            {t("ct.atHint")}{" "}
            <button type="button" className="link-button" onClick={() => set({ at: Date.now() })}>
              {t("ct.atNow")}
            </button>
          </small>
        </label>
      </section>

      <section className="card results" aria-live="polite">
        <h2 className="card-title">{t("ct.resultTitle")}</h2>
        {plan.costs.length === 0 ? (
          <p className="hint">{t("ct.empty")}</p>
        ) : readyAt === null ? (
          <p className="error">{t("ct.missingRates", { items: wait.missingRates.map((k) => NAMES[k]).join(", ") })}</p>
        ) : left !== null && left <= 0 ? (
          <>
            <p className="big-time">{t("ct.readyNow")}</p>
            <p className="eta">{t("ct.readyNowNote")}</p>
          </>
        ) : (
          <>
            <p className="big-time">{formatDuration(left ?? 0)}</p>
            <p className="eta">{t("ct.around", { eta: formatEta(left ?? 0, now) })}</p>
          </>
        )}

        {plan.costs.length > 0 && (
          <ul className="ct-lines">
            {wait.lines.map((l, i) => (
              <li key={i}>
                <b>{NAMES[l.item]}</b>{" "}
                {l.short === 0
                  ? <span className="ok-text">{t("ct.enough")}</span>
                  : l.hours === null
                    ? t("ct.lineNoRate", { short: fmt(l.short) })
                    : t("ct.lineShort", { short: fmt(l.short), rate: fmt(l.rate ?? 0), time: formatDuration(l.hours) })}
              </li>
            ))}
          </ul>
        )}
        {wait.hours !== null && wait.hours > 0 && <p className="hint">{t("ct.rounding")}</p>}
        {wait.hours !== null && wait.hours > 30 && <p className="hint warn">{t("ct.cartFull")}</p>}

        {readyAt !== null && left !== null && left > 0 && (
          <div className="ct-alarm">
            {alarms ? (
              alarm > now.getTime() ? (
                <>
                  <p className="ok-text">{t("ct.alarmSet", { time: clock(alarm) })}</p>
                  <div className="ct-buttons">
                    {Math.abs(alarm - readyAt) >= 60_000 && (
                      <button type="button" className="secondary" onClick={onSetAlarm}>
                        {t("ct.moveAlarm", { time: clock(readyAt) })}
                      </button>
                    )}
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        cancelAlarm(ALARM);
                        setAlarmState(alarmAt(ALARM));
                      }}
                    >
                      {t("ct.cancelAlarm")}
                    </button>
                  </div>
                </>
              ) : (
                <button type="button" className="secondary" onClick={onSetAlarm}>
                  {t("ct.setAlarm", { time: clock(readyAt) })}
                </button>
              )
            ) : (
              <>
                <p className="hint">
                  {rich(t(inOverlay ? "ct.oldApp" : "ct.noApp"))}{" "}
                  <a href={APP_LINK} target="_blank" rel="noreferrer">
                    {t("ct.getApp")}
                  </a>
                </p>
                <button type="button" className="secondary" onClick={() => downloadCalendarEvent(readyAt, alarmTitle, alarmText)}>
                  {t("ct.calendar")}
                </button>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
