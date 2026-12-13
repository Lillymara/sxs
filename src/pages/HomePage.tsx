// Home: what the site is, the player's own season at a glance, what's coming up on their server, and every tool.
import type { ReactNode } from "react";
import { Icon, type IconName } from "../components/Icon";
import { GameIcon } from "../components/GameIcon";
import { hrefOf } from "../components/Nav";
import { RESET_UTC_HOUR } from "../data/calendar";
import { buildEntries } from "../lib/calendar";
import { countdown, daysAway, localTime, unlockStatus } from "../lib/unlockTime";
import { rich, useT } from "../i18n";
import type { MessageKey } from "../i18n/en";
import type { PlannerResult } from "../lib/planner/plan";
import { formatDuration, type CalcOutcome } from "../lib/xp";
import { CHANGES, changeKey } from "./tools/ChangesPage";
import { DISCORD_URL } from "../data/site";
import { appVersion } from "../components/AppUpdate";

const APP_DOWNLOAD = "https://github.com/Lillymara/sxs-overlay/releases/latest";
import { formatLocale } from "../i18n/format";

const BASE = import.meta.env.BASE_URL;
/** Companions lined up in the hero. */
const HERO = ["figure_10503", "figure_10608", "figure_10702", "figure_10507"];
const fmt = (x: number) => Math.round(x).toLocaleString(formatLocale());
const DAY = 86_400_000;

/** Game art for each tool tile: a GameIcon name, or a path under public/art. */
const TILE_ART: Record<string, string> = {
  timer: "character",
  planner: "primostar",
  cart: "rola",
  loadouts: "skill",
  fantomons: "fantomons/pet_1622.webp",
  companions: "companions/icon_10503.webp",
  map: "items/item_742.png",
  spending: "items/Money_4.png",
  dawnium: "items/Money_2.png",
};

export interface HomeTile {
  id: string;
  label: string;
  icon: IconName;
  blurb: string;
  group: string;
}

interface Props {
  tiles: HomeTile[];
  level: string;
  outcome: CalcOutcome | undefined;
  plan: PlannerResult | null;
  server: {
    name: string;
    season: number;
    day1: Date;
    seasonEnds: Date | null;
    dayOfSeason: number;
    /** Display time zone from the calendar settings ("" = the device's). */
    timezone: string;
    seasonDays: number | null;
  } | null;
  now: Date;
}

/** Time until the next 13:00 UTC daily reset. */
function nextReset(now: Date) {
  const r = new Date(now);
  r.setUTCHours(RESET_UTC_HOUR, 0, 0, 0);
  if (r <= now) r.setTime(r.getTime() + DAY);
  return r;
}

type T = ReturnType<typeof useT>;
const shortDate = (d: Date, locale: string) => d.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" });
/** "Unlocks in 2h 14m", "Live now", "Tomorrow, 5:00 AM PST": everything unlocks at reset, not midnight. */
function whenText(start: Date, end: Date | null, now: Date, timeZone: string, { t, tn }: T) {
  const u = unlockStatus(start, now, end, timeZone);
  if (u.state === "soon") return t("when.unlocksIn", { time: countdown(start.getTime() - now.getTime()) });
  if (u.state === "live") return t("when.liveNow");
  if (u.state === "past") return u.label;
  const days = daysAway(start, now, timeZone);
  return `${days <= 1 ? t("when.tomorrow") : tn("when.inDays", days)}, ${localTime(start, timeZone)}`;
}
/** The headline of a changelog line: the part before its first colon. */
const headline = (t: string) => (t.indexOf(":") > 0 && t.indexOf(":") < 70 ? t.slice(0, t.indexOf(":")).trim() : t.length > 90 ? `${t.slice(0, 88)}…` : t);

/** One line of "Your season": a label on the left, the number on the right, or a link to fill it in. */
function Row({ href, label, value, sub, empty, cta, accent }: { href: string; label: string; value: ReactNode; sub?: ReactNode; empty?: string; cta?: string; accent?: boolean }) {
  return (
    <a className={`season-row${value === null ? " empty" : ""}`} href={href}>
      <span className="season-label">
        {label}
        {value === null ? <small>{empty}</small> : sub ? <small>{sub}</small> : null}
      </span>
      {value === null ? <b className="season-cta">{cta} →</b> : <b className={`season-value${accent ? " accent" : ""}`}>{value}</b>}
    </a>
  );
}

function TileArt({ id, icon }: { id: string; icon: IconName }) {
  const art = TILE_ART[id];
  if (!art) return <Icon name={icon} size={26} />;
  return art.includes("/") ? <img src={`${BASE}art/${art}`} alt="" loading="lazy" /> : <GameIcon name={art} />;
}

export function HomePage({ tiles, level, outcome, plan, server, now }: Props) {
  const i18n = useT();
  const { t, locale } = i18n;
  const next = outcome?.ok ? outcome.result : null;
  const reset = nextReset(now);
  const resetHours = (reset.getTime() - now.getTime()) / 3_600_000;
  const seasonLeft = server?.seasonEnds ? Math.max(0, (server.seasonEnds.getTime() - now.getTime()) / 3_600_000) : null;
  const upcoming = server
    ? buildEntries(server.day1, null)
        .filter((e) => (e.end ?? new Date(e.date.getTime() + DAY)) > now && e.date.getTime() - now.getTime() < 21 * DAY)
        .slice(0, 5)
    : [];
  const changes = CHANGES.slice(0, 2).flatMap((c) => c.items.map((it) => ({ ...it, date: c.date, text: t(changeKey(it.id)) }))).slice(0, 5);
  const groups = [...new Set(tiles.map((t) => t.group))];

  return (
    <div className="home">
      <h1 className="sr-only">Sundials & Seasons</h1>
      <section className="card season-card" aria-label={t("home.yourSeason")}>
        <div className="season-head">
          <h2 className="card-title">{t("home.yourSeason")}</h2>
          {server && (
            <span className="dash-server">
              {server.name || t("home.yourServer")} · {t("home.seasonN", { n: server.season })}
              {server.seasonDays ? ` · ${t("home.dayOf", { day: server.dayOfSeason, total: server.seasonDays })}` : ""}
            </span>
          )}
        </div>
        <Row
          href={hrefOf("timer")}
          label={level ? `${t("home.level", { level })} → ${Number(level) + 1}` : t("home.levelPlain")}
          value={next ? (next.hoursToNext > 0 ? formatDuration(next.hoursToNext) : t("home.ready")) : null}
          empty={t("home.levelEmpty")}
          cta={t("home.fillScreens")}
        />
        <Row
          href={hrefOf("calendar")}
          label={t("home.seasonLeft")}
          value={seasonLeft !== null ? formatDuration(seasonLeft) : null}
          sub={server?.seasonEnds ? t("home.ends", { date: shortDate(server.seasonEnds, locale) }) : undefined}
          empty={t("home.seasonLeftEmpty")}
          cta={t("home.pickServer")}
        />
        <Row
          href={hrefOf("calendar")}
          label={t("home.dailyReset")}
          value={formatDuration(resetHours)}
          sub={t("home.at", { time: reset.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" }) })}
        />
        <Row
          href={hrefOf("planner")}
          label={t("home.primostars")}
          accent
          value={
            plan ? (
              <>
                <GameIcon name="primostar" /> {fmt(plan.score.projectedTotal)}
                {plan.score.goal > 0 ? <small> / {fmt(plan.score.goal)}</small> : null}
              </>
            ) : null
          }
          empty={t("home.primostarsEmpty")}
          cta={t("home.setGoal")}
        />
      </section>

      <div className="home-actions">
        <a className="spin-button" href={hrefOf("planner")}>
          {t("page.planner.label")}
        </a>
        <a className="ghost-button" href={hrefOf("timer")}>
          {t("home.timerLink").replace(/\s*→\s*$/, "")}
        </a>
      </div>
      {/* On an Android phone, outside the app: where to get the overlay app. */}
      {/android/i.test(navigator.userAgent) && !appVersion() ? (
        <p className="hero-app">
          {t("home.appTip")}{" "}
          <a href={APP_DOWNLOAD} target="_blank" rel="noreferrer">
            {t("home.appGet")}
          </a>
        </p>
      ) : null}

      <div className="home-grid">
        <section className="card coming-up">
          <h2 className="card-title">
            {t("home.comingUp")}
          </h2>
          {upcoming.length ? (
            <ol className="up-list">
              {upcoming.map((e) => (
                <li key={`${e.title}${e.date.getTime()}`} className={`up-${e.type}`}>
                  <span className="up-date">
                    <b>{e.date.toLocaleDateString(locale, { day: "numeric" })}</b>
                    <small>{e.date.toLocaleDateString(locale, { month: "short" })}</small>
                  </span>
                  <span className="up-text">
                    <b>{e.title}</b>
                    <small>
                      {whenText(e.date, e.end, now, server?.timezone ?? "", i18n)}
                      {e.meta ? ` · ${e.meta}` : ""}
                    </small>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="glance-empty">
              <p>{t("home.comingUpEmpty")}</p>
              <a className="fill-btn" href={hrefOf("calendar")}>
                {t("home.pickServer")}
              </a>
            </div>
          )}
          {upcoming.length > 0 && (
            <a className="hero-link" href={hrefOf("calendar")}>
              {t("home.fullCalendar")}
            </a>
          )}
        </section>

        <section className="card whats-new">
          <h2 className="card-title">
            {t("home.whatsNew")}
          </h2>
          <ol className="new-list">
            {changes.map((it) => (
              <li key={it.text}>
                <time dateTime={it.date}>{new Date(`${it.date}T12:00:00`).toLocaleDateString(locale, { month: "short", day: "numeric" })}</time>
                {it.href ? (
                  <a href={it.href} title={it.text} {...(it.href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>
                    {headline(it.text)}
                  </a>
                ) : (
                  <span title={it.text}>{headline(it.text)}</span>
                )}
              </li>
            ))}
          </ol>
          <a className="hero-link" href={hrefOf("changes")}>
            {t("home.allChanges")}
          </a>
        </section>
      </div>

      {groups.map((g) => (
        <section key={g} className="tool-group">
          <h2 className="home-heading">{t(`home.group.${g}` as MessageKey)}</h2>
          <div className="tile-grid">
            {tiles
              .filter((t) => t.group === g)
              .map((t) => (
                <a key={t.id} className={`tile tile-${t.id}`} href={hrefOf(t.id)}>
                  <span className="tile-art">
                    <TileArt id={t.id} icon={t.icon} />
                  </span>
                  <span className="tile-text">
                    <b>{t.label}</b>
                    <small>{t.blurb}</small>
                  </span>
                  <span className="tile-go" aria-hidden>›</span>
                </a>
              ))}
          </div>
        </section>
      ))}

      <div className="home-art" aria-hidden>
        {HERO.map((f) => (
          <img key={f} src={`${BASE}art/companions/${f}.webp`} alt="" loading="lazy" />
        ))}
      </div>

      <section className="card community">
        <div className="community-text">
          <h2 className="card-title">
            {t("home.community")}
          </h2>
          <p>{rich(t("home.communityText"))}</p>
        </div>
        <div className="community-actions">
          <a className="spin-button" href={DISCORD_URL} target="_blank" rel="noreferrer">
            {t("home.joinDiscord")}
          </a>
        </div>
      </section>
    </div>
  );
}
