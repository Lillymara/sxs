// "Copy for Discord": the plan as a short message, in Discord's markdown.
import type { PlannerResult } from "../../lib/planner/plan";
import { SITE_URL } from "../../data/site";
import { REALM_MATERIALS } from "../../lib/planner/plan";
import type { PlannerForm, SlotForm } from "./form";
import type { useT } from "../../i18n";
import { fixed } from "../../i18n/format";

type T = ReturnType<typeof useT>["t"];
const SITE = SITE_URL;

/** "125–126" or "140" from a list of slot levels. */
function range(levels: number[], plus: boolean): string {
  const p = plus ? "+" : "";
  if (!levels.length) return "?";
  const lo = Math.min(...levels), hi = Math.max(...levels);
  return lo === hi ? `${p}${lo}` : `${p}${lo}–${hi}`;
}

const num = (v: string) => Number(v.replace(/^\+/, ""));
function system(label: string, rows: SlotForm[], floor: number, plus: boolean): string | null {
  const now = rows.map((r) => Math.max(floor, num(r.current) || floor));
  const plan = rows.map((r, i) => (r.planned.trim() === "" ? now[i] : Math.max(now[i], num(r.planned) || now[i])));
  const a = range(now, plus), b = range(plan, plus);
  return a === b ? `${label} ${a}` : `${label} ${a} → ${b}`;
}

/** The message in the chosen language. Material names stay English: they're the game's own words. */
export function shareText(result: PlannerResult, form: PlannerForm, level: string, t: T, locale: string): string {
  const fmt = (x: number) => Math.round(x).toLocaleString(locale);
  const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 2 });
  const { score, rule, character } = result;
  const lines: string[] = [];
  lines.push(`**${t("sh.title", { season: rule.season })}**`);
  if (character.ok) lines.push(t("sh.level", { now: level, end: fixed(character.decimalLevel, 1) }));
  const goal = score.goal > 0
    ? ` · ${t("sh.goal", { n: fmt(score.goal) })} ${score.difference >= 0 ? "✅" : t("sh.goalShort", { n: fmt(-score.difference) })}`
    : "";
  lines.push(t("sh.stars", { now: fmt(score.projectedTotal - score.earned), total: fmt(score.projectedTotal), earned: fmt(score.earned) }) + goal);
  const systems = [
    system(t("sh.gear"), form.gear, rule.floor, false),
    system(t("sh.skills"), form.skills, rule.floor, false),
    system(t("sh.fantomons"), form.fantomons, rule.floor, false),
    system(t("sh.relics"), form.relics, rule.relicFloor, true),
  ].filter(Boolean);
  lines.push(t("sh.levels", { list: systems.join(" · ") }));
  const split = REALM_MATERIALS.map((k) => Number(form.refreshes[k]) || 0);
  if (split.some((n) => n > 0)) lines.push(t("sh.realms", { split: split.join("/"), dawnium: fmt(result.dawniumPerDay) }));
  const short = result.materials.filter((m) => m.balance < -0.5).map((m) => `${m.label.replace(" (White eq.)", "")} −${compact.format(Math.round(-m.balance))}`);
  lines.push(short.length ? t("sh.stillShort", { list: short.join(", ") }) : t("sh.enough"));
  lines.push(`<${SITE}>`);
  return lines.join("\n");
}
