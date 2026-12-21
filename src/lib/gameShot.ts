// Reads the game screen behind the SxS Overlay app's panel: asks the app for a picture of the screen
// right now, then reads it like a screenshot.
import { dataUrlFile, googleReaderOn, overlay, type OverlayShot } from "./overlay";
import type { ScreenRead } from "./screens/read";

/**
 * `skills`: the caller wants the Skill screen, so ask the app for its words too (0.4.4+). They find
 * the screen's tabs far faster than the page's own reader; any other screen is read as usual. Not
 * when the player turned Android's (Google's) reader off on the Loadouts page.
 */
export function readGameScreen(seasonHint = 1, { skills = false } = {}): Promise<ScreenRead> {
  return new Promise((resolve, reject) => {
    const o = overlay();
    if (!o) return reject(new Error("not in the app"));
    const done = () => {
      window.removeEventListener("sxs-overlay-shot", onShot);
      clearTimeout(timer);
    };
    const onShot = (e: Event) => {
      done();
      const shot = ((e as CustomEvent<OverlayShot>).detail ?? {}) as OverlayShot;
      if (!shot.image) return reject(new Error(shot.error ?? "no picture"));
      void import("./screens/read")
        .then(({ readScreenshot }) =>
          readScreenshot(dataUrlFile(shot.image!, "game-screen"), seasonHint, 0, shot.words && shot.width ? { words: shot.words, width: shot.width } : undefined, true),
        )
        .then(resolve, reject);
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error("timed out"));
    }, 90_000);
    window.addEventListener("sxs-overlay-shot", onShot);
    if (skills && o.captureText && googleReaderOn()) o.captureText();
    else o.capture();
  });
}
