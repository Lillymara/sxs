// "Install app": adds the site to the home screen. Chrome-based browsers offer a prompt; iPhones and
// iPads need Share → Add to Home Screen. Hidden once the site is running as an installed app.
import { useEffect, useState } from "react";
import { rich, useT } from "../i18n";
import { isIos, standalone } from "../lib/push";

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function InstallApp() {
  const { t } = useT();
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(standalone);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPrompt);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed) return null;
  return (
    <span className="install-app">
      <button
        type="button"
        className="link-button"
        onClick={async () => {
          if (prompt) {
            await prompt.prompt();
            const { outcome } = await prompt.userChoice;
            if (outcome === "accepted") setInstalled(true);
            setPrompt(null);
          } else setHelp((h) => !h);
        }}
      >
        {t("inst.button")}
      </button>
      {help && (
        <span className="install-help">
          {rich(t(isIos() ? "inst.ios" : "inst.other"))}
          {isIos() && (
            <>
              {" "}
              <a href="/iphone">{t("inst.guide")}</a>
            </>
          )}
        </span>
      )}
    </span>
  );
}
