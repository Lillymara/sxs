// Dev only (screen-check.html): every screenshot in the screens folder through the reader, compared with
// expected.json. Each entry lists only the fields to check, e.g. { "character.jpg": { "kind": "character",
// "level": 243, "xp": "80.5M" } }, plus an optional "season" for the reader's season guess (default 2).
// Results are also left on window.__screenCheck so they can be read from the console.
import { readScreenshot } from "../lib/screens/read";

type Listing = { folder: string; list: { lang: string; files: string[]; expected: Record<string, Record<string, unknown>> }[] };
type Row = { lang: string; file: string; result: "pass" | "fail" | "new" | "error"; read: unknown; diff: string[] };

const status = document.getElementById("status")!;
const rows = document.getElementById("rows")!;
// Same value, whatever order the fields are in.
const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sorted(x)])) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

function show(r: Row) {
  const tr = document.createElement("tr");
  for (const [text, cls] of [[r.lang, ""], [r.file, ""], [r.result, r.result === "error" ? "fail" : r.result], [JSON.stringify(r.read), ""], [r.diff.join("\n"), ""]]) {
    const td = document.createElement("td");
    const code = document.createElement("code");
    code.textContent = text;
    if (cls) td.className = cls;
    td.append(code);
    tr.append(td);
  }
  rows.append(tr);
}

async function run() {
  const { folder, list } = (await (await fetch("/__screens/list")).json()) as Listing;
  const total = list.reduce((n, l) => n + l.files.length, 0);
  if (!total) {
    status.textContent = `No screenshots in ${folder} yet. Put them in one folder per language (${folder}/pt/character.jpg).`;
    return;
  }
  const results: Row[] = [];
  // ?lang=zh,de runs only those folders.
  const only = new URLSearchParams(location.search).get("lang")?.split(",");
  for (const { lang, files, expected } of list) {
    if (only && !only.includes(lang)) continue;
    for (const file of files) {
      status.textContent = `Reading ${results.length + 1} of ${total}: ${lang}/${file}`;
      const want = expected[file];
      const { season = 2, ...fields } = (want ?? {}) as Record<string, unknown> & { season?: number };
      let row: Row;
      try {
        const blob = await (await fetch(`/__screens/file/${encodeURIComponent(lang)}/${encodeURIComponent(file)}`)).blob();
        // The folders are different languages: each screenshot is read as if it were this browser's first.
        localStorage.removeItem("sxs.gameReader");
        const read = { ...(await readScreenshot(new File([blob], file, { type: blob.type }), Number(season))) } as Record<string, unknown>;
        delete read.file;
        const diff = Object.entries(fields).filter(([k, v]) => !same(read[k], v)).map(([k, v]) => `${k}: want ${JSON.stringify(v)}, got ${JSON.stringify(read[k])}`);
        row = { lang, file, result: !want ? "new" : diff.length ? "fail" : "pass", read, diff };
      } catch (e) {
        row = { lang, file, result: "error", read: null, diff: [String((e as Error)?.message ?? e)] };
      }
      results.push(row);
      show(row);
    }
  }
  const count = (r: Row["result"]) => results.filter((x) => x.result === r).length;
  status.textContent = `${count("pass")} pass, ${count("fail")} fail, ${count("error")} errors, ${count("new")} with nothing expected yet (${total} screenshots in ${folder}).`;
  (window as unknown as { __screenCheck: unknown }).__screenCheck = { summary: status.textContent, results };
}

run();
