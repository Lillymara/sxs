import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import serverRows from "../data/servers.json";
import manualRows from "../data/servers-manual.json";
import { loadServers, searchServers, type Server } from "../lib/calendar";
import { CUSTOM_PREFIX, makeCustomServer, rosterMatch, useCustomServers, withCustom } from "../lib/customServers";
import { effectiveDay1, unlinkedId, type ServerChoice } from "../pages/calendar/server";
import { useT } from "../i18n";

/** Where the roster comes from (scripts/sync-servers.mjs pulls both); credited under the search box. */
const ROSTER_SHEET_URL = "https://docs.google.com/spreadsheets/d/1uZqmE-71qg2JbEEeBKQXppDToqo4UwQ1zdMFs75UyrU/htmlview#gid=730102442";
/** Purrwikimania's list of every NA and SEA server, which fills in servers the sheet hasn't got yet. */
const SERVER_LIST_URL = "https://www.purrwikimania.com/servers";

const ROSTER = loadServers(serverRows as Parameters<typeof loadServers>[0]);

/** The community roster plus servers added by hand (servers-manual.json) for ones the sheet hasn't got yet.
 *  The sync script moves a hand-added server into the roster once the sheet lists it; until then the roster wins any clash. */
export const SERVERS = withCustom(ROSTER, loadServers(manualRows as Parameters<typeof loadServers>[0]));

/** The community roster plus servers added in this browser. */
export function useServers() {
  const custom = useCustomServers();
  const servers = useMemo(() => withCustom(SERVERS, custom.list), [custom.list]);
  return { servers, custom };
}

/** The picked server; a custom pick the roster has since caught up with resolves to the roster's entry. */
export function findServer(servers: Server[], choice: ServerChoice, customList: Server[] = []): Server | null {
  if (!choice.serverId) return null;
  const found = servers.find((s) => s.id === choice.serverId);
  if (found || !choice.serverId.startsWith(CUSTOM_PREFIX)) return found ?? null;
  const saved = customList.find((s) => s.id === choice.serverId) ?? { name: choice.name, nexus: "", number: 0 };
  return rosterMatch(SERVERS, saved) ?? null;
}

const where = (s: Server, t: ReturnType<typeof useT>["t"]) =>
  s.nexus ? (s.number ? t("ss.nexusNum", { nexus: s.nexus, n: s.number }) : t("cal.nexus", { nexus: s.nexus })) : "";

/** Typo-tolerant search over the server roster; picking one sets the saved server. Players can add missing servers. */
export function ServerSearch({ choice, onChange, className = "" }: { choice: ServerChoice; onChange: (c: ServerChoice) => void; className?: string }) {
  const { t, tn } = useT();
  const { servers, custom } = useServers();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState<{ name: string; opened: string; sea: boolean; nexus: string; number: string } | null>(null);
  const listId = useId();
  const formId = useId();
  const matches = useMemo(() => searchServers(servers, query), [servers, query]);
  const exact = matches.some((s) => s.name.toLowerCase() === query.trim().toLowerCase());
  const picked = findServer(servers, choice, custom.list);

  // A server added here that has since reached the roster: switch the saved pick to the roster's entry.
  useEffect(() => {
    if (picked && !picked.custom && choice.serverId.startsWith(CUSTOM_PREFIX)) {
      // Keep the player's calendar where it was: fold any difference (including a known shift) into the adjustment.
      const next = { ...choice, serverId: picked.id, name: picked.name, day1: picked.opened || choice.day1, offset: 0 };
      const before = effectiveDay1(choice);
      const after = effectiveDay1(next);
      const diff = before && after ? Math.round((before.getTime() - after.getTime()) / 86_400_000) : choice.offset;
      onChange({ ...next, offset: Math.max(-30, Math.min(30, diff)) });
    }
  }, [picked, choice, onChange]);

  // And forget saved servers the roster now has, once nothing points at them.
  useEffect(() => {
    for (const c of custom.list) if (c.id !== choice.serverId && rosterMatch(SERVERS, c)) custom.remove(c.id);
  }, [custom, choice.serverId]);

  const pick = (s: Server) => {
    onChange({ ...choice, serverId: s.id, name: s.name, day1: s.opened, offset: 0 });
    setQuery("");
    setOpen(false);
  };

  const startAdding = () => {
    const unlinked = choice.serverId === unlinkedId(choice.serverId);
    setAdding({ name: query.trim(), opened: unlinked ? choice.day1 : "", sea: unlinked && !!choice.serverId, nexus: "", number: "" });
    setQuery("");
    setOpen(false);
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!adding?.name.trim()) return;
    const nexus = adding.sea ? `SEA${adding.nexus ? ` ${adding.nexus}` : ""}` : adding.nexus;
    const server = makeCustomServer({ name: adding.name, opened: adding.opened, nexus, number: Number(adding.number) || 0 });
    const existing = rosterMatch(SERVERS, server);
    if (existing) pick(existing);
    else {
      custom.add(server);
      pick(server);
    }
    setAdding(null);
  };

  const remove = (s: Server) => {
    custom.remove(s.id);
    // Keep the dates the player set, just no longer tied to a saved server.
    if (choice.serverId === s.id) onChange({ ...choice, serverId: unlinkedId(s.id) });
  };

  return (
    <div className={`field search ${className}`}>
      <span>{t("ss.find")}</span>
      <input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "Enter") matches[0] ? pick(matches[0]) : query.trim() && startAdding();
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder={choice.name ? choice.name : t("ss.ph")}
        role="combobox"
        aria-expanded={open && !!query}
        aria-controls={listId}
        aria-label={t("ss.find")}
      />
      {open && query && (
        <ul className="search-results" id={listId} role="listbox">
          {matches.map((s) => (
            <li key={s.id} role="option" aria-selected={false}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s)}>
                <b>{s.name}</b>
                <small>
                  {[s.opened ? t("ss.opened", { date: s.opened }) : t("ss.openedUnknown"), where(s, t), s.custom ? t("cal.addedByYou") : ""].filter(Boolean).join(" · ")}
                </small>
              </button>
            </li>
          ))}
          {!exact && (
            <li role="option" aria-selected={false}>
              <button type="button" className="add-server" onMouseDown={(e) => e.preventDefault()} onClick={startAdding}>
                <b>{t("ss.addNew", { q: query.trim() })}</b>
                <small>{matches.length ? t("ss.notListed") : t("ss.notInRoster")}</small>
              </button>
            </li>
          )}
        </ul>
      )}

      {adding && (
        <form className="add-server-form" id={formId} onSubmit={save} aria-label={t("ss.addForm")}>
          <label className="field">
            <span>{t("ss.name")}</span>
            <input value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} required autoFocus />
          </label>
          <label className="field">
            <span>{t("cal.day1")}</span>
            <input type="date" value={adding.opened} onChange={(e) => setAdding({ ...adding, opened: e.target.value })} />
          </label>
          <label className="field">
            <span>{t("ss.region")}</span>
            <select value={adding.sea ? "sea" : "global"} onChange={(e) => setAdding({ ...adding, sea: e.target.value === "sea", nexus: "" })}>
              <option value="global">{t("ss.global")}</option>
              <option value="sea">{t("ss.sea")}</option>
            </select>
          </label>
          <label className="field">
            <span>{t("ss.nexus")} <em>{t("common.optional")}</em></span>
            {/* Global Nexuses are 5 digits (70048); SEA ones are short (8). */}
            <input inputMode="numeric" pattern={adding.sea ? "\\d{1,3}" : "\\d{5}"} placeholder={adding.sea ? "8" : "70048"} value={adding.nexus} onChange={(e) => setAdding({ ...adding, nexus: e.target.value.replace(/\D/g, "").slice(0, adding.sea ? 3 : 5) })} />
          </label>
          <label className="field">
            <span>{t("ss.number")} <em>{t("common.optional")}</em></span>
            <input type="number" min={1} max={99} placeholder="1" value={adding.number} onChange={(e) => setAdding({ ...adding, number: e.target.value })} />
          </label>
          <small className="span-all">{t("ss.formHint")}</small>
          <div className="add-server-actions span-all">
            <button type="submit" className="secondary">{t("ss.save")}</button>
            <button type="button" className="link-button" onClick={() => setAdding(null)}>{t("ss.cancel")}</button>
          </div>
        </form>
      )}

      {picked?.custom && !adding && (
        <small>
          {t("ss.savedHere", { name: picked.name })}{" "}
          <button type="button" className="link-button" onClick={() => remove(picked)}>{t("ss.remove")}</button>
        </small>
      )}
      <small>
        {(() => {
          // The sources' names are links wherever the language puts them in the sentence.
          const links: Record<string, [string, string]> = { sheet: [ROSTER_SHEET_URL, "SxS All In One Database"], list: [SERVER_LIST_URL, "Purrwikimania"] };
          return t("ss.credit", { n: ROSTER.length })
            .split(/\{(sheet|list)\}/)
            .map((part, i) =>
              i % 2 ? (
                <a key={i} href={links[part][0]} target="_blank" rel="noreferrer">
                  {links[part][1]}
                </a>
              ) : (
                part
              ),
            );
        })()}
        {SERVERS.length > ROSTER.length && ` ${tn("ss.plusManual", SERVERS.length - ROSTER.length)}`}
        {servers.length > SERVERS.length && ` ${t("ss.plusYours", { n: servers.length - SERVERS.length })}`}
      </small>
    </div>
  );
}
