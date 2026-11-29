// In the SxS Overlay app: a note when a newer version of the app is out. The app names its version
// in the page's user agent ("SxSOverlay/0.4.0"); the latest is GitHub's, checked at most twice a day.
import { useEffect, useState } from "react";
import { useT } from "../i18n";
import { usePersistentState } from "../lib/storage";

const RELEASES = "https://api.github.com/repos/Lillymara/sxs-overlay/releases/latest";

/** The app's version from the user agent, or null outside the app. */
export function appVersion(ua = navigator.userAgent): string | null {
  return /SxSOverlay\/(\d+(?:\.\d+){0,2})/.exec(ua)?.[1] ?? null;
}

/** True when `a` is a newer version than `b` ("0.4.0" vs "0.3"). */
export function newer(a: string, b: string): boolean {
  const pa = a.replace(/^v/, "").split(".").map(Number), pb = b.replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

interface Latest {
  tag: string;
  url: string;
  checked: number;
}

export function AppUpdate() {
  const { t } = useT();
  const have = appVersion();
  const [latest, setLatest] = usePersistentState<Latest>("sxs.appLatest", { tag: "", url: "", checked: 0 });
  const [hidden, setHidden] = usePersistentState<{ tag: string }>("sxs.appUpdateHidden", { tag: "" });
  const [, force] = useState(0);

  useEffect(() => {
    if (!have || Date.now() - latest.checked < 12 * 3_600_000) return;
    let live = true;
    fetch(RELEASES, { headers: { Accept: "application/vnd.github+json" } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { tag_name?: string; html_url?: string }) => {
        if (live && j.tag_name) setLatest({ tag: j.tag_name, url: j.html_url ?? "", checked: Date.now() });
      })
      .catch(() => live && force((n) => n + 1));
    return () => {
      live = false;
    };
  }, [have, latest.checked, setLatest]);

  if (!have || !latest.tag || !newer(latest.tag, have) || hidden.tag === latest.tag) return null;
  const v = latest.tag.replace(/^v/, "");
  return (
    <div className="app-update" role="status">
      <span>{t("upd.text", { v, have })}</span>
      <a href={latest.url || "https://github.com/Lillymara/sxs-overlay/releases/latest"} target="_blank" rel="noreferrer">
        {t("upd.get")}
      </a>
      <button type="button" className="link-button" onClick={() => setHidden({ tag: latest.tag })} aria-label={t("upd.later")}>
        ✕
      </button>
    </div>
  );
}
