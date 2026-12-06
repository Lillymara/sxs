import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * The text reader's files, served from this site instead of a CDN: its worker, its engine (with and
 * without SIMD) and the English model. They go in public/tesseract/<versions>/ (not in git), so a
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
      ];
      for (const [from, to] of files) if (!existsSync(join(out, to))) copyFileSync(from, join(out, to));
    },
  };
}

// Served from the root of sxs.lmthings.com, with clean page addresses (/planner).
export default defineConfig({
  base: "/",
  plugins: [react(), readerFiles()],
  // Stamped into data-file URLs so a new deploy isn't hidden behind GitHub Pages' 10-minute cache.
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)), __READER_DIR__: JSON.stringify(READER_DIR) },
  // Companions bundles ~1 MB of stat curves that gzip to ~25 KB.
  build: { chunkSizeWarningLimit: 1100 },
});
