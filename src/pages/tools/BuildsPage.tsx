// Community Builds: loadouts players have published for everyone, with likes, filters by class and
// tier, and a report button. Publishing happens from My loadouts on the Loadouts page.
import { askConfirm } from "../../components/Dialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import { GameArt } from "../../components/GameArt";
import { byLine, lineOf } from "../../lib/classLines";
import { buildFantomons } from "../../lib/fantomonView";
import type { Explorer } from "../../lib/explorer";
import { likePost, listPosts, reportPost, reportedPosts, reviewPost, savedReviewKey, type Post } from "../../lib/gallery";
import { decodeShort, type SavedLoadout } from "../../lib/loadout";
import { canStrip, overlay } from "../../lib/overlay";
import type { SyncDoc } from "../../lib/loadoutMerge";
import { usePersistentState } from "../../lib/storage";
import { useT } from "../../i18n";
import { formatLocale } from "../../i18n/format";
import { Loading, useExplorer } from "./shared";

export function BuildsPage() {
  const { explorer, error } = useExplorer();
  return explorer ? <Builds explorer={explorer} /> : <Loading error={error} />;
}

type Filter = { sort: "likes" | "week" | "new"; cls: string; tier: number; skill: string };
const UNNAMED = /^(?:Skill \d+|DNTB)/i;

function Builds({ explorer }: { explorer: Explorer }) {
  const { t } = useT();
  const { D } = explorer;
  const classes = useMemo(() => byLine(D.professions), [D]);
  const pets = useMemo(() => buildFantomons(explorer), [explorer]);
  const tiers = useMemo(() => [...new Set(classes.map((c) => c.rank))].sort((a, b) => a - b), [classes]);
  const [filter, setFilter] = usePersistentState<Filter>("sxs.buildsFilter", { sort: "likes", cls: "", tier: 0, skill: "" });
  const [skillText, setSkillText] = useState(filter.skill);
  /** Every technique and charm name, and the ids that carry each (a skill can have several). */
  const skillIds = useMemo(() => {
    const m = new Map<string, number[]>();
    for (const sk of Object.values(D.skills)) {
      if (UNNAMED.test(sk.name)) continue;
      m.set(sk.name, [...(m.get(sk.name) ?? []), sk.id]);
    }
    return m;
  }, [D]);
  const skillNames = useMemo(() => [...skillIds.keys()].sort((a, b) => a.localeCompare(b)), [skillIds]);
  const setSkill = (name: string) => {
    setSkillText(name);
    setFilter((f) => ({ ...f, skill: name }));
    if (name) window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const [saved, setSaved] = usePersistentState<SyncDoc<SavedLoadout>>("sxs.loadouts", { items: [], deleted: {} });
  const [posts, setPosts] = useState<Post[]>([]);
  const [more, setMore] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "offline">("loading");
  const [toast, setToast] = useState("");
  const mine = useMemo(() => new Set(saved.items.map((s) => s.post?.id).filter(Boolean)), [saved.items]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 2200);
    return () => clearTimeout(id);
  }, [toast]);

  const wanted = useMemo(
    () => (filter.cls ? [filter.cls] : filter.tier ? classes.filter((c) => c.rank === filter.tier).map((c) => c.code) : []),
    [filter.cls, filter.tier, classes],
  );
  const load = useCallback(
    async (offset: number) => {
      setState("loading");
      const r = await listPosts(filter.sort, wanted, (filter.skill && skillIds.get(filter.skill)) || [], offset);
      if (!r.ok) return setState("offline");
      setPosts((p) => (offset ? [...p, ...r.data.posts.filter((x) => !p.some((y) => y.id === x.id))] : r.data.posts));
      setMore(r.data.more);
      setState("ready");
    },
    [filter.sort, filter.skill, wanted, skillIds],
  );
  useEffect(() => {
    void load(0);
  }, [load]);

  const like = async (p: Post) => {
    const on = !p.liked;
    setPosts((ps) => ps.map((x) => (x.id === p.id ? { ...x, liked: on, likes: x.likes + (on ? 1 : -1) } : x)));
    const r = await likePost(p.id, on);
    setPosts((ps) => ps.map((x) => (x.id === p.id ? (r.ok ? { ...x, likes: r.data.likes } : { ...x, liked: p.liked, likes: p.likes }) : x)));
    if (!r.ok) setToast(t("cb.offline"));
  };
  const report = async (p: Post) => {
    if (!(await askConfirm(t("cb.reportConfirm")))) return;
    const r = await reportPost(p.id);
    setToast(r.ok ? t("cb.reported") : t("cb.offline"));
  };
  const saveToMine = (p: Post) => {
    const l = decodeShort(p.code);
    if (!l) return;
    const item: SavedLoadout = { ...l, id: Date.now().toString(36), savedAt: Date.now() };
    setSaved((s) => ({ ...s, items: [item, ...s.items] }));
    setToast(t("lo.savedMy"));
  };

  const date = (ms: number) => new Date(ms).toLocaleDateString(formatLocale(), { month: "short", day: "numeric", year: "numeric" });

  return (
    <div className="tool builds">
      <section className="card cb-head">
        <p className="hint">{t("cb.intro")}</p>
        <div className="cb-filters">
          <div className="segmented" role="group" aria-label={t("lo.sortBy")}>
            {(["likes", "week", "new"] as const).map((k) => (
              <button key={k} type="button" aria-pressed={filter.sort === k} onClick={() => setFilter((f) => ({ ...f, sort: k }))}>
                {t(k === "likes" ? "cb.sortLikes" : k === "week" ? "cb.sortWeek" : "cb.sortNew")}
              </button>
            ))}
          </div>
          <select value={filter.tier} onChange={(e) => setFilter((f) => ({ ...f, tier: Number(e.target.value), cls: "" }))} aria-label={t("lo.sort.tier")}>
            <option value={0}>{t("cb.allTiers")}</option>
            {tiers.map((n) => (
              <option key={n} value={n}>
                {t("lo.tierN", { n })}
              </option>
            ))}
          </select>
          <select value={filter.cls} onChange={(e) => setFilter((f) => ({ ...f, cls: e.target.value }))} aria-label={t("lo.class")}>
            <option value="">{t("cb.allClasses")}</option>
            {classes
              .filter((c) => !filter.tier || c.rank === filter.tier)
              .map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} · {lineOf(c).name}
                </option>
              ))}
          </select>
          <input
            type="search"
            className="cb-skill"
            list="cb-skill-names"
            value={skillText}
            placeholder={t("cb.skillPh")}
            aria-label={t("cb.skillPh")}
            onChange={(e) => {
              const v = e.target.value;
              setSkillText(v);
              // Search once a whole skill name is picked or typed; clearing the box clears the filter.
              const name = skillNames.find((n) => n.toLowerCase() === v.trim().toLowerCase());
              if (name) setSkill(name);
              else if (!v.trim()) setSkill("");
            }}
          />
          <datalist id="cb-skill-names">
            {skillNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </div>
      </section>

      {filter.skill && (
        <p className="cb-chip">
          {t("cb.using", { skill: filter.skill })}
          <button type="button" className="link-button" onClick={() => setSkill("")} aria-label={t("cb.clearSkill")}>
            ✕
          </button>
        </p>
      )}
      {posts.length ? (
        <ul className="cb-list">
          {posts.map((p) => {
            const l = decodeShort(p.code);
            if (!l) return null;
            const c = classes.find((x) => x.code === p.cls);
            const pet = l.pet ? pets.find((x) => x.id === l.pet) : undefined;
            const own = mine.has(p.id);
            return (
              <li key={p.id} className="card cb-post">
                <div className="cb-top">
                  {c && <GameArt path={`classes/${c.badge}.webp`} name={c.name} alt="" className="lo-badge small" />}
                  <div className="cb-title">
                    <b>{l.title}</b>
                    <small>
                      {p.author ? t("cb.by", { name: p.author }) : t("cb.anon")} · {c?.name ?? p.cls}
                      {c ? ` · ${t("lo.tierN", { n: c.rank })}` : ""} · {date(p.created)}
                    </small>
                  </div>
                  <button type="button" className={`cb-like${p.liked ? " on" : ""}`} onClick={() => like(p)} aria-pressed={!!p.liked} aria-label={t("cb.like")}>
                    <span aria-hidden>{p.liked ? "♥" : "♡"}</span> {p.likes}
                  </button>
                </div>
                <div className="cb-slots">
                  {[...l.skills, ...l.charms].map((id, i) => {
                    const s = id ? D.skills[String(id)] : undefined;
                    return (
                      <span key={i} className={i === 4 ? "cb-slot gap" : "cb-slot"}>
                        {id && s ? (
                          <button type="button" title={t("cb.findSkill", { skill: s.name })} aria-label={t("cb.findSkill", { skill: s.name })} onClick={() => setSkill(s.name)}>
                            <GameArt path={`skills/skill_${id}.webp`} name={s.name} alt="" />
                          </button>
                        ) : (
                          <i />
                        )}
                      </span>
                    );
                  })}
                  {pet && (
                    <span className="cb-slot gap" title={pet.name}>
                      <GameArt path={pet.baby} name={pet.name} alt={pet.name} />
                    </span>
                  )}
                </div>
                {l.notes.trim() && <p className="cb-notes">{l.notes.trim()}</p>}
                <div className="cb-actions">
                  {overlay() && canStrip() && (
                    <a className="spin-button small" href={`/l/${p.code}?follow=1`}>
                      {t("fa.start")}
                    </a>
                  )}
                  <a className="lo-btn small" href={`/l/${p.code}`}>
                    {t("cb.open")}
                  </a>
                  <button type="button" className="lo-btn small" onClick={() => saveToMine(p)}>
                    {t("cb.save")}
                  </button>
                  {own ? (
                    <span className="cb-own">{t("cb.yours")}</span>
                  ) : (
                    <button type="button" className="link-button cb-report" onClick={() => report(p)}>
                      {t("cb.report")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : state === "ready" ? (
        <p className="card hint">{wanted.length || filter.skill ? t("cb.noneFilter") : t("cb.none")}</p>
      ) : null}
      {state === "loading" && <p className="hint cb-status">{t("cb.loading")}</p>}
      {state === "offline" && <p className="error cb-status">{t("cb.offline")}</p>}
      {more && state === "ready" && (
        <div className="cb-more">
          <button type="button" className="lo-btn" onClick={() => load(posts.length)}>
            {t("cb.more")}
          </button>
        </div>
      )}
      {toast && (
        <p className="lo-toast" role="status">
          {toast}
        </p>
      )}
      {new URLSearchParams(window.location.search).has("review") && <Review />}
    </div>
  );
}

/** Reported builds, for the site's owner: keep one (it shows again) or delete it. */
function Review() {
  // Kept on this device once it works, so publishing here skips the daily limit.
  const [key, setKey] = useState(savedReviewKey);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [error, setError] = useState("");
  const load = async () => {
    const r = await reportedPosts(key);
    if (!r.ok) return setError(r.error);
    try {
      localStorage.setItem("sxs.reviewKey", key);
    } catch {
      /* storage blocked */
    }
    setError("");
    setPosts(r.data.posts);
  };
  const act = async (id: string, keep: boolean) => {
    const r = await reviewPost(key, id, keep);
    if (r.ok) setPosts((p) => p?.filter((x) => x.id !== id) ?? null);
    else setError(r.error);
  };
  return (
    <section className="card cb-review">
      <h2 className="subhead">Reported builds</h2>
      <div className="cb-filters">
        <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Review key" autoComplete="off" />
        <button type="button" className="lo-btn" onClick={load} disabled={!key}>
          Load
        </button>
      </div>
      {savedReviewKey() && (
        <p className="hint">
          The key is saved on this device, so publishing here has no daily limit.{" "}
          <button
            type="button"
            className="link-button"
            onClick={() => {
              localStorage.removeItem("sxs.reviewKey");
              setKey("");
              setPosts(null);
            }}
          >
            Forget it
          </button>
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {posts && !posts.length && <p className="hint">Nothing reported.</p>}
      <ul className="cb-review-list">
        {posts?.map((p) => {
          const l = decodeShort(p.code);
          return (
            <li key={p.id}>
              <b>{l?.title}</b> · {p.author || "anonymous"} · {p.reports} reports
              {l?.notes && <p>{l.notes}</p>}
              <button type="button" className="lo-btn small" onClick={() => act(p.id, true)}>
                Keep
              </button>{" "}
              <button type="button" className="link-button" onClick={() => act(p.id, false)}>
                Delete
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
