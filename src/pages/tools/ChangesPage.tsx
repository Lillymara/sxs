// What's new: recent changes, newest first, written for players.
import { formatLocale } from "../../i18n/format";
import { useT } from "../../i18n";
import type { MessageKey } from "../../i18n/en";

/** An item's text in the chosen language. */
export const changeKey = (id: string) => `ch.${id}` as MessageKey;

/** Every change, newest first. Each item's words live in src/i18n (ch.<id>), so they can be translated;
 *  a new item needs its English text in en.ts and, ideally, each language's. */
export const CHANGES: { date: string; items: { id: string; href?: string }[] }[] = [
  { date: "2026-12-12", items: [{ id: "2026-12-12.2", href: "/android" }, { id: "2026-12-12.1", href: "/loadouts" }] },
  { date: "2026-12-09", items: [{ id: "2026-12-09.5", href: "/timer" }, { id: "2026-12-09.4", href: "/cart" }, { id: "2026-12-09.3", href: "/iphone" }, { id: "2026-12-09.2" }, { id: "2026-12-09.1", href: "/cart" }] },
  { date: "2026-12-05", items: [{ id: "2026-12-05.1", href: "/loadouts" }, { id: "2026-12-05.2", href: "/timer" }, { id: "2026-12-05.3", href: "/planner" }, { id: "2026-12-05.4" }] },
  { date: "2026-12-01", items: [{ id: "2026-12-01.1", href: "/loadouts" }] },
  { date: "2026-11-30", items: [{ id: "2026-11-30.1", href: "/builds" }, { id: "2026-11-30.3", href: "/loadouts" }, { id: "2026-11-30.2", href: "/loadouts" }, { id: "2026-11-30.4", href: "/timer" }] },
  { date: "2026-11-29", items: [{ id: "2026-11-29.4", href: "/loadouts" }, { id: "2026-11-29.5", href: "/calendar" }, { id: "2026-11-29.6" }, { id: "2026-11-29.3", href: "/timer" }, { id: "2026-11-29.1", href: "/loadouts" }, { id: "2026-11-29.2", href: "/loadouts" }] },
  { date: "2026-11-28", items: [{ id: "2026-11-28.7", href: "/timer" }, { id: "2026-11-28.6", href: "/timer" }, { id: "2026-11-28.4", href: "/cart" }, { id: "2026-11-28.5", href: "/planner" }, { id: "2026-11-28.1", href: "/timer" }, { id: "2026-11-28.2", href: "/prep" }, { id: "2026-11-28.3", href: "/prep" }] },
  { date: "2026-11-26", items: [{ id: "2026-11-26.1", href: "/map" }, { id: "2026-11-26.2", href: "/timer" }, { id: "2026-11-26.3", href: "/loadouts" }, { id: "2026-11-26.4", href: "/planner" }, { id: "2026-11-26.5", href: "/calendar" }, { id: "2026-11-26.6" }] },
  { date: "2026-11-22", items: [{ id: "2026-11-22.1", href: "/prep" }, { id: "2026-11-22.2", href: "/prep" }, { id: "2026-11-22.3", href: "/prep" }] },
  { date: "2026-11-21", items: [{ id: "2026-11-21.1", href: "/prep" }, { id: "2026-11-21.2", href: "/prep" }, { id: "2026-11-21.3", href: "/calendar" }, { id: "2026-11-21.4", href: "/loadouts" }, { id: "2026-11-21.5", href: "/spending" }, { id: "2026-11-21.6", href: "/planner" }, { id: "2026-11-21.7", href: "/spending" }, { id: "2026-11-21.8", href: "/map" }, { id: "2026-11-21.9", href: "/dawnium" }, { id: "2026-11-21.10", href: "/calendar" }, { id: "2026-11-21.11", href: "/calendar" }, { id: "2026-11-21.12", href: "/calendar" }] },
  { date: "2026-11-18", items: [{ id: "2026-11-18.1", href: "/calendar" }] },
  { date: "2026-11-16", items: [{ id: "2026-11-16.1", href: "/planner" }, { id: "2026-11-16.2", href: "/loadouts" }, { id: "2026-11-16.3", href: "/loadouts" }, { id: "2026-11-16.4", href: "/loadouts" }, { id: "2026-11-16.5", href: "/loadouts" }, { id: "2026-11-16.6", href: "/loadouts" }, { id: "2026-11-16.7" }] },
  { date: "2026-11-15", items: [{ id: "2026-11-15.1", href: "/spending" }, { id: "2026-11-15.2", href: "/guide" }, { id: "2026-11-15.3", href: "/dawnium" }] },
  { date: "2026-11-14", items: [{ id: "2026-11-14.1", href: "/fantomons" }, { id: "2026-11-14.2", href: "/fantomons" }, { id: "2026-11-14.3", href: "/fantomons" }, { id: "2026-11-14.4", href: "/companions" }, { id: "2026-11-14.5", href: "/fantomons" }, { id: "2026-11-14.6", href: "/map" }, { id: "2026-11-14.7" }, { id: "2026-11-14.8", href: "/timer" }, { id: "2026-11-14.9", href: "/planner" }, { id: "2026-11-14.10", href: "/planner" }, { id: "2026-11-14.11" }, { id: "2026-11-14.12", href: "/planner" }, { id: "2026-11-14.13" }, { id: "2026-11-14.14", href: "/timer" }] },
  { date: "2026-11-13", items: [{ id: "2026-11-13.1" }, { id: "2026-11-13.2", href: "/" }, { id: "2026-11-13.3", href: "https://discord.gg/3YBBXcEk5n" }, { id: "2026-11-13.4" }, { id: "2026-11-13.5", href: "/timer" }, { id: "2026-11-13.6", href: "/planner" }, { id: "2026-11-13.7", href: "/planner" }] },
  { date: "2026-11-11", items: [{ id: "2026-11-11.1", href: "/planner" }, { id: "2026-11-11.2" }, { id: "2026-11-11.3" }, { id: "2026-11-11.4" }, { id: "2026-11-11.5" }, { id: "2026-11-11.6" }, { id: "2026-11-11.7", href: "/guide" }] },
  { date: "2026-10-24", items: [{ id: "2026-10-24.1", href: "/timer" }] },
  { date: "2026-10-22", items: [{ id: "2026-10-22.1", href: "/dawnium" }, { id: "2026-10-22.2", href: "/map" }] },
  { date: "2026-10-20", items: [{ id: "2026-10-20.1", href: "/timer" }] },
  { date: "2026-10-19", items: [{ id: "2026-10-19.1", href: "/spending" }, { id: "2026-10-19.2", href: "/map" }] },
  { date: "2026-10-17", items: [{ id: "2026-10-17.1" }] },
];

const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(formatLocale(), { month: "long", day: "numeric", year: "numeric" });

export function ChangesPage() {
  const { t } = useT();
  return (
    <div className="tool changes">
      {CHANGES.map((c) => (
        <section className="card" key={c.date}>
          <h2 className="subhead">{day(c.date)}</h2>
          <ul className="change-list">
            {c.items.map((it) => (
              <li key={it.id}>
                {t(changeKey(it.id))}
                {it.href && (
                  <>
                    {" "}
                    <a href={it.href} {...(it.href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>
                      {t("ch.open")}
                    </a>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
