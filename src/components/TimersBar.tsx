// Timers bar: in the SxS Overlay app, the panel shrinks to a slim bar with your level-up and Cart
// upgrade countdowns, which you can drag up or down (by the app's ⠿ handle) to wherever it covers
// nothing you need, up to the very top of the screen beside the camera (app 0.4.6+), where it's one
// line per account with a gap where the camera hole is. ↻ reads the game screen behind it and updates whichever timer that screen feeds.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { CART_NAMES, cartReadyAt, EMPTY_PLAN, applyCartRead, type CartPlan } from "../lib/cartTimer";
import { BAR_HOLE_EVENT, barHole, canBar, dataUrlFile, hidePanel, overlay, setBar, type BarHole, type OverlayShot } from "../lib/overlay";
import { navigate } from "../lib/router";
import type { ScreenRead } from "../lib/screens/read";
import { usePersistentState } from "../lib/storage";
import { formatDuration } from "../lib/xp";
import { formatLocale } from "../i18n/format";
import { levelTarget, savedLevelTarget, type LevelTimes } from "./LevelAlarm";
import { readAccount, switchAccount } from "../lib/accounts";
import { accountColor, accountLabel, useAccounts } from "./AccountSwitcher";
import { GameIcon } from "./GameIcon";
import type { CartItem } from "../lib/screens/upgrade";

/** Asks App to show the bar (from the Level Timer or the Cart Upgrade Timer). */
export const TIMERS_BAR_EVENT = "sxs-timers-bar";
export const openTimersBar = () => window.dispatchEvent(new Event(TIMERS_BAR_EVENT));

interface Props {
  level: LevelTimes;
  now: Date;
  /** Season to read screens with. */
  season: number;
  /** Applies a read screen to the Level Timer; true when it changed anything. */
  onLevelRead: (r: ScreenRead) => boolean;
  onExit: () => void;
}

type Status = "" | "reading" | "updatedLevel" | "updatedCart" | "nothing" | "failed";

/** The time it's due: just the clock today, with the weekday otherwise. */
const clock = (ms: number, now: Date, locale: string | undefined) => {
  const d = new Date(ms);
  const today = d.toDateString() === now.toDateString();
  return d.toLocaleString(locale, today ? { hour: "numeric", minute: "2-digit" } : { weekday: "short", hour: "numeric", minute: "2-digit" });
};

export function TimersBar({ level, now, season, onLevelRead, onExit }: Props) {
  const { t } = useT();
  const [plan, setPlan] = usePersistentState<CartPlan>("sxs.cartTimer", EMPTY_PLAN);
  const [status, setStatus] = useState<Status>("");
  const root = useRef<HTMLDivElement>(null);
  const accounts = useAccounts();
  const many = accounts.list.length > 1;
  // At the very top of the screen the app says where the camera hole is.
  const [hole, setHole] = useState<BarHole | null>(barHole);
  useEffect(() => {
    const update = () => setHole(barHole());
    window.addEventListener(BAR_HOLE_EVENT, update);
    return () => window.removeEventListener(BAR_HOLE_EVENT, update);
  }, []);

  // The bar grows a line per other account; the app's panel follows its height.
  useLayoutEffect(() => {
    const h = root.current?.offsetHeight;
    if (h) setBar(h + 2);
  }, [accounts.list.length, hole]);
  useEffect(() => {
    document.documentElement.classList.add("fa-on");
    return () => document.documentElement.classList.remove("fa-on");
  }, []);

  // ↻: the app answers with a picture of the game screen behind the bar.
  const latest = useRef({ onLevelRead, season });
  latest.current = { onLevelRead, season };
  useEffect(() => {
    const onShot = async (e: Event) => {
      const shot = ((e as CustomEvent<OverlayShot>).detail ?? {}) as OverlayShot;
      if (!shot.image) return setStatus("failed");
      try {
        const { readScreenshot } = await import("../lib/screens/read");
        const r = await readScreenshot(dataUrlFile(shot.image, "game-screen"), latest.current.season, 0, undefined, true);
        if (r.kind === "cart" || r.kind === "upgrade") {
          setPlan((p) => applyCartRead(p, r, Date.now()));
          setStatus("updatedCart");
        } else setStatus(latest.current.onLevelRead(r) ? "updatedLevel" : "nothing");
      } catch {
        setStatus("failed");
      }
    };
    window.addEventListener("sxs-overlay-shot", onShot);
    return () => window.removeEventListener("sxs-overlay-shot", onShot);
  }, [setPlan]);
  useEffect(() => {
    if (!status || status === "reading") return;
    const id = setTimeout(() => setStatus(""), 3000);
    return () => clearTimeout(id);
  }, [status]);

  const leave = (close: boolean, href?: string) => {
    if (close) hidePanel();
    else setBar(0);
    onExit();
    if (href) navigate(href);
  };

  const ms = now.getTime();
  const lv = levelTarget(level);
  const cartAt = cartReadyAt(plan, ms);
  const to = Number(plan.from) ? Number(plan.from) + 1 : 0;
  const cartName = plan.item && to ? t("bar.cart", { item: CART_NAMES[plan.item], lv: to }) : t("bar.cartPlain");

  const levelLine = !level.usable ? (
    <span className="tb-muted">{t("bar.noLevel")}</span>
  ) : lv.at > ms ? (
    <>
      <b>{t("bar.level", { n: lv.level })}</b> · {formatDuration((lv.at - ms) / 3_600_000)} <small>{clock(lv.at, now, formatLocale())}</small>
    </>
  ) : (
    <b>{t("bar.reached", { n: lv.level })}</b>
  );
  const cartLine =
    cartAt === null ? (
      <span className="tb-muted">{t("bar.noCart")}</span>
    ) : cartAt > ms ? (
      <>
        <b>{cartName}</b> · {formatDuration((cartAt - ms) / 3_600_000)} <small>{clock(cartAt, now, formatLocale())}</small>
      </>
    ) : (
      <>
        <b>{cartName}</b> · {t("bar.ready")}
      </>
    );

  // The other accounts: their countdowns as their pages last saved them. Tapping one switches to it.
  const others = accounts.list
    .filter((a) => a.id !== accounts.active)
    .map((a) => {
      const lvl = savedLevelTarget(readAccount("sxs.levelAlarm", a.id));
      const saved = readAccount<CartPlan>("sxs.cartTimer", a.id);
      const cart = saved ? cartReadyAt({ ...EMPTY_PLAN, ...saved }, ms) : null;
      return { a, lvl, cart, item: saved?.item, due: (!!lvl && lvl.at <= ms) || (cart !== null && cart <= ms) };
    });
  // One line per account, the one you're on first.
  const rows = [
    { id: accounts.active, active: true, name: "", lvl: level.usable ? lv : null, cart: cartAt, item: plan.item },
    ...others.map((o) => ({ id: o.a.id, active: false, name: accountLabel(accounts, o.a, t), lvl: o.lvl, cart: o.cart, item: o.item })),
  ];
  const left = (at: number) => (at > ms ? formatDuration((at - ms) / 3_600_000, 2) : t("bar.ready"));
  const dot = (id: string) => many && <span className="acc-dot" style={{ background: accountColor(accounts, id) }} aria-hidden />;

  // One account's two countdowns: tapping the one you're on opens its page, another account's switches to it.
  type Row = (typeof rows)[number];
  const levelSeg = (r: Row, style?: React.CSSProperties) => (
    <button
      key={`l${r.id}`}
      type="button"
      style={style}
      className={`tb-seg${r.active ? " tb-act" : ""}${r.lvl && r.lvl.at <= ms ? " tb-due" : ""}`}
      onClick={() => (r.active ? leave(false, "/timer") : switchAccount(r.id))}
      title={r.active ? undefined : t("bar.switchTo", { name: r.name })}
    >
      {dot(r.id)}
      <span aria-hidden>⏱</span>{" "}
      {r.lvl ? (
        // The time first: if the line is too long it's the level that gets cut short.
        <>
          {left(r.lvl.at)} <small className="tb-lv">{t("bar.level", { n: "" }).trim()}</small>
          <b>{r.lvl.level}</b>
        </>
      ) : (
        <span className="tb-muted">–</span>
      )}
    </button>
  );
  const cartSeg = (r: Row, style?: React.CSSProperties) => (
    <button
      key={`c${r.id}`}
      type="button"
      style={style}
      className={`tb-seg tb-cart${r.active ? " tb-act" : ""}${r.cart !== null && r.cart <= ms ? " tb-due" : ""}`}
      onClick={() => (r.active ? leave(false, "/cart") : switchAccount(r.id))}
      title={r.active ? undefined : t("bar.switchTo", { name: r.name })}
    >
      {cartIcon(r.item)} {r.cart !== null ? left(r.cart) : <span className="tb-muted">–</span>}
    </button>
  );

  // The upgrade being saved for (its material's icon), or the cart when none is picked.
  const cartIcon = (item?: CartItem | "") => (item ? <span className="tb-mat" title={CART_NAMES[item]}><GameIcon name={item} /></span> : <span aria-hidden>🛒</span>);

  // The app's face: asleep while the countdowns run, eyes open when one is due (or while reading).
  const awake = (level.usable && lv.at <= ms) || (cartAt !== null && cartAt <= ms) || others.some((o) => o.due) || status === "reading";

  const buttons = (
    <div className="tb-buttons">
      <button
        type="button"
        onClick={() => {
          setStatus("reading");
          overlay()?.capture();
        }}
        disabled={status === "reading"}
        aria-label={t("bar.refresh")}
        title={t("bar.refresh")}
      >
        ↻
      </button>
      {/* At the top there's less room; tapping a countdown opens its page anyway. */}
      {!hole && (
        <button type="button" onClick={() => leave(false)} aria-label={t("fa.expand")} title={t("fa.expand")}>
          ⤢
        </button>
      )}
      <button type="button" onClick={() => leave(true)} aria-label={t("fa.close")} title={t("fa.close")}>
        ✕
      </button>
    </div>
  );

  if (hole) {
    // At the very top of the screen: one line per account, the level-up countdowns on one side of the
    // camera hole and the Cart's on the other (or both beside it when it's near an edge), so nothing
    // sits under the camera. The columns are in the page's pixels, as the app measured the hole.
    const pad = 6;
    const gapL = Math.max(0, hole.l - 4 - pad);
    const gapR = Math.max(0, hole.r + 4 - pad);
    const room = window.innerWidth - 2 * pad - 66; // what's left of the line beside ↻ and ✕
    const none = hole.r <= hole.l;
    const cols = none
      ? "auto minmax(0, 1fr) auto"
      : gapL >= 96 && room - gapR >= 70
        ? `${gapL}px ${gapR - gapL}px minmax(0, 1fr) auto` // level | hole | Cart, buttons
        : gapL < 96
          ? `${gapR}px auto minmax(0, 1fr) auto` // hole | level, Cart, buttons
          : `auto minmax(0, 1fr) ${Math.max(0, gapR - Math.min(gapL, room))}px auto`; // level, Cart | hole | buttons
    const at = none
      ? { lvl: 1, cart: 2, btn: 3 }
      : gapL >= 96 && room - gapR >= 70
        ? { lvl: 1, cart: 3, btn: 4 }
        : gapL < 96
          ? { lvl: 2, cart: 3, btn: 4 }
          : { lvl: 1, cart: 2, btn: 4 };
    return (
      <div className="tb tb-top" ref={root} role="region" aria-label={t("bar.aria")} style={{ gridTemplateColumns: cols, padding: `3px ${pad}px` }}>
        {status ? (
          <p className="tb-status" role="status" style={{ gridColumn: at.lvl, gridRow: `1 / span ${rows.length}` }}>
            {t(`bar.${status}` as MessageKey)}
          </p>
        ) : (
          rows.map((r, i) => levelSeg(r, { gridColumn: at.lvl, gridRow: i + 1 }))
        )}
        {rows.map((r, i) => cartSeg(r, { gridColumn: at.cart, gridRow: i + 1 }))}
        <div className="tb-top-btns" style={{ gridColumn: at.btn, gridRow: `1 / span ${rows.length}` }}>
          {buttons}
        </div>
      </div>
    );
  }

  return (
    <div className="tb" ref={root} role="region" aria-label={t("bar.aria")}>
      <img
        className={`tb-face${awake ? " awake" : ""}`}
        src={`${import.meta.env.BASE_URL}art/ui/face-${awake ? "awake" : "sleep"}.png`}
        alt=""
        aria-hidden
      />
      {status ? (
        <p className="tb-status" role="status">
          {t(`bar.${status}` as MessageKey)}
        </p>
      ) : (
        <div className="tb-lines">
          {many ? (
            // Several accounts: one line each, both countdowns side by side, so two accounts take no
            // more room than one did. The dot is the account's color from the account menu.
            rows.map((r) => (
              <div key={r.id} className={`tb-row${r.active ? " tb-active" : ""}`}>
                {levelSeg(r)}
                {cartSeg(r)}
              </div>
            ))
          ) : (
            <>
              <button type="button" className={`tb-line${level.usable && lv.at <= ms ? " tb-due" : ""}`} onClick={() => leave(false, "/timer")}>
                <span aria-hidden>⏱</span> {levelLine}
              </button>
              <button type="button" className={`tb-line${cartAt !== null && cartAt <= ms ? " tb-due" : ""}`} onClick={() => leave(false, "/cart")}>
                {cartIcon(plan.item)} {cartLine}
              </button>
            </>
          )}
        </div>
      )}
      {buttons}
    </div>
  );
}

/** In the app's top bar on every page: brings the timers bar back in one tap after closing it. */
export function TimersBarButton() {
  const { t } = useT();
  if (!canBar()) return null;
  return (
    <button type="button" className="secondary tb-open" onClick={openTimersBar} title={t("bar.start")} aria-label={t("bar.start")}>
      <span aria-hidden>⏱</span> <span className="tb-open-label">{t("bar.open")}</span>
    </button>
  );
}

/** "Keep timers on screen", under the Level Timer's alarm and the Cart timer's result; only in the app. */
export function KeepOnScreen() {
  const { t } = useT();
  if (!overlay()) return null;
  return (
    <div className="tb-keep">
      {canBar() ? (
        <>
          <button type="button" className="secondary" onClick={openTimersBar}>
            {t("bar.start")}
          </button>
          <p className="hint">{t("bar.hint")}</p>
        </>
      ) : (
        <p className="hint">{t("bar.update")}</p>
      )}
    </div>
  );
}
