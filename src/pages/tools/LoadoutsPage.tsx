// Loadouts: pick a class, 4 skills in cast order, 4 charms and a Fantomon, then share the build as a link.
// The link carries the whole build (src/lib/loadout.ts); My loadouts can sync between devices and be
// published to Community Builds (src/lib/gallery.ts).
import { askConfirm, askText } from "../../components/Dialog";
import { useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { ClassSelect } from "../../components/ClassSelect";
import { GameArt } from "../../components/GameArt";
import { FollowAlong, type FollowStep } from "./FollowAlong";
import { canStrip, GOOGLE_READER_KEY, overlay } from "../../lib/overlay";
import { readGameScreen } from "../../lib/gameShot";
import type { ScreenRead } from "../../lib/screens/read";
import { classFit, slotsForClass } from "../../lib/screens/skills";
import { warmReadersSoon } from "../../lib/screens/warm";
import { Icon } from "../../components/Icon";
import { GRADE_RANKS, gradeOfRank, rowText, type Explorer } from "../../lib/explorer";
import { buildFantomons } from "../../lib/fantomonView";
import { drawLoadout } from "../../lib/loadoutImage";
import type { Profession, SkillInfo } from "../../lib/gamedata";
import {
  MAX_RANK,
  NOTES_MAX,
  SKILL_SLOTS,
  TITLE_MAX,
  decodeLoadout,
  decodeShort,
  emptyLoadout,
  encodeShort,
  isEmpty,
  type Loadout,
  type SavedLoadout,
} from "../../lib/loadout";
import { usePersistentState } from "../../lib/storage";
import { lineOf } from "../../lib/classLines";
import type { SyncDoc } from "../../lib/loadoutMerge";
import { LoadoutSync, useLoadoutSync } from "./LoadoutSync";
import { publish as publishPost, unpublish, updatePost } from "../../lib/gallery";
import { copyLater, shortLink } from "../../lib/shortLink";
import { AUTHOR_MAX, textProblem } from "../../lib/publicText";
import { GlossaryText, Loading, useExplorer } from "./shared";
import { rich, useT } from "../../i18n";
import { formatLocale } from "../../i18n/format";

type Slot = { kind: "skills" | "charms"; i: number } | { kind: "pet" };
const UNNAMED = /^(?:Skill \d+|DNTB)/i;

export function LoadoutsPage() {
  const { explorer, error } = useExplorer();
  return explorer ? <Loadouts explorer={explorer} /> : <Loading error={error} />;
}

function Loadouts({ explorer }: { explorer: Explorer }) {
  const { t, tn } = useT();
  const { D } = explorer;
  const classes = D.professions;
  const pets = useMemo(() => buildFantomons(explorer), [explorer]);
  const [draft, setDraft] = usePersistentState<Loadout>("sxs.loadoutDraft", emptyLoadout(classes[0].code));
  // `deleted` remembers when each loadout was deleted, so the deletion syncs to your other devices.
  const [saved, setSaved] = usePersistentState<SyncDoc<SavedLoadout>>("sxs.loadouts", { items: [], deleted: {} });
  const sync = useLoadoutSync(saved, setSaved);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [slot, setSlot] = useState<Slot>({ kind: "skills", i: 0 });
  const [query, setQuery] = useState("");
  const [toast, setToast] = useState("");
  const [opened, setOpened] = useState(false);
  const [nameNeeded, setNameNeeded] = useState(false);
  const [following, setFollowing] = useState(false);
  const [reading, setReading] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => warmReadersSoon(), []);
  /** Whether "Read the game screen" may use Android's text reader (Google's ML Kit) in SxS Overlay 0.4.4+. */
  const [googleReader, setGoogleReader] = usePersistentState<{ on: boolean }>(GOOGLE_READER_KEY, { on: true });
  /** Your level and combat rank: the fixed part of skill numbers grows with both. Kept per browser. */
  const [sortPref, setSortPref] = usePersistentState<{ by: "newest" | "folder" | "class" | "tier" }>("sxs.loadoutSort", { by: "newest" });
  const sortBy = sortPref.by;
  const setSortBy = (by: typeof sortBy) => setSortPref({ by });
  const [calc, setCalc] = usePersistentState<{ level: number; combatRank: string }>("sxs.loadoutCalc", { level: 120, combatRank: "Silver3" });

  // A shared link (?b=…) opens straight into the builder.
  useEffect(() => {
    const short = /^\/l\/([A-Za-z0-9_-]+)/.exec(window.location.pathname)?.[1];
    const code = new URLSearchParams(window.location.search).get("b");
    if (!short && !code) return;
    const l = short ? decodeShort(short) : decodeLoadout(code!);
    if (l) {
      setDraft(clean(l, classes, D.skills));
      setEditingId(null);
      setOpened(true);
      // "Follow along in game" from Community Builds: start straight away (in the app).
      if (new URLSearchParams(window.location.search).has("follow") && overlay() && canStrip()) setFollowing(true);
    }
    history.replaceState(null, "", "/loadouts");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  const cls = classes.find((c) => c.code === draft.cls) ?? classes[0];
  const className = (code: string) => classes.find((c) => c.code === code)?.name ?? code;
  const skill = (id: number | null) => (id ? D.skills[String(id)] : undefined);
  const pet = pets.find((p) => p.id === draft.pet);

  const used = new Set([...draft.skills, ...draft.charms].filter(Boolean) as number[]);
  const pickKind = slot.kind === "charms" ? "charm" : "active";
  const q = query.trim().toLowerCase();
  const options =
    slot.kind === "pet"
      ? []
      : cls.skills
          .map((id) => D.skills[String(id)])
          .filter((s): s is SkillInfo => !!s && s.type === pickKind && !UNNAMED.test(s.name))
          .filter((s) => !q || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q));
  // Group the options by the class in the chain they come from, newest class first.
  const groups = [...cls.chain].reverse().map((code) => ({ code, items: options.filter((s) => (cls.source?.[s.id] ?? cls.code) === code) })).filter((g) => g.items.length);
  const focused = slot.kind === "pet" ? undefined : skill(draft[slot.kind][slot.i]);

  const edit = (patch: Partial<Loadout>) => setDraft((d) => ({ ...d, ...patch }));

  /** A skill's rank in this build: what's been set, or the rank it starts at. */
  const baseRank = (s: SkillInfo) => Math.max(1, +s.rank || 1);
  const rankOf = (s: SkillInfo) => draft.ranks?.[String(s.id)] ?? baseRank(s);
  const setRank = (s: SkillInfo, rank: number) =>
    setDraft((d) => {
      const ranks = { ...(d.ranks ?? {}) };
      if (rank <= baseRank(s)) delete ranks[String(s.id)];
      else ranks[String(s.id)] = rank;
      return { ...d, ranks };
    });
  const gradeName = (raw: string) => explorer.grade(raw).name;

  /** Puts a skill in the open slot (moving it if it's already elsewhere), then opens the next empty slot. */
  const place = (id: number) => {
    if (slot.kind === "pet") return;
    const kind = slot.kind;
    const list = draft[kind].map((x) => (x === id ? null : x));
    list[slot.i] = id;
    edit({ [kind]: list });
    const nextEmpty = list.findIndex((x) => !x);
    if (nextEmpty >= 0) setSlot({ kind, i: nextEmpty });
    else if (kind === "skills" && draft.charms.some((x) => !x)) setSlot({ kind: "charms", i: draft.charms.findIndex((x) => !x) });
  };
  const clearSlot = (s: Slot) => {
    if (s.kind === "pet") edit({ pet: null });
    else edit({ [s.kind]: draft[s.kind].map((x, j) => (j === s.i ? null : x)) });
  };
  /** Moves a skill one place earlier or later in the cast order. */
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= SKILL_SLOTS) return;
    const list = [...draft.skills];
    [list[i], list[j]] = [list[j], list[i]];
    edit({ skills: list });
    setSlot({ kind: "skills", i: j });
  };

  // ---- Drag and drop: drag a skill or Fantomon from the list (or a slot) onto a slot. Mouse drags start
  // on movement; touch drags start after a short press so the list still scrolls. ----
  type Payload = { type: "active" | "charm" | "pet"; id: number; from?: Slot };
  const drag = useRef<{ p: Payload; x: number; y: number; on: boolean; timer?: number; ghost?: HTMLElement; art?: string } | null>(null);
  const suppressClick = useRef(false);
  const [dragType, setDragType] = useState<Payload["type"] | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  // Window listeners must stay the same functions between renders, so they call through a ref.
  const H = useRef({ move: (_: PointerEvent) => {}, up: (_: PointerEvent) => {}, cancel: () => {}, touch: (_: TouchEvent) => {} });
  const L = useMemo(
    () => ({ move: (e: PointerEvent) => H.current.move(e), up: (e: PointerEvent) => H.current.up(e), cancel: () => H.current.cancel(), touch: (e: TouchEvent) => H.current.touch(e) }),
    [],
  );
  const slotKey = (s: Slot) => (s.kind === "pet" ? "pet" : `${s.kind}-${s.i}`);
  const accepts = (s: Slot, t: Payload["type"]) => (s.kind === "pet" ? t === "pet" : (s.kind === "skills" ? "active" : "charm") === t);
  const targetAt = (x: number, y: number): Slot | null => {
    const k = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>("[data-slot]")?.dataset.slot;
    if (!k) return null;
    if (k === "pet") return { kind: "pet" };
    const [kind, i] = k.split("-");
    return { kind: kind as "skills" | "charms", i: +i };
  };
  const drop = (p: Payload, to: Slot) => {
    if (!accepts(to, p.type)) return;
    if (to.kind === "pet") {
      edit({ pet: p.id });
      setSlot(to);
      return;
    }
    const d = draftRef.current;
    const list = [...d[to.kind]];
    const from = p.from && p.from.kind === to.kind ? p.from.i : list.indexOf(p.id);
    const prev = list[to.i];
    if (from >= 0) list[from] = from === to.i ? p.id : prev; // swap with what was there
    list[to.i] = p.id;
    edit({ [to.kind]: list });
    setSlot(to);
  };
  const endDrag = () => {
    const d = drag.current;
    if (d?.timer) clearTimeout(d.timer);
    d?.ghost?.remove();
    drag.current = null;
    setDragType(null);
    setOver(null);
    window.removeEventListener("pointermove", L.move);
    window.removeEventListener("pointerup", L.up);
    window.removeEventListener("pointercancel", L.cancel);
    window.removeEventListener("touchmove", L.touch);
  };
  const blockScroll = (e: TouchEvent) => drag.current?.on && e.preventDefault();
  const begin = () => {
    const d = drag.current;
    if (!d || d.on) return;
    d.on = true;
    suppressClick.current = true;
    navigator.vibrate?.(15);
    const g = document.createElement("div");
    g.className = "lo-ghost";
    if (d.art) g.innerHTML = `<img src="${d.art}" alt="">`;
    g.style.left = `${d.x}px`;
    g.style.top = `${d.y}px`;
    document.body.appendChild(g);
    d.ghost = g;
    setDragType(d.p.type);
  };
  function onMove(e: PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const far = Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8;
    if (!d.on) {
      if (!far) return;
      if (e.pointerType === "mouse") begin();
      else return endDrag(); // a touch that moved before the press finished is a scroll
    }
    d.ghost!.style.left = `${e.clientX}px`;
    d.ghost!.style.top = `${e.clientY}px`;
    const t = targetAt(e.clientX, e.clientY);
    setOver(t && accepts(t, d.p.type) ? slotKey(t) : null);
  }
  function onUp(e: PointerEvent) {
    const d = drag.current;
    if (d?.on) {
      const t = targetAt(e.clientX, e.clientY);
      if (t) drop(d.p, t);
      setTimeout(() => (suppressClick.current = false), 0);
    }
    endDrag();
  }
  H.current = { move: onMove, up: onUp, cancel: endDrag, touch: blockScroll };
  const dragProps = (p: Payload, art?: string) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.button !== 0) return;
      endDrag();
      drag.current = { p, x: e.clientX, y: e.clientY, on: false, art: art ? `${import.meta.env.BASE_URL}art/${art}` : undefined };
      if (e.pointerType !== "mouse") drag.current.timer = window.setTimeout(begin, 260);
      window.addEventListener("pointermove", L.move);
      window.addEventListener("pointerup", L.up);
      window.addEventListener("pointercancel", L.cancel);
      window.addEventListener("touchmove", L.touch, { passive: false });
    },
    onContextMenu: (e: ReactMouseEvent) => e.preventDefault(),
    onDragStart: (e: DragEvent) => e.preventDefault(),
  });
  useEffect(() => endDrag, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** Click handler that ignores the click a finished drag leaves behind. */
  const tap = (fn: () => void) => () => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    fn();
  };

  const changeClass = (code: string) => {
    const next = classes.find((c) => c.code === code);
    if (!next) return;
    const ok = new Set(next.skills);
    // Keep whatever the new class can still use.
    edit({ cls: code, skills: draft.skills.map((x) => (x && ok.has(x) ? x : null)), charms: draft.charms.map((x) => (x && ok.has(x) ? x : null)) });
  };

  /** The loadout's slots in the order to fill them in the game: techniques, charms, then the Fantomon. */
  const followSteps = (): FollowStep[] => {
    const out: FollowStep[] = [];
    draft.skills.forEach((id, i) => {
      const s = skill(id);
      if (s) out.push({ kind: "skill", id: s.id, slot: i + 1, name: s.name, art: `skills/skill_${s.id}.webp` });
    });
    draft.charms.forEach((id, i) => {
      const s = skill(id);
      if (s) out.push({ kind: "charm", id: s.id, slot: i + 1, name: s.name, art: `skills/skill_${s.id}.webp` });
    });
    if (pet) out.push({ kind: "pet", id: 0, slot: 0, name: pet.name, art: pet.baby });
    return out;
  };

  /** The share link: short once the service gives it an id (src/lib/shortLink.ts). */
  const link = () => shortLink(draft);
  /** What Share copies: any notes as a quote, then the link. Discord turns the link into a card with
   *  the build's name, skills and picture, so nothing else is needed. */
  const shareText = async () => [draft.notes.trim() ? `> ${draft.notes.trim().replace(/\n+/g, "\n> ")}` : "", await link()].filter(Boolean).join("\n");
  const share = async () => {
    const title = draft.title.trim() || t("lo.defaultName", { cls: cls.name });
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) {
        try {
          await navigator.share({ title, text: draft.notes.trim() || undefined, url: await link() });
          return;
        } catch (e) {
          // Waiting for the short link can use up the tap's permission to share: copy it instead.
          if ((e as Error)?.name !== "NotAllowedError") throw e;
        }
      }
      await copyLater(shareText());
      setToast(t("lo.copiedShare"));
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setToast(t("lo.blocked"));
    }
  };
  const picture = async () => {
    const slotOf = (id: number | null) => {
      const s = skill(id);
      if (!s) return null;
      const g = gradeOfRank(rankOf(s));
      return { name: s.name, art: `skills/skill_${s.id}.webp`, quality: g.raw, stars: g.stars };
    };
    return drawLoadout({
      title: draft.title.trim() || t("lo.defaultName", { cls: cls.name }),
      className: cls.name,
      badge: `classes/${cls.badge}.webp`,
      skills: draft.skills.map(slotOf),
      charms: draft.charms.map(slotOf),
      pet: pet ? { name: pet.name, art: pet.baby } : null,
      url: await link(),
    });
  };
  const fileName = () => `${(draft.title.trim() || `${cls.name} loadout`).replace(/[^\w-]+/g, "-").toLowerCase()}.png`;
  /** Phones: share the picture and text straight to Discord. Computers: copy the picture to paste. */
  const copyPicture = async () => {
    setToast(t("lo.drawing"));
    try {
      if (matchMedia("(pointer: coarse)").matches && navigator.canShare) {
        const file = new File([await picture()], fileName(), { type: "image/png" });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], text: await shareText() });
          setToast("");
          return;
        }
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": picture() })]);
      setToast(t("lo.picCopied"));
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return setToast("");
      downloadPicture();
    }
  };
  const downloadPicture = async () => {
    const url = URL.createObjectURL(await picture());
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setToast(t("lo.picSaved"));
  };
  const save = () => {
    if (!draft.title.trim()) {
      setNameNeeded(true);
      nameRef.current?.focus();
      nameRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const id = editingId ?? Date.now().toString(36);
    setSaved((s) => {
      // A published loadout stays published (Update in My loadouts sends the changes).
      const post = s.items.find((x) => x.id === id)?.post;
      const item: SavedLoadout = { ...draft, id, savedAt: Date.now(), ...(post ? { post } : {}) };
      return { ...s, items: [item, ...s.items.filter((x) => x.id !== id)] };
    });
    setEditingId(id);
    setOpened(false);
    setToast(editingId ? t("lo.saved") : t("lo.savedMy"));
  };
  /** A read Skill screen becomes a new loadout (the class whose skills fit it best); the pet stays to pick. */
  const fromScreen = (r: ScreenRead) => {
    if (r.kind !== "skills" || !r.skillSlots) return setToast(t("lo.notSkills"));
    const read = r.skillSlots;
    if (![...read.skills, ...read.charms].some(Boolean)) return setToast(t("lo.readNone"));
    // The class that can equip what's on screen settles icons that look alike.
    const fits = classes.map((c) => ({ c, fit: classFit(read, (id) => c.skills.includes(id)) }));
    const cls = fits.sort((a, b) => a.fit - b.fit || b.c.rank - a.c.rank)[0].c;
    const { skills, charms } = slotsForClass(read, (id) => cls.skills.includes(id));
    const ids = [...skills, ...charms].filter(Boolean);
    setDraft(clean({ ...emptyLoadout(cls.code), skills, charms }, classes, D.skills));
    setEditingId(null);
    setOpened(true);
    setSlot({ kind: "skills", i: Math.max(0, skills.findIndex((x) => !x)) });
    setToast(t("lo.readN", { n: ids.length }));
  };
  const readGame = async () => {
    setReading(true);
    try {
      fromScreen(await readGameScreen(1, { skills: true }));
    } catch {
      setToast(t("bar.failed"));
    } finally {
      setReading(false);
    }
  };
  const readFile = async (file: File) => {
    setReading(true);
    try {
      const { readScreenshot } = await import("../../lib/screens/read");
      fromScreen(await readScreenshot(file, 1));
    } catch {
      setToast(t("bar.failed"));
    } finally {
      setReading(false);
    }
  };

  const startNew = () => {
    setDraft(emptyLoadout(draft.cls));
    setEditingId(null);
    setOpened(false);
    setSlot({ kind: "skills", i: 0 });
  };
  const openSaved = (s: SavedLoadout, scroll = true) => {
    const { id, savedAt: _savedAt, ...l } = s;
    setDraft(clean(l, classes, D.skills));
    setEditingId(id);
    setOpened(false);
    if (scroll) window.scrollTo({ top: 0, behavior: "smooth" });
  };
  /** Steps through My loadouts, like the arrows beside the loadout name in the game. */
  const cycle = (by: number) => {
    const items = saved.items;
    if (!items.length) return;
    const at = items.findIndex((x) => x.id === editingId);
    openSaved(items[at < 0 ? (by > 0 ? 0 : items.length - 1) : (at + by + items.length) % items.length], false);
  };
  const rename = async (s: SavedLoadout) => {
    const name = (await askText(t("lo.namePrompt"), s.title))?.trim().slice(0, TITLE_MAX);
    if (!name) return;
    setSaved((x) => ({ ...x, items: x.items.map((it) => (it.id === s.id ? { ...it, title: name, editedAt: Date.now() } : it)) }));
    if (editingId === s.id) edit({ title: name });
  };
  // Folders nest: a loadout's folder is a path like "PvP/1v1". Folders made before anything is filed
  // in them are kept in `made`, on this device only (a folder with loadouts in it syncs with them).
  const [folderPref, setFolderPref] = usePersistentState<{ at: string; made: string[] }>("sxs.loadoutFolders", { at: "", made: [] });
  const folders = useMemo(() => {
    const all = new Set<string>();
    const add = (path?: string) => {
      for (let p = path ?? ""; p; p = parentOf(p)) all.add(p);
    };
    saved.items.forEach((x) => add(x.folder));
    folderPref.made.forEach(add);
    return [...all].sort(comparePaths);
  }, [saved.items, folderPref.made]);
  /** The folder open in the Folders view ("" is the top), if it still exists. */
  const at = folderPref.at && folders.includes(folderPref.at) ? folderPref.at : "";
  const openFolder = (path: string) => setFolderPref((f) => ({ ...f, at: path }));
  /** Changes the folder of every loadout `move` gives a new path for, so the change syncs. */
  const refile = (move: (folder: string) => string | null) =>
    setSaved((x) => ({
      ...x,
      items: x.items.map((it) => {
        const to = move(it.folder ?? "");
        if (to === null || to === (it.folder ?? "")) return it;
        const { folder: _old, ...rest } = it;
        return { ...rest, ...(to ? { folder: to } : {}), editedAt: Date.now() };
      }),
    }));
  const moveTo = (s: SavedLoadout, path: string) => {
    setSaved((x) => ({
      ...x,
      items: x.items.map((it) => {
        if (it.id !== s.id) return it;
        const { folder: _old, ...rest } = it;
        return { ...rest, ...(path ? { folder: path } : {}), editedAt: Date.now() };
      }),
    }));
    if (path && sortBy === "newest") setSortBy("folder");
  };
  /** Asks for a name and makes a folder inside `parent`. Returns its path, or "" if cancelled. */
  const newFolder = async (parent: string) => {
    const name = cleanFolderName((await askText(t("lo.newFolderPrompt"))) ?? "");
    if (!name) return "";
    const path = joinPath(parent, name);
    // An existing folder however it's capitalised.
    const found = folders.find((f) => f.toLowerCase() === path.toLowerCase()) ?? path;
    setFolderPref((f) => ({ ...f, made: f.made.includes(found) ? f.made : [...f.made, found] }));
    return found;
  };
  const renameFolder = async (path: string) => {
    const name = cleanFolderName((await askText(t("lo.renameFolderPrompt"), leafOf(path))) ?? "");
    if (!name || name === leafOf(path)) return;
    const to = joinPath(parentOf(path), name);
    const swap = (f: string) => (f === path || f.startsWith(path + SEP) ? to + f.slice(path.length) : f);
    refile((f) => (f ? swap(f) : null));
    setFolderPref((f) => ({ at: swap(f.at), made: [...new Set(f.made.map(swap))] }));
  };
  /** Deletes a folder; nothing in it is deleted: its loadouts and folders move up a level. */
  const deleteFolder = async (path: string) => {
    const parent = parentOf(path);
    if (!(await askConfirm(t("lo.deleteFolderConfirm", { name: leafOf(path), parent: parent ? leafOf(parent) : t("lo.allFolders") }), { danger: true, ok: t("dlg.delete") }))) return;
    const lift = (f: string) => (f === path ? parent : f.startsWith(path + SEP) ? joinPath(parent, f.slice(path.length + 1)) : f);
    refile((f) => (f ? lift(f) : null));
    setFolderPref((f) => ({ at: parent, made: [...new Set(f.made.map(lift).filter(Boolean))] }));
  };
  const [search, setSearch] = useState("");
  const remove = async (id: string) => {
    const post = saved.items.find((x) => x.id === id)?.post;
    if (!(await askConfirm(t(post ? "cb.deleteConfirm" : "lo.deleteConfirm"), { danger: true, ok: t("dlg.delete") }))) return;
    if (post) void unpublish(post);
    setSaved((s) => ({ items: s.items.filter((x) => x.id !== id), deleted: { ...s.deleted, [id]: Date.now() } }));
    if (editingId === id) setEditingId(null);
  };

  // Publishing to Community Builds.
  const [publishing, setPublishing] = useState<string | null>(null);
  const [author, setAuthor] = usePersistentState<{ name: string }>("sxs.author", { name: "" });
  const [pubError, setPubError] = useState("");
  const [pubBusy, setPubBusy] = useState(false);
  const setPost = (id: string, post: SavedLoadout["post"]) =>
    setSaved((x) => ({ ...x, items: x.items.map((it) => (it.id === id ? { ...it, post, editedAt: Date.now() } : it)) }));
  const pubErrorText = (e: string) =>
    t(e === "words" || e === "link" ? "cb.err.words" : e === "limit" ? "cb.err.limit" : e === "duplicate" ? "cb.err.duplicate" : e === "empty" ? "cb.err.empty" : e === "untitled" ? "cb.err.untitled" : "cb.offline");
  const sendPost = async (s: SavedLoadout) => {
    const problem = [s.title, s.notes, author.name].map(textProblem).find(Boolean);
    if (problem) return setPubError(pubErrorText(problem));
    if (!s.title.trim()) return setPubError(pubErrorText("untitled"));
    setPubBusy(true);
    setPubError("");
    const code = encodeShort(s);
    const r = s.post ? await updatePost(s.post, code, author.name) : await publishPost(code, author.name);
    setPubBusy(false);
    if (!r.ok) return setPubError(pubErrorText(r.error));
    setPost(s.id, r.ref);
    setPublishing(null);
    setToast(t(s.post ? "cb.updated" : "cb.published"));
  };
  const takeDown = async (s: SavedLoadout) => {
    if (!s.post || !(await askConfirm(t("cb.unpublishConfirm"), { danger: true }))) return;
    setPubBusy(true);
    const ok = await unpublish(s.post);
    setPubBusy(false);
    if (!ok) return setPubError(t("cb.offline"));
    setPost(s.id, undefined);
    setPublishing(null);
    setToast(t("cb.unpublished"));
  };
  const publishPanel = (s: SavedLoadout) => {
    const changed = !!s.post && s.post.code !== encodeShort(s);
    return (
      <div className="lo-publish">
        {s.post ? (
          <p className="hint">{changed ? t("cb.changed") : t("cb.isPublished")}</p>
        ) : (
          <p className="hint">{t("cb.publishHint")}</p>
        )}
        <label className="lo-publish-name">
          <span>{t("cb.author")}</span>
          <input value={author.name} maxLength={AUTHOR_MAX} onChange={(e) => setAuthor({ name: e.target.value })} placeholder={t("cb.authorPh")} autoComplete="off" />
        </label>
        <div className="lo-publish-actions">
          {(!s.post || changed || author.name.trim() !== (s.post.author ?? "").trim()) && (
            <button type="button" className="spin-button" onClick={() => sendPost(s)} disabled={pubBusy}>
              {t(s.post ? "cb.update" : "cb.publish")}
            </button>
          )}
          {s.post && (
            <button type="button" className="lo-btn" onClick={() => takeDown(s)} disabled={pubBusy}>
              {t("cb.unpublish")}
            </button>
          )}
          <a className="link-button" href="/builds">
            {t("cb.see")}
          </a>
          <button type="button" className="link-button" onClick={() => setPublishing(null)}>
            {t("cb.cancel")}
          </button>
        </div>
        {pubError && <p className="error">{pubError}</p>}
      </div>
    );
  };

  /** Grade, stars and the numbers they give, for the skill in the open slot. */
  const rankPanel = (s: SkillInfo) => {
    const rank = rankOf(s);
    const { raw, stars } = gradeOfRank(rank);
    const [lo, hi] = GRADE_RANKS[raw];
    const grades = Object.entries(GRADE_RANKS).filter(([, [, top]]) => top >= baseRank(s));
    const d = explorer.detail(s.id, raw, stars, calc.level, calc.combatRank, rank);
    return (
      <div className={`lo-rank q-${raw}`}>
        <div className="q-stepper" role="radiogroup" aria-label={t("lo.grade")}>
          {grades.map(([g, [a]]) => (
            <button
              key={g}
              type="button"
              role="radio"
              aria-checked={g === raw}
              className={`q-${g}`}
              onClick={() => setRank(s, Math.max(baseRank(s), Math.min(GRADE_RANKS[g][1], a + stars)))}
            >
              {gradeName(g)}
            </button>
          ))}
        </div>
        {hi > lo && (
          <div className="lo-stars" role="radiogroup" aria-label={t("lo.stars")}>
            {Array.from({ length: hi - lo }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={n === stars}
                aria-label={tn("lo.starN", n)}
                className={n <= stars ? "lit" : undefined}
                onClick={() => setRank(s, Math.max(baseRank(s), lo + (n === stars ? n - 1 : n)))}
              >
                ★
              </button>
            ))}
            <span className="lo-stars-label">
              {gradeName(raw)} {stars}★
            </span>
          </div>
        )}
        {d.rows.length > 0 ? (
          <dl className="fm-lines">
            {d.rows.map((r, i) => (
              <div key={i}>
                <dt>{r.label}</dt>
                <dd>{rowText(r)}</dd>
              </div>
            ))}
            {d.cd ? (
              <div>
                <dt>{t("lo.cooldown")}</dt>
                <dd>{tn("lo.turns", d.cd)}</dd>
              </div>
            ) : null}
          </dl>
        ) : (
          <p className="hint">{t("lo.noNumbers")}</p>
        )}
        <div className="lo-calc">
          <label>
            {t("lo.yourLevel")}
            <input
              type="number"
              min={1}
              max={430}
              value={calc.level}
              onChange={(e) => setCalc((c) => ({ ...c, level: Math.max(1, Math.min(430, Math.round(+e.target.value) || 1)) }))}
            />
          </label>
          <label>
            {t("lo.combatRank")}
            <select value={calc.combatRank} onChange={(e) => setCalc((c) => ({ ...c, combatRank: e.target.value }))}>
              {explorer.C.combatRanks.map((r) => (
                <option key={r.raw} value={r.raw}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <small>{t("lo.fixedHint")}</small>
        </div>
      </div>
    );
  };

  const slotButton = (s: Slot, label: string, n?: number) => {
    const id = s.kind === "pet" ? null : draft[s.kind][s.i];
    const info = skill(id);
    const on = slot.kind === s.kind && (s.kind === "pet" || (slot.kind !== "pet" && slot.i === s.i));
    const filled = s.kind === "pet" ? !!pet : !!info;
    const can = dragType !== null && accepts(s, dragType);
    const drags =
      s.kind === "pet"
        ? pet && dragProps({ type: "pet", id: pet.id, from: s }, pet.baby)
        : info && dragProps({ type: info.type, id: info.id, from: s }, `skills/skill_${info.id}.webp`);
    return (
      <button
        type="button"
        data-slot={slotKey(s)}
        className={`lo-slot ${s.kind}${on ? " on" : ""}${filled ? " filled" : ""}${can ? " can-drop" : ""}${over === slotKey(s) ? " over" : ""}`}
        aria-pressed={on}
        aria-label={`${label}: ${s.kind === "pet" ? pet?.name ?? t("lo.empty") : info?.name ?? t("lo.empty")}`}
        {...(drags || {})}
        onClick={tap(() => {
          setSlot(s);
          // On one-column screens the picker sits below the card: bring it into view.
          const picker = document.querySelector<HTMLElement>(".lo-picker");
          if (picker && picker.getBoundingClientRect().top > window.innerHeight * 0.6) picker.scrollIntoView({ behavior: "smooth", block: "start" });
        })}
      >
        <span className="lo-slot-art">
          {s.kind === "pet" ? (
            pet ? <GameArt path={pet.baby} name={pet.name} alt="" /> : <span className="lo-plus">+</span>
          ) : info ? (
            <span className={`lo-ring q-${gradeOfRank(rankOf(info)).raw}`}>
              <GameArt path={`skills/skill_${info.id}.webp`} name={info.name} alt="" />
              {gradeOfRank(rankOf(info)).stars > 0 && <b className="lo-stars-tag">{gradeOfRank(rankOf(info)).stars}★</b>}
            </span>
          ) : (
            <span className="lo-plus">+</span>
          )}
          {n !== undefined && <b className="lo-num">{n}</b>}
        </span>
        <span className="lo-slot-name">{s.kind === "pet" ? pet?.name ?? t("lo.fantomon") : info?.name ?? label}</span>
      </button>
    );
  };

  const savedRow = (s: SavedLoadout) => {
    const c = classes.find((x) => x.code === s.cls);
    return (
                <li key={s.id} className={s.id === editingId ? "on" : undefined}>
                  <button type="button" className="lo-saved-open" onClick={() => openSaved(s)}>
                    {c && <GameArt path={`classes/${c.badge}.webp`} name={c.name} alt="" className="lo-badge small" />}
                    <span className="lo-saved-text">
                      <b>{s.title.trim() || t("lo.defaultName", { cls: c?.name ?? s.cls })}</b>
                      <small>
                        {c?.name ?? s.cls} · {new Date(s.savedAt).toLocaleDateString(formatLocale(), { month: "short", day: "numeric" })}
                        {s.folder && (sortBy !== "folder" || search.trim()) ? ` · 📁 ${s.folder.split(SEP).join(" › ")}` : ""}
                      </small>
                    </span>
                    <span className="lo-mini">
                      {[...s.skills, ...s.charms].map((id, i) =>
                        id ? <GameArt key={i} path={`skills/skill_${id}.webp`} name="" alt="" /> : <i key={i} />,
                      )}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="lo-btn small"
                    onClick={async () => {
                      try {
                        await copyLater(shortLink(s));
                        setToast(t("lo.linkCopied"));
                      } catch {
                        /* blocked */
                      }
                    }}
                  >
                    {t("lo.copyLink")}
                  </button>
                  <button
                    type="button"
                    className={`lo-btn small${s.post ? " published" : ""}`}
                    onClick={() => {
                      setPubError("");
                      setPublishing(publishing === s.id ? null : s.id);
                    }}
                    aria-expanded={publishing === s.id}
                  >
                    {s.post ? t("cb.publishedBtn") : t("cb.publish")}
                  </button>
                  {/* The browser's own list, so picking a folder is one tap on a phone. */}
                  <label className="lo-btn small lo-move">
                    <span>{s.folder ? `📁 ${leafOf(s.folder)}` : t("lo.folder")}</span>
                    <select
                      value={s.folder ?? ""}
                      aria-label={t("lo.moveTo")}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v !== NEW_FOLDER) return moveTo(s, v);
                        void newFolder(sortBy === "folder" ? at : "").then((made) => made && moveTo(s, made));
                      }}
                    >
                      <option value="">{t("lo.noFolder")}</option>
                      {folders.map((f) => (
                        <option key={f} value={f}>
                          {"\u00a0\u00a0\u00a0".repeat(f.split(SEP).length - 1) + leafOf(f)}
                        </option>
                      ))}
                      <option value={NEW_FOLDER}>＋ {t("lo.newFolder")}…</option>
                    </select>
                  </label>
                  <button type="button" className="lo-btn small" onClick={() => rename(s)}>
                    {t("lo.rename")}
                  </button>
                  <button type="button" className="link-button" onClick={() => remove(s.id)}>
                    {t("lo.delete")}
                  </button>
                  {publishing === s.id && publishPanel(s)}
                </li>
    );
  };
  /** The Folders view's top: where you are, the folders inside it, and folder buttons. */
  const folderView = () => {
    const inside = folders.filter((f) => parentOf(f) === at);
    const countIn = (path: string) => saved.items.filter((x) => x.folder === path || x.folder?.startsWith(path + SEP)).length;
    const parts = at ? at.split(SEP) : [];
    const here = saved.items.filter((x) => (x.folder ?? "") === at).length;
    return (
      <div className="lo-folders">
        <nav className="lo-crumbs" aria-label={t("lo.folderPath")}>
          <button type="button" aria-current={!at ? "page" : undefined} onClick={() => openFolder("")}>
            📁 {t("lo.allFolders")}
          </button>
          {parts.map((name, i) => {
            const path = parts.slice(0, i + 1).join(SEP);
            return (
              <span key={path}>
                <i aria-hidden>›</i>
                <button type="button" aria-current={path === at ? "page" : undefined} onClick={() => openFolder(path)}>
                  {name}
                </button>
              </span>
            );
          })}
        </nav>
        {inside.length > 0 && (
          <ul className="lo-folder-list">
            {inside.map((f) => (
              <li key={f}>
                <button type="button" onClick={() => openFolder(f)}>
                  <span aria-hidden>📁</span>
                  <b>{leafOf(f)}</b>
                  <small>{countIn(f)}</small>
                  <i aria-hidden>›</i>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="lo-folder-tools">
          <button
            type="button"
            className="lo-btn small"
            onClick={() => {
              void newFolder(at).then((made) => made && openFolder(made));
            }}
          >
            ＋ {t(at ? "lo.newFolderIn" : "lo.newFolder", { name: leafOf(at) })}
          </button>
          {at && (
            <>
              <button type="button" className="lo-btn small" onClick={() => renameFolder(at)}>
                {t("lo.renameFolder")}
              </button>
              <button type="button" className="link-button" onClick={() => deleteFolder(at)}>
                {t("lo.deleteFolder")}
              </button>
            </>
          )}
        </div>
        {at && !here && !inside.length && <p className="hint">{t("lo.folderEmpty")}</p>}
        {!at && here > 0 && inside.length > 0 && <p className="lo-group-label">{t("lo.noFolder")}</p>}
      </div>
    );
  };

  /** My loadouts as chosen: newest first, or grouped by class (in line order) or by tier (highest first). */
  const savedGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      const hit = (x: SavedLoadout) =>
        [x.title, className(x.cls), x.folder ?? "", x.notes].some((v) => v.toLowerCase().includes(q));
      return [{ key: "search", label: "", items: saved.items.filter(hit) }];
    }
    if (sortBy === "newest") return [{ key: "all", label: "", items: saved.items }];
    if (sortBy === "folder") return [{ key: `f:${at}`, label: "", items: saved.items.filter((x) => (x.folder ?? "") === at) }];
    const info = (s: SavedLoadout) => classes.find((x) => x.code === s.cls);
    const groups = new Map<string, { key: string; label: string; order: number[]; items: SavedLoadout[] }>();
    for (const s of saved.items) {
      const c = info(s);
      const line = c ? lineOf(c) : null;
      const g =
        sortBy === "class"
          ? { key: s.cls, label: c?.name ?? s.cls, order: [line?.order ?? 99, c?.rank ?? 99] }
          : { key: String(c?.rank ?? 0), label: c ? t("lo.tierN", { n: c.rank }) : s.cls, order: [-(c?.rank ?? 0)] };
      const have = groups.get(g.key) ?? { ...g, items: [] };
      have.items.push(s);
      groups.set(g.key, have);
    }
    const cmp = (a: number[], b: number[]) => a.reduce((d, x, i) => d || x - b[i], 0);
    const lineRank = (s: SavedLoadout) => {
      const c = info(s);
      return c ? lineOf(c).order : 99;
    };
    const list = [...groups.values()].sort((a, b) => cmp(a.order, b.order));
    // Within a tier, keep each line together (newest first inside it, as saved).
    if (sortBy === "tier") for (const g of list) g.items = [...g.items].sort((a, b) => lineRank(a) - lineRank(b) || b.savedAt - a.savedAt);
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortBy, saved.items, classes, at, search, t]);

  return (
    <div className="tool loadouts">
      {opened && (
        <p className="lo-banner">
          <Icon name="share" size={18} />
          <span>
            {rich(t("lo.shared"))}
          </span>
        </p>
      )}

      <div className="lo-split">
      <section className="card lo-card">
        <div className="lo-read">
          <label className={`shot-drop small${reading ? " busy" : ""}`}>
            <input
              type="file"
              accept="image/*"
              disabled={reading}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void readFile(f);
              }}
            />
            <span>{reading ? t("si.readingShort") : t("lo.readShot")}</span>
          </label>
          {overlay() && (
            <button type="button" className={`shot-drop small${reading ? " busy" : ""}`} disabled={reading} onClick={readGame}>
              <span>{t("lo.readGame")}</span>
            </button>
          )}
        </div>
        <p className="hint lo-read-hint">{t("lo.readHint")}</p>
        {overlay()?.captureText && (
          <label className="check lo-google">
            <input type="checkbox" checked={googleReader.on} onChange={(e) => setGoogleReader({ on: e.target.checked })} />
            <span>
              {t("lo.googleReader")}
              <small>{t("lo.googleReaderHint")}</small>
            </span>
          </label>
        )}
        {/* Laid out like the game's Skill screen: techniques left, charms right, Fantomon in the middle. */}
        <div className="lo-scene">
          <div className="lo-col left">{draft.skills.map((_, i) => <span key={i}>{slotButton({ kind: "skills", i }, t("lo.techniqueN", { n: i + 1 }), i + 1)}</span>)}</div>
          <div className="lo-stage">
            <span className="lo-emblem" aria-hidden>
              <GameArt path={`classes/${cls.badge}.webp`} name={cls.name} alt="" />
            </span>
            {slotButton({ kind: "pet" }, t("lo.fantomon"))}
            <span className="lo-stage-class">{cls.name}</span>
          </div>
          <div className="lo-col right">{draft.charms.map((_, i) => <span key={i}>{slotButton({ kind: "charms", i }, t("lo.charmN", { n: i + 1 }))}</span>)}</div>
        </div>

        <div className={`lo-namebar${nameNeeded ? " needed" : ""}`}>
          <button type="button" className="lo-arrow" onClick={() => cycle(-1)} disabled={!saved.items.length} aria-label={t("lo.prev")}>
            ‹
          </button>
          <label className="lo-name-box">
            <span className="lo-pencil" aria-hidden>✎</span>
            <input
              ref={nameRef}
              className="lo-title"
              value={draft.title}
              maxLength={TITLE_MAX}
              placeholder={t("lo.namePh")}
              aria-label={t("lo.nameAria")}
              onChange={(e) => {
                edit({ title: e.target.value });
                setNameNeeded(false);
              }}
            />
          </label>
          <button type="button" className="lo-arrow" onClick={() => cycle(1)} disabled={!saved.items.length} aria-label={t("lo.nextSaved")}>
            ›
          </button>
        </div>
        {saved.items.length > 0 && (
          <p className="lo-dots" aria-hidden>
            {saved.items.map((it) => <i key={it.id} className={it.id === editingId ? "on" : undefined} />)}
          </p>
        )}
        {nameNeeded && <p className="lo-name-hint">{t("lo.nameHint")}</p>}

        <div className="lo-class-row">
          <ClassSelect label={t("lo.class")} value={draft.cls} classes={classes} onChange={changeClass} />
        </div>

        <textarea
          className="lo-notes"
          rows={2}
          maxLength={NOTES_MAX}
          placeholder={t("lo.notesPh")}
          value={draft.notes}
          onChange={(e) => edit({ notes: e.target.value })}
        />

        <div className="lo-actions">
          <button type="button" className="spin-button" onClick={share} disabled={isEmpty(draft)}>
            <Icon name="share" size={18} /> {t("lo.share")}
          </button>
          <button type="button" className="lo-btn" onClick={copyPicture} disabled={isEmpty(draft)}>
            {t("lo.copyPic")}
          </button>
          <button type="button" className="lo-btn" onClick={downloadPicture} disabled={isEmpty(draft)}>
            {t("lo.savePic")}
          </button>
          <span className="lo-actions-break" />
          <button type="button" className="lo-btn" onClick={save} disabled={isEmpty(draft)}>
            {editingId ? t("lo.saveChanges") : t("lo.saveMy")}
          </button>
          <button type="button" className="link-button" onClick={startNew}>
            {t("lo.new")}
          </button>
        </div>
        {overlay() && !isEmpty(draft) && (
          <div className="lo-follow">
            {canStrip() ? (
              <>
                <button type="button" className="spin-button" onClick={() => setFollowing(true)}>
                  {t("fa.start")}
                </button>
                <p className="hint">{t("fa.hint")}</p>
              </>
            ) : (
              <p className="hint">{t("fa.update")}</p>
            )}
          </div>
        )}
        {following && (
          <FollowAlong
            title={draft.title.trim() || t("lo.defaultName", { cls: cls.name })}
            steps={followSteps()}
            onExit={() => setFollowing(false)}
          />
        )}
        {toast && (
          <p className="lo-toast" role="status">
            {toast}
          </p>
        )}
      </section>

      <section className="card lo-picker">
        <div className="lo-tabs" role="tablist" aria-label={t("lo.whatToPick")}>
          {(["skills", "charms", "pet"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={slot.kind === k}
              onClick={() => {
                if (k === "pet") setSlot({ kind: "pet" });
                else if (slot.kind !== k) setSlot({ kind: k, i: Math.max(0, draft[k].findIndex((x) => !x)) });
              }}
            >
              {t(k === "skills" ? "lo.tab.skills" : k === "charms" ? "lo.tab.charms" : "lo.tab.pet")}
            </button>
          ))}
        </div>
        <div className="lo-picker-head">
          <div>
            <p className="eyebrow">{slot.kind === "pet" ? t("lo.fantomon") : slot.kind === "skills" ? t("lo.techniqueN", { n: slot.i + 1 }) : t("lo.charmN", { n: slot.i + 1 })}</p>
            <h2 className="subhead">{slot.kind === "pet" ? t("lo.pickPet") : slot.kind === "skills" ? t("lo.pickTech") : t("lo.pickCharm")}</h2>
          </div>
          {slot.kind !== "pet" && (
            <input type="search" placeholder={t("lo.searchPh")} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t("lo.searchAria")} />
          )}
        </div>

        {(focused || (slot.kind === "pet" && pet)) && (
          <div className="lo-focus">
            {focused ? (
              <>
                <GameArt path={`skills/skill_${focused.id}.webp`} name={focused.name} alt="" />
                <div>
                  <b>{focused.name}</b>
                  <GlossaryText text={focused.description} />
                </div>
              </>
            ) : (
              <>
                <GameArt path={pet!.baby} name={pet!.name} alt="" />
                <div>
                  <b>{pet!.name}</b>
                  <p>{pet!.role ?? pet!.type}</p>
                </div>
              </>
            )}
            <div className="lo-focus-tools">
              {slot.kind === "skills" && (
                <>
                  <button type="button" className="lo-btn small" onClick={() => move(slot.i, -1)} disabled={slot.i === 0} aria-label={t("lo.earlier")}>
                    ←
                  </button>
                  <button type="button" className="lo-btn small" onClick={() => move(slot.i, 1)} disabled={slot.i === SKILL_SLOTS - 1} aria-label={t("lo.later")}>
                    →
                  </button>
                </>
              )}
              <button type="button" className="lo-btn small" onClick={() => clearSlot(slot)}>
                {t("lo.remove")}
              </button>
            </div>
            {focused && rankPanel(focused)}
          </div>
        )}

        {slot.kind === "pet" ? (
          <ul className="lo-grid pets">
            {pets.map((p) => (
              <li key={p.id}>
                <button type="button" className={draft.pet === p.id ? "on" : undefined} onClick={tap(() => edit({ pet: p.id }))} title={p.name} {...dragProps({ type: "pet", id: p.id }, p.baby)}>
                  <GameArt path={p.baby} name={p.name} alt="" />
                  <span>{p.name}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : groups.length ? (
          groups.map((g) => (
            <div key={g.code} className="lo-group">
              <p className="lo-group-label">{t("lo.from", { cls: className(g.code) })}</p>
              <ul className="lo-list">
                {g.items.map((s) => (
                  <li key={s.id}>
                    <button type="button" className={used.has(s.id) ? "used" : undefined} onClick={tap(() => place(s.id))} {...dragProps({ type: s.type, id: s.id }, `skills/skill_${s.id}.webp`)}>
                      <GameArt path={`skills/skill_${s.id}.webp`} name={s.name} alt="" className={`q-${s.quality ?? "Blue"}`} />
                      <span>
                        <b>{s.name}</b>
                        <small>{s.description}</small>
                      </span>
                      {used.has(s.id) && <em>{t("lo.inUse")}</em>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))
        ) : (
          <p className="hint">{t("lo.noMatch", { q: query })}</p>
        )}
        {!isEmpty(draft) && (
          <div className="lo-back">
            <button
              type="button"
              className="lo-btn"
              onClick={() => document.querySelector<HTMLElement>(".lo-card")?.scrollIntoView({ behavior: "smooth", block: "start" })}
            >
              {t("lo.back")}
            </button>
          </div>
        )}
        <p className="hint">{t(pickKind === "charm" ? "lo.hintCharm" : "lo.hintSkill", { cls: cls.name })}</p>
      </section>

      </div>

      <section className="card lo-saved-card">
        <div className="lo-saved-head">
          <h2 className="subhead">{t("lo.my")}</h2>
          <a className="lo-btn small" href="/builds">
            {t("page.builds.label")} →
          </a>
        </div>
        {saved.items.length ? (
          <>
            {saved.items.length > 1 && (
              <div className="lo-sort">
                <span>{t("lo.sortBy")}</span>
                <div className="segmented" role="group" aria-label={t("lo.sortBy")}>
                  {(["newest", "folder", "class", "tier"] as const).map((k) => (
                    <button key={k} type="button" aria-pressed={sortBy === k} onClick={() => setSortBy(k)}>
                      {t(`lo.sort.${k}`)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {saved.items.length > 5 && (
              <input
                type="search"
                className="lo-search"
                placeholder={t("lo.searchMy")}
                aria-label={t("lo.searchMy")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            )}
            {sortBy === "folder" && !search.trim() && folderView()}
            {savedGroups.map((g) => (
              <div key={g.key} className="lo-saved-group">
                {g.label && <p className="lo-group-label">{g.label}</p>}
                <ul className="lo-saved">{g.items.map(savedRow)}</ul>
              </div>
            ))}
            {search.trim() && !savedGroups[0]?.items.length && <p className="hint">{t("lo.noneFound", { q: search.trim() })}</p>}
          </>
        ) : (
          <p className="hint">{t("lo.myEmpty")}</p>
        )}
      </section>
      <LoadoutSync sync={sync} onToast={setToast} />
    </div>
  );
}

// ---- Folder paths: "PvP/1v1" is the folder 1v1 inside PvP. ----
const SEP = "/";
// Never a folder path: paths never start with the separator.
const NEW_FOLDER = "/new";
const parentOf = (path: string) => (path.includes(SEP) ? path.slice(0, path.lastIndexOf(SEP)) : "");
const leafOf = (path: string) => path.slice(path.lastIndexOf(SEP) + 1);
const joinPath = (parent: string, name: string) => (parent ? `${parent}${SEP}${name}` : name);
/** A typed folder name: no slashes (they separate folders), trimmed, at most 30 characters. */
const cleanFolderName = (typed: string) => typed.replace(/[/\\]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 30);
/** Folder order: each level alphabetically, numbers in number order, a folder just before what's inside it. */
const comparePaths = (a: string, b: string) => {
  const x = a.split(SEP), y = b.split(SEP);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].localeCompare(y[i], undefined, { numeric: true, sensitivity: "base" });
    if (d) return d;
  }
  return x.length - y.length;
};

/** Drops anything a loadout can't hold any more (a class that changed, a skill the class can't use). */
function clean(l: Loadout, classes: Profession[], skills: Record<string, SkillInfo>): Loadout {
  const cls = classes.find((c) => c.code === l.cls) ?? classes[0];
  const ok = new Set(cls.skills);
  const keep = (xs: (number | null)[], type: string) => xs.map((x) => (x && ok.has(x) && skills[String(x)]?.type === type ? x : null));
  const ranks = Object.fromEntries(Object.entries(l.ranks ?? {}).filter(([id, r]) => skills[id] && Number.isInteger(r) && r > 0 && r <= MAX_RANK));
  return { ...l, cls: cls.code, skills: keep(l.skills, "active"), charms: keep(l.charms, "charm"), ranks };
}
