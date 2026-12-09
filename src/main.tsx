import { StrictMode, useEffect, useState } from "react";
import { DialogHost } from "./components/Dialog";
import { createRoot } from "react-dom/client";
import App from "./App";
import { I18nProvider } from "./i18n";
import "./styles.css";
import { initTheme } from "./lib/theme";
import { importHandoff } from "./lib/importHandoff";
import { upgradeHashRoute } from "./lib/router";
import { appVersion } from "./components/AppUpdate";
import { ACCOUNT_EVENT, accountFromPath, activeAccount, switchAccount } from "./lib/accounts";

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

// An alarm's notification opens its page in the account it was for (/cart/a-<id>): switch to it,
// then show the plain address.
const fromAlarm = accountFromPath(window.location.pathname);
if (fromAlarm) {
  switchAccount(fromAlarm);
  history.replaceState(null, "", window.location.pathname.replace(/\/a-[a-z0-9]+\/?$/, "") || "/");
}

/** The site for the active game account: everything starts over with that account's saved data on a switch. */
function Accounts() {
  const [account, setAccount] = useState(activeAccount);
  useEffect(() => {
    const update = () => setAccount(activeAccount());
    window.addEventListener(ACCOUNT_EVENT, update);
    return () => window.removeEventListener(ACCOUNT_EVENT, update);
  }, []);
  return <App key={account} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <Accounts />
      <DialogHost />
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
