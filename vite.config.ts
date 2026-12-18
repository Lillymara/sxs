import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * The text reader's files, served from this site instead of a CDN: its worker, its engine (with and
 * without SIMD) and the English, Russian and Chinese models. They go in public/tesseract/<versions>/ (not in git), so a
 * new version gets a new address and browsers keep the old files until then.
 */
const version = (pkg: string) => JSON.parse(readFileSync(`node_modules/${pkg}/package.json`, "utf8")).version as string;
const READER_DIR = `tesseract/${version("tesseract.js")}-${version("tesseract.js-core")}`;
function readerFiles(): Plugin {
  return {
    name: "reader-files",
    // In `config`, before the dev server lists the public folder.
    config() {
      const out = join("public", READER_DIR);
      // Old versions out of public/, so they don't ship.
      if (existsSync("public/tesseract"))
        for (const d of readdirSync("public/tesseract")) if (join("public/tesseract", d) !== out) rmSync(join("public/tesseract", d), { recursive: true });
      mkdirSync(out, { recursive: true });
      const files: [string, string][] = [
        ["node_modules/tesseract.js/dist/worker.min.js", "worker.min.js"],
        ["node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
        ["node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
        ["node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "eng.traineddata.gz"],
        ["node_modules/@tesseract.js-data/rus/4.0.0_best_int/rus.traineddata.gz", "rus.traineddata.gz"],
        ["node_modules/@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz", "chi_sim.traineddata.gz"],
      ];
      for (const [from, to] of files) if (!existsSync(join(out, to))) copyFileSync(from, join(out, to));
    },
  };
}

/**
 * Dev only: /screen-check.html runs every screenshot in ~/sxs-screens (or $SXS_SCREENS) through the
 * reader and compares it with each folder's expected.json. The screenshots never leave this computer.
 */
const SCREENS = process.env.SXS_SCREENS || join(homedir(), "sxs-screens");
function screenCheck(): Plugin {
  return {
    name: "screen-check",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__screens", (req, res) => {
        const url = decodeURIComponent((req.url ?? "/").split("?")[0]);
        if (url === "/" || url === "/list") {
          const langs = existsSync(SCREENS) ? readdirSync(SCREENS, { withFileTypes: true }).filter((d) => d.isDirectory()) : [];
          const list = langs.map(({ name }) => {
            const dir = join(SCREENS, name);
            const exp = join(dir, "expected.json");
            return {
              lang: name,
              files: readdirSync(dir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort(),
              expected: existsSync(exp) ? JSON.parse(readFileSync(exp, "utf8")) : {},
            };
          });
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ folder: SCREENS, list }));
          return;
        }
        // /file/<lang>/<name>: one screenshot, nothing outside the folder.
        const path = resolve(SCREENS, "." + url.replace(/^\/file/, ""));
        if (!path.startsWith(SCREENS + sep) || !existsSync(path)) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.end(readFileSync(path));
      });
    },
  };
}

// Served from the root of sxs.lmthings.com, with clean page addresses (/planner).
export default defineConfig({
  base: "/",
  plugins: [react(), readerFiles(), screenCheck()],
  // Stamped into data-file URLs so a new deploy isn't hidden behind GitHub Pages' 10-minute cache.
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)), __READER_DIR__: JSON.stringify(READER_DIR) },
  // Companions bundles ~1 MB of stat curves that gzip to ~25 KB.
  build: { chunkSizeWarningLimit: 1100 },
});
