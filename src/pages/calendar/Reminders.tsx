// Reminders on the Calendar: before each daily reset (repeating), when the next season starts, or
// when the next event unlocks, using the same alarms as the timers (the app, web push, or a calendar).
import { AlarmControls } from "../../components/AlarmControls";
import { useT } from "../../i18n";
import { RESET_UTC_HOUR } from "../../data/calendar";
import { usePersistentState } from "../../lib/storage";

type Kind = "reset" | "season" | "event";
const LEADS = [15, 30, 60];

interface Props {
  now: Date;
  /** Formats a time for the player (their server's time zone). */
  when: (d: Date) => string;
  /** UTC hour of the server's daily reset (see resetRegion). */
  resetHour?: number;
  /** When the next season starts on this server, and its number. */
  season: { at: Date; n: number } | null;
  /** The next thing to unlock on this server. */
  event: { at: Date; title: string; day: number } | null;
}

export function Reminders({ now, when, season, event, resetHour = RESET_UTC_HOUR }: Props) {
  const { t, tn } = useT();
  const [saved, setSaved] = usePersistentState<{ kind: Kind; lead: number }>("sxs.reminders", { kind: "reset", lead: 30 });
  const kinds = (["reset", "season", "event"] as Kind[]).filter((k) => (k === "season" ? !!season : k === "event" ? !!event : true));
  const kind = kinds.includes(saved.kind) ? saved.kind : "reset";
  const lead = LEADS.includes(saved.lead) ? saved.lead : 30;

  // The next reset far enough ahead to warn before it.
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), resetHour));
  while (reset.getTime() - lead * 60_000 <= now.getTime()) reset.setUTCDate(reset.getUTCDate() + 1);

  let body: { id: string; at: number; title: string; text: string; line: string; every?: number };
  if (kind === "season" && season)
    body = {
      id: "season",
      at: season.at.getTime(),
      title: t("rem.seasonTitle", { n: season.n }),
      text: t("rem.seasonText"),
      line: t("rem.seasonWhen", { n: season.n, time: when(season.at) }),
    };
  else if (kind === "event" && event)
    body = {
      id: "event",
      at: event.at.getTime(),
      title: t("rem.eventTitle", { title: event.title }),
      text: t("rem.eventText", { title: event.title, day: event.day }),
      line: t("rem.eventWhen", { title: event.title, time: when(event.at) }),
    };
  else
    body = {
      id: "reset",
      at: reset.getTime() - lead * 60_000,
      every: 1440,
      title: t("rem.resetTitle", { n: lead }),
      text: t("rem.resetText"),
      line: t("rem.resetWhen", { n: lead, time: when(reset) }),
    };

  return (
    <section className="card">
      <h2 className="card-title">{t("rem.head")}</h2>
      <div className="segmented rem-kinds" role="group" aria-label={t("rem.head")}>
        {kinds.map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setSaved((s) => ({ ...s, kind: k }))}>
            {t(k === "reset" ? "rem.reset" : k === "season" ? "rem.season" : "rem.event")}
          </button>
        ))}
      </div>
      {kind === "reset" && (
        <div className="segmented rem-lead" role="group" aria-label={t("rem.lead")}>
          {LEADS.map((n) => (
            <button key={n} type="button" aria-pressed={lead === n} onClick={() => setSaved((s) => ({ ...s, lead: n }))}>
              {tn("rem.minutes", n)}
            </button>
          ))}
        </div>
      )}
      <p className="la-when">{body.line}</p>
      <AlarmControls id={body.id} url="/calendar" at={body.at} title={body.title} text={body.text} now={now} every={body.every} />
    </section>
  );
}
