// SxS Overlay for Android (/android): one place to send people for the app, with a direct download of the
// latest APK (from GitHub's latest release, so it's always current), install steps and what the app does.
// If GitHub can't be reached, the button opens the release page instead.
import { useEffect, useState } from "react";
import { appVersion } from "../../components/AppUpdate";
import { rich, useT } from "../../i18n";
import type { MessageKey } from "../../i18n/en";
import { isIos } from "../../lib/push";

const RELEASES = "https://github.com/Lillymara/sxs-overlay/releases/latest";
const API = "https://api.github.com/repos/Lillymara/sxs-overlay/releases/latest";

const SECTIONS: { head: string; icon: string; items: string[]; ordered?: boolean }[] = [
  { head: "and.installHead", icon: "📲", items: ["and.step1", "and.step2", "and.step3"], ordered: true },
  { head: "and.whatHead", icon: "✨", items: ["and.what1", "and.what2", "and.what3", "and.what4", "and.what5"] },
  { head: "and.knowHead", icon: "💡", items: ["and.know1", "and.know2"] },
];

export function AndroidPage() {
  const { t } = useT();
  const k = (key: string) => t(key as MessageKey);
  const [apk, setApk] = useState<{ url: string; v: string } | null>(null);

  useEffect(() => {
    let live = true;
    fetch(API, { headers: { Accept: "application/vnd.github+json" } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { tag_name?: string; assets?: { name: string; browser_download_url: string }[] }) => {
        const a = j.assets?.find((x) => x.name.endsWith(".apk"));
        if (live && a) setApk({ url: a.browser_download_url, v: (j.tag_name ?? "").replace(/^v/, "") });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="ios-guide">
      {appVersion() ? <p className="ok-text ios-status">{t("and.inApp")}</p> : null}
      {isIos() ? (
        <p className="hint ios-status">
          {t("and.iphone")} <a href="/iphone">{t("footer.iphone")}</a>
        </p>
      ) : null}
      <section className="card and-get">
        <a className="spin-button and-dl" href={apk?.url ?? RELEASES} target="_blank" rel="noreferrer">
          📥 {t("and.dl")}
        </a>
        <p className="hint and-meta">
          {apk?.v ? <>{t("and.version", { v: apk.v })} · </> : null}
          {t("and.meta")}
        </p>
        <p className="hint and-meta">
          <a href={RELEASES} target="_blank" rel="noreferrer">
            {t("and.github")}
          </a>
        </p>
      </section>
      {SECTIONS.map((s) => {
        const List = s.ordered ? "ol" : "ul";
        return (
          <section key={s.head} className="card">
            <h2 className="card-title">
              <span aria-hidden>{s.icon}</span> {k(s.head)}
            </h2>
            <List className={s.ordered ? "ios-steps" : "ios-notes"}>
              {s.items.map((i) => (
                <li key={i}>{rich(k(i))}</li>
              ))}
            </List>
          </section>
        );
      })}
    </div>
  );
}
