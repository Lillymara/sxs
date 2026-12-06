// l.lmthings.com/og/<code or id>.png: the loadout as a picture, in the style of Follow along.
// Game art by Boltray Games; font Plus Jakarta Sans (OFL).
import { ImageResponse } from "@vercel/og";
import { codeOf, viewOf, type Slot } from "../lib/view";

export const config = { runtime: "edge" };

type Style = Record<string, string | number>;
type Node = { type: string; props: Record<string, unknown> } | string | null;
const h = (type: string, style: Style, children: Node | Node[] = null, extra: Record<string, unknown> = {}): Node => ({
  type,
  props: { style, children, ...extra },
});
const RING: Record<string, string> = { Blue: "#4ea8ff", Purple: "#b06cff", Orange: "#ff9b3d", Gold: "#ffcf3f", Red: "#ff5d5d", Rainbow: "#ffcf3f" };
const ACCENT = "#38bdf8";
const HEIGHT = 630;
const RAINBOW = "linear-gradient(135deg, #ff5d5d, #ffcf3f, #5ee08a, #4ea8ff, #b37bff)";
const STAR = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#111" d="M12 2l2.9 6.9 7.1.6-5.4 4.7 1.7 7.3L12 17.8 5.7 21.5l1.7-7.3L2 9.5l7.1-.6z"/></svg>')}`;

let fonts: Promise<{ name: string; data: ArrayBuffer; weight: 700 | 800; style: "normal" }[]> | null = null;
const loadFonts = (origin: string) =>
  (fonts ??= Promise.all(
    ([700, 800] as const).map(async (weight) => ({
      name: "Jakarta",
      data: await fetch(`${origin}/fonts/PlusJakartaSans-${weight}.ttf`).then((r) => r.arrayBuffer()),
      weight,
      style: "normal" as const,
    })),
  ));

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const v = viewOf(await codeOf(url.searchParams.get("code") ?? ""));
  const art = (p: string) => `${url.origin}/art/${p}`;
  if (!v) return new Response("Not a loadout", { status: 404 });

  // Laid out like Follow along (src/pages/tools/FollowAlong.tsx): every slot in the order it's set.
  const STEP = 206;
  const icon = (s: Slot | null, n: number): Node =>
    h(
      "div",
      { display: "flex", position: "relative", width: 116, height: 116, borderRadius: 58, padding: 5, ...(s?.quality === "Rainbow" ? { backgroundImage: RAINBOW } : { background: s ? RING[s.quality] ?? RING.Blue : "#2a2b33" }) },
      [
        s
          ? h("img", { width: 106, height: 106, borderRadius: 53, background: "#000" }, null, { src: art(s.art), width: 106, height: 106 })
          : h("div", { width: 106, height: 106, borderRadius: 53, background: "#16171d", border: "3px dashed #4a4b55" }),
        h("div", { position: "absolute", top: -6, left: -6, width: 40, height: 40, borderRadius: 20, background: ACCENT, border: "3px solid #101116", color: "#000", fontSize: 21, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }, String(n)),
        s?.stars
          ? h(
              "div",
              { position: "absolute", right: -8, bottom: -4, display: "flex", alignItems: "center", gap: 2, padding: "2px 9px", borderRadius: 14, background: RING[s.quality] ?? RING.Blue, border: "2px solid #101116", color: "#111", fontSize: 19, fontWeight: 800 },
              [String(s.stars), h("img", { width: 15, height: 15 }, null, { src: STAR, width: 15, height: 15 })],
            )
          : null,
      ],
    );
  const name = (text: string, dim = false): Node =>
    h(
      "div",
      { display: "flex", justifyContent: "center", textAlign: "center", width: STEP, maxHeight: 54, overflow: "hidden", fontSize: 21, fontWeight: 800, lineHeight: 1.25, color: dim ? "#6d6e78" : "#ededed" },
      text.length > 30 ? `${text.slice(0, 29)}…` : text,
    );
  const step = (s: Slot | null, n: number): Node =>
    h("div", { display: "flex", flexDirection: "column", alignItems: "center", gap: 10, width: STEP }, [icon(s, n), name(s?.name ?? "—", !s)]);
  const arrow = h("div", { display: "flex", width: 22, height: 116, alignItems: "center", justifyContent: "center", color: "#4a4b55", fontSize: 40, fontWeight: 800 }, "›");
  const sep = h("div", { display: "flex", width: 2, height: 116, background: "#2f3039", margin: "0 10px" });
  const label = (text: string, extra = ""): Node =>
    h("div", { display: "flex", gap: 10, fontSize: 18, fontWeight: 800, letterSpacing: 2, color: "#9a9aa3" }, [text, extra ? h("span", { color: ACCENT }, extra) : null]);
  const row = (items: Node[]): Node => h("div", { display: "flex", alignItems: "flex-start", justifyContent: "center" }, items);
  const between = (nodes: Node[], gap: Node) => nodes.flatMap((x, i) => (i ? [gap, x] : [x]));

  const pet = v.pet
    ? h("div", { display: "flex", flexDirection: "column", alignItems: "center", gap: 10, width: STEP }, [
        h("div", { display: "flex", width: 116, height: 116, borderRadius: 58, border: `4px solid ${ACCENT}`, background: "#000", alignItems: "center", justifyContent: "center" }, [
          h("img", { width: 100, height: 100, objectFit: "contain" }, null, { src: art(v.pet.art), width: 100, height: 100 }),
        ]),
        name(v.pet.name),
      ])
    : null;

  const root = h(
    "div",
    { width: 1200, height: HEIGHT, display: "flex", flexDirection: "column", fontFamily: "Jakarta", background: "#101116", color: "#ededed" },
    [
      h("div", { display: "flex", alignItems: "center", gap: 16, height: 88, padding: "0 36px", background: "#1c1d24" }, [
        h("div", { display: "flex", flex: 1, minWidth: 0, alignItems: "baseline", gap: 14, fontSize: 32, fontWeight: 800, overflow: "hidden", whiteSpace: "nowrap" }, [
          h("span", { color: ACCENT, flex: "none" }, "Follow along"),
          h("span", { color: "#6d6e78", flex: "none" }, "·"),
          h("span", { color: "#ffffff", overflow: "hidden", textOverflow: "ellipsis" }, v.title),
        ]),
        h("img", { width: 54, height: 54 }, null, { src: art(v.badge), width: 54, height: 54 }),
        h("div", { display: "flex", fontSize: 24, fontWeight: 700, color: "#cfcfd6" }, v.className),
      ]),
      h("div", { display: "flex", flexDirection: "column", flex: 1, justifyContent: "center", gap: 26, padding: "0 36px" }, [
        h("div", { display: "flex", flexDirection: "column", gap: 14 }, [
          label("TECHNIQUES", "IN CAST ORDER"),
          row(between(v.skills.map((s, i) => step(s, i + 1)), arrow)),
        ]),
        h("div", { display: "flex", flexDirection: "column", gap: 14 }, [
          label(pet ? "CHARMS  ·  FANTOMON" : "CHARMS"),
          row([...v.charms.map((s, i) => step(s, i + 1)), ...(pet ? [sep, pet] : [])]),
        ]),
      ]),
      h("div", { display: "flex", justifyContent: "space-between", padding: "0 36px 22px", fontSize: 19, fontWeight: 700, color: "#6d6e78" }, [
        h("span", {}, "sxs.lmthings.com · Loadouts"),
        h("span", { color: "#9a9aa3" }, "Tap Follow along in SxS Overlay to set it up slot by slot"),
      ]),
    ],
  );

  return new ImageResponse(root as never, {
    width: 1200,
    height: HEIGHT,
    fonts: await loadFonts(url.origin),
    headers: { "cache-control": "public, max-age=86400, s-maxage=31536000, immutable" },
  });
}
