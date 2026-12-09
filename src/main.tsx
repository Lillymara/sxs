import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { I18nProvider } from "./i18n";
import "./styles.css";
import { initTheme } from "./lib/theme";
import { importHandoff } from "./lib/importHandoff";
import { upgradeHashRoute } from "./lib/router";
import { appVersion } from "./components/AppUpdate";

// Saved data handed over from the old github.io address (before anything reads storage).
importHandoff();
// Old #/page links become /page.
upgradeHashRoute();
// Apply the saved colors before first paint so the page doesn't flash the default.
initTheme();
// In the SxS Overlay app the page sits in small fixed-size panels (the timers bar is ~50px tall): keep it at
// 1:1, or a stray pinch or double tap while dragging the bar zooms it a little each time until it no longer fits.
if (appVersion())
  document
    .querySelector('meta[name="viewport"]')
    ?.setAttribute("content", "width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);

// Offline support and "install as an app", on the live site only.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`/sw.js?v=${__BUILD_ID__}`, { scope: "/" }).catch(() => {
      // Without it the site still works; it just won't open offline.
    });
  });
}

// Cloudflare Web Analytics: cookieless page-view counts, nothing personal. Only on the live site;
// "spa" counts each page as players move around (/planner, /timer, ...).
if (import.meta.env.PROD && window.location.hostname === "sxs.lmthings.com") {
  const beacon = document.createElement("script");
  beacon.defer = true;
  beacon.src = "https://static.cloudflareinsights.com/beacon.min.js";
  beacon.dataset.cfBeacon = JSON.stringify({ token: "b41fb304857e4207a544089fd070a0d5", spa: true });
  document.body.appendChild(beacon);
}
