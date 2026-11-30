// Sync between devices: "My loadouts" kept the same in the SxS Overlay app and a browser (or any two
// devices) through a sync code, with no account. The sync service (worker/, at push.lmthings.com)
// keeps each code's loadouts and merges every device's copy into them (src/lib/loadoutMerge.ts).
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useT } from "../../i18n";
import { formatLocale } from "../../i18n/format";
import { mergeDocs, normalizeCode, showCode, type SyncDoc, type SyncItem } from "../../lib/loadoutMerge";
import { usePersistentState } from "../../lib/storage";

const API = (import.meta.env.DEV && safeGet("sxs.devSyncApi")) || "https://push.lmthings.com";
function safeGet(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

type Status = "" | "syncing" | "offline" | "unknown";

/** Keeps `doc` in step with its sync code (if this device has one): on opening, after each change, and when the page comes back into view. */
export function useLoadoutSync<T extends SyncItem>(doc: SyncDoc<T>, setDoc: Dispatch<SetStateAction<SyncDoc<T>>>) {
  const [sync, setSync] = usePersistentState<{ code: string; at: number }>("sxs.loadoutSync", { code: "", at: 0 });
  const [status, setStatus] = useState<Status>("");
  /** The loadouts as last synced, so a sync's own result doesn't start another. */
  const last = useRef("");
  const latest = useRef(doc);
  latest.current = doc;

  /** Takes the code's merged loadouts in, merged once more with anything changed meanwhile. */
  const take = useCallback(
    (merged: SyncDoc<T>) =>
      setDoc((prev) => {
        const m = mergeDocs(prev, merged);
        last.current = JSON.stringify(m);
        return m;
      }),
    [setDoc],
  );

  const run = useCallback(
    async (code: string): Promise<Status> => {
      if (!code) return "";
      setStatus("syncing");
      try {
        const res = await fetch(`${API}/sync/${code}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(latest.current),
        });
        if (res.status === 404) {
          setStatus("unknown");
          return "unknown";
        }
        if (!res.ok) throw new Error(String(res.status));
        take(((await res.json()) as { doc: SyncDoc<T> }).doc);
        setSync({ code, at: Date.now() });
        setStatus("");
        return "";
      } catch {
        setStatus("offline");
        return "offline";
      }
    },
    [take, setSync],
  );

  const code = sync.code;
  // On opening, and whenever the page comes back into view (after using the other device).
  useEffect(() => {
    if (!code) return;
    void run(code);
    const onShow = () => document.visibilityState === "visible" && void run(code);
    document.addEventListener("visibilitychange", onShow);
    const id = setInterval(() => document.visibilityState === "visible" && void run(code), 120_000);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      clearInterval(id);
    };
  }, [code, run]);
  // Shortly after each change made here.
  const text = JSON.stringify(doc);
  useEffect(() => {
    if (!code || text === last.current) return;
    const id = setTimeout(() => void run(code), 1200);
    return () => clearTimeout(id);
  }, [code, text, run]);

  const create = async () => {
    setStatus("syncing");
    try {
      const res = await fetch(`${API}/sync`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(latest.current) });
      if (!res.ok) throw new Error(String(res.status));
      const r = (await res.json()) as { code: string; doc: SyncDoc<T> };
      take(r.doc);
      setSync({ code: r.code, at: Date.now() });
      setStatus("");
    } catch {
      setStatus("offline");
    }
  };

  return { code, at: sync.at, status, run, create, unlink: () => (setSync({ code: "", at: 0 }), setStatus("")) };
}

export function LoadoutSync({ sync, onToast }: { sync: ReturnType<typeof useLoadoutSync>; onToast: (s: string) => void }) {
  const { t } = useT();
  const [entry, setEntry] = useState("");
  const [error, setError] = useState("");
  const { code, at, status } = sync;

  const link = async () => {
    const c = normalizeCode(entry);
    if (!c) return setError(t("sync.badCode"));
    setError("");
    const r = await sync.run(c);
    if (r === "unknown") setError(t("sync.unknown"));
    else if (r === "offline") setError(t("sync.offline"));
    else {
      setEntry("");
      onToast(t("sync.linked"));
    }
  };

  return (
    <section className="card lo-sync">
      <h2 className="subhead">{t("sync.head")}</h2>
      {code ? (
        <>
          <p className="lo-sync-code">
            <span>{t("sync.code")}</span> <b>{showCode(code)}</b>
            <button
              type="button"
              className="lo-btn small"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(showCode(code));
                  onToast(t("sync.copied"));
                } catch {
                  /* blocked */
                }
              }}
            >
              {t("sync.copy")}
            </button>
          </p>
          <p className={status === "offline" || status === "unknown" ? "error" : "hint"} role="status">
            {status === "syncing"
              ? t("sync.syncing")
              : status === "offline"
                ? t("sync.offline")
                : status === "unknown"
                  ? t("sync.unknownLinked")
                  : at
                    ? t("sync.at", { time: new Date(at).toLocaleTimeString(formatLocale(), { hour: "numeric", minute: "2-digit" }) })
                    : ""}
          </p>
          <p className="hint">{t("sync.other")}</p>
          <button type="button" className="link-button" onClick={sync.unlink}>
            {t("sync.stop")}
          </button>
        </>
      ) : (
        <>
          <p className="hint">{t("sync.intro")}</p>
          <button type="button" className="lo-btn" onClick={sync.create} disabled={status === "syncing"}>
            {t("sync.get")}
          </button>
          {status === "offline" && <p className="error">{t("sync.offline")}</p>}
          <div className="lo-sync-enter">
            <input
              value={entry}
              onChange={(e) => {
                setEntry(e.target.value);
                setError("");
              }}
              onKeyDown={(e) => e.key === "Enter" && void link()}
              placeholder="K7QF2-9XMBD"
              aria-label={t("sync.enter")}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
            />
            <button type="button" className="lo-btn" onClick={link} disabled={!entry.trim() || status === "syncing"}>
              {t("sync.link")}
            </button>
          </div>
          <small className="hint">{t("sync.enter")}</small>
          {error && <p className="error">{error}</p>}
        </>
      )}
    </section>
  );
}
