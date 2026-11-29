// Reads the game screen behind the SxS Overlay app's panel: asks the app for a picture of the screen
// right now, then reads it like a screenshot.
import { dataUrlFile, overlay, type OverlayShot } from "./overlay";
import type { ScreenRead } from "./screens/read";

export function readGameScreen(seasonHint = 1): Promise<ScreenRead> {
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
        .then(({ readScreenshot }) => readScreenshot(dataUrlFile(shot.image!, "game-screen"), seasonHint))
        .then(resolve, reject);
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error("timed out"));
    }, 90_000);
    window.addEventListener("sxs-overlay-shot", onShot);
    o.capture();
  });
}
