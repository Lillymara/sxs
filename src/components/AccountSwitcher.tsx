// The game account switcher in the top bar: a colored dot and the account's name; tapping it lists
// the accounts (with each one's server and season) to switch to, rename, add or remove.
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import {
  ACCOUNT_COLORS,
  ACCOUNT_EVENT,
  ACCOUNTS_KEY,
  ALARM_IDS,
  MAX_ACCOUNTS,
  accountAlarmId,
  addAccount,
  loadAccounts,
  readAccount,
  removeAccount,
  renameAccount,
  switchAccount,
  type Account,
  type Accounts,
} from "../lib/accounts";
import { cancelAlarm, overlay } from "../lib/overlay";
import { cancelPushAlarm, pushAlarmAt } from "../lib/push";
import type { Tr } from "../i18n/tr";

/** The saved accounts, kept current when they change here or in another tab. */
export function useAccounts(): Accounts {
  const [a, setA] = useState(loadAccounts);
  useEffect(() => {
    const update = () => setA(loadAccounts());
    const onStorage = (e: StorageEvent) => e.key === ACCOUNTS_KEY && update();
    window.addEventListener(ACCOUNT_EVENT, update);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(ACCOUNT_EVENT, update);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return a;
}

/** The name it was given, or "Account 2" by its place in the list. */
export function accountLabel(accounts: Accounts, a: Account, t: Tr): string {
  return a.name || t("acc.default", { n: accounts.list.indexOf(a) + 1 });
}
export const accountColor = (accounts: Accounts, id: string) =>
  ACCOUNT_COLORS[Math.max(0, accounts.list.findIndex((x) => x.id === id)) % ACCOUNT_COLORS.length];

/** The active account's name (for alarm titles). */
export function useAccountName(): string {
  const { t } = useT();
  const accounts = useAccounts();
  const a = accounts.list.find((x) => x.id === accounts.active) ?? accounts.list[0];
  return accountLabel(accounts, a, t);
}

/** An account's server and season, as its pages saved them. */
function accountDetail(id: string, t: Tr): string {
  const server = readAccount<{ name: string }>("sxs.server", id)?.name;
  const season = Number(readAccount<{ season: string }>("sxs.character", id)?.season);
  const parts = [server || t("acc.noServer")];
  if (season) parts.push(t("acc.season", { n: season }));
  return parts.join(" · ");
}

/** Cancels an account's alarms (in the app and as push notifications) before it's removed. */
function cancelAccountAlarms(id: string) {
  for (const a of ALARM_IDS) {
    const alarm = accountAlarmId(a, id);
    if (overlay()) cancelAlarm(alarm);
    if (pushAlarmAt(alarm)) void cancelPushAlarm(alarm).catch(() => undefined);
  }
}

export function AccountSwitcher() {
  const { t } = useT();
  const accounts = useAccounts();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = accounts.list.find((x) => x.id === accounts.active) ?? accounts.list[0];
  const many = accounts.list.length > 1;
  const name = accountLabel(accounts, active, t);
  const [draft, setDraft] = useState(active.name);
  useEffect(() => setDraft(active.name), [active.id, active.name, open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const commitName = () => {
    if (draft.trim() !== active.name) renameAccount(active.id, draft);
  };

  return (
    <div className="acc" ref={ref}>
      <button
        type="button"
        className={`acc-chip${many ? "" : " acc-single"}`}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        title={`${t("acc.head")}: ${name}`}
      >
        <span className="acc-dot" style={{ background: accountColor(accounts, active.id) }} aria-hidden />
        <span className={many ? "acc-name" : "acc-name acc-hide"}>{many ? name : t("acc.label")}</span>
      </button>
      {open && (
        <div className="acc-menu" role="dialog" aria-label={t("acc.head")}>
          <p className="acc-head">{t("acc.head")}</p>
          <ul className="acc-list">
            {accounts.list.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  aria-pressed={a.id === active.id}
                  onClick={() => {
                    commitName();
                    switchAccount(a.id);
                    setOpen(false);
                  }}
                >
                  <span className="acc-dot" style={{ background: accountColor(accounts, a.id) }} aria-hidden />
                  <span className="acc-text">
                    <b>{accountLabel(accounts, a, t)}</b>
                    <small>{accountDetail(a.id, t)}</small>
                  </span>
                  {a.id === active.id && <span className="acc-check" aria-hidden>✓</span>}
                </button>
              </li>
            ))}
          </ul>
          <label className="acc-rename">
            <span>{t("acc.rename", { name })}</span>
            <input
              type="text"
              value={draft}
              maxLength={24}
              placeholder={t("acc.default", { n: accounts.list.indexOf(active) + 1 })}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
            />
          </label>
          <div className="acc-actions">
            {accounts.list.length < MAX_ACCOUNTS && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  commitName();
                  addAccount();
                  setOpen(false);
                }}
              >
                + {t("acc.add")}
              </button>
            )}
            {many && (
              <button
                type="button"
                className="link-button acc-remove"
                onClick={() => {
                  if (!window.confirm(t("acc.removeConfirm", { name }))) return;
                  cancelAccountAlarms(active.id);
                  removeAccount(active.id);
                  setOpen(false);
                }}
              >
                {t("acc.remove", { name })}
              </button>
            )}
          </div>
          <p className="hint acc-hint">{t("acc.hint")}</p>
        </div>
      )}
    </div>
  );
}
