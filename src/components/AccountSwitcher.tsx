// The game account switcher in the top bar. With one account it's just "+ Account", to add another;
// with more, a colored dot and the account's name, and tapping it lists the accounts (with each one's
// server and season) to switch to, rename, add or remove.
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
  return a.name.trim() || t("acc.default", { n: accounts.list.indexOf(a) + 1 });
}
export const accountColor = (accounts: Accounts, id: string) =>
  ACCOUNT_COLORS[
    Math.max(
      0,
      accounts.list.findIndex((x) => x.id === id),
    ) % ACCOUNT_COLORS.length
  ];

/** The active account's name (for alarm titles). */
export function useAccountName(): string {
  const { t } = useT();
  const accounts = useAccounts();
  const a =
    accounts.list.find((x) => x.id === accounts.active) ?? accounts.list[0];
  return accountLabel(accounts, a, t);
}

/** An account's server and season, as its pages saved them. */
function accountDetail(id: string, t: Tr): string {
  const server = readAccount<{ name: string }>("sxs.server", id)?.name;
  const season = Number(
    readAccount<{ season: string }>("sxs.character", id)?.season,
  );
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
  // The account whose name is being edited: saved with every keystroke, so closing the menu any way keeps it.
  const [editing, setEditing] = useState<string | null>(null);
  // A new account is named before it's made, so there's never a blank one.
  const [adding, setAdding] = useState<string | null>(null);
  // Removing asks again right in the menu: window.confirm can't open inside the SxS Overlay app's panel.
  const [removing, setRemoving] = useState(false);
  useEffect(() => {
    if (open) return;
    setEditing(null);
    setAdding(null);
    setRemoving(false);
  }, [open]);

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

  const add = () => {
    if (!adding?.trim()) return;
    addAccount(adding);
    setOpen(false);
  };
  const canAdd = accounts.list.length < MAX_ACCOUNTS;

  return (
    <div className="acc" ref={ref}>
      {many ? (
        <button type="button" className="acc-chip" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)} title={`${t("acc.head")}: ${name}`}>
          <span className="acc-dot" style={{ background: accountColor(accounts, active.id) }} aria-hidden />
          <span className="acc-name">{name}</span>
        </button>
      ) : (
        // One account: nothing to switch between yet, just a way to add another.
        <button
          type="button"
          className="acc-chip acc-plus"
          aria-haspopup="true"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            setAdding("");
          }}
          title={t("acc.add")}
          aria-label={t("acc.add")}
        >
          <span aria-hidden>+</span>
          <span className="acc-name">{t("acc.label")}</span>
        </button>
      )}
      {open && (
        <div className="acc-menu" role="dialog" aria-label={t("acc.head")}>
          <p className="acc-head">{t("acc.head")}</p>
          {many && (
            <ul className="acc-list">
              {accounts.list.map((a) => {
                const label = accountLabel(accounts, a, t);
                return (
                  <li key={a.id}>
                    {editing === a.id ? (
                      <div className="acc-edit">
                        <span className="acc-dot" style={{ background: accountColor(accounts, a.id) }} aria-hidden />
                        <input
                          type="text"
                          value={a.name}
                          maxLength={24}
                          autoFocus
                          aria-label={t("acc.rename", { name: label })}
                          placeholder={t("acc.default", { n: accounts.list.indexOf(a) + 1 })}
                          onChange={(e) => renameAccount(a.id, e.target.value)}
                          onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && setEditing(null)}
                        />
                        <button type="button" className="acc-icon" onClick={() => setEditing(null)} aria-label={t("acc.done")} title={t("acc.done")}>
                          ✓
                        </button>
                      </div>
                    ) : (
                      <div className="acc-row">
                        <button
                          type="button"
                          aria-pressed={a.id === active.id}
                          onClick={() => {
                            switchAccount(a.id);
                            setOpen(false);
                          }}
                        >
                          <span className="acc-dot" style={{ background: accountColor(accounts, a.id) }} aria-hidden />
                          <span className="acc-text">
                            <b>{label}</b>
                            <small>{accountDetail(a.id, t)}</small>
                          </span>
                          {a.id === active.id && <span className="acc-check" aria-hidden>✓</span>}
                        </button>
                        <button
                          type="button"
                          className="acc-icon"
                          onClick={() => {
                            setAdding(null);
                            setRemoving(false);
                            setEditing(a.id);
                          }}
                          aria-label={t("acc.rename", { name: label })}
                          title={t("acc.rename", { name: label })}
                        >
                          ✎
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {canAdd && adding !== null && (
            <form
              className="acc-new"
              onSubmit={(e) => {
                e.preventDefault();
                add();
              }}
            >
              <label>
                <span>{t("acc.newName")}</span>
                <input type="text" value={adding} maxLength={24} autoFocus placeholder={t("acc.namePlaceholder")} onChange={(e) => setAdding(e.target.value)} />
              </label>
              <div className="acc-actions">
                <button type="submit" className="secondary" disabled={!adding.trim()}>
                  {t("acc.addNamed")}
                </button>
                {many && (
                  <button type="button" className="link-button" onClick={() => setAdding(null)}>
                    {t("acc.cancel")}
                  </button>
                )}
              </div>
              {!many && <p className="hint acc-hint">{t("acc.firstHint")}</p>}
            </form>
          )}
          {adding === null && !removing && (
            <div className="acc-actions">
              {canAdd && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setEditing(null);
                    setAdding("");
                  }}
                >
                  + {t("acc.add")}
                </button>
              )}
              {many && !removing && (
                <button type="button" className="link-button acc-remove" onClick={() => setRemoving(true)}>
                  {t("acc.remove", { name })}
                </button>
              )}
            </div>
          )}
          {removing && adding === null && (
            <div className="acc-confirm" role="alert">
              <p>{t("acc.removeConfirm", { name })}</p>
              <div className="acc-actions">
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    cancelAccountAlarms(active.id);
                    removeAccount(active.id);
                    setOpen(false);
                  }}
                >
                  {t("acc.remove", { name })}
                </button>
                <button type="button" className="link-button" onClick={() => setRemoving(false)}>
                  {t("acc.cancel")}
                </button>
              </div>
            </div>
          )}
          <p className="hint acc-hint">{t("acc.hint")}</p>
        </div>
      )}
    </div>
  );
}
