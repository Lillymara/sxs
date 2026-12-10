// A phone alarm for a time the page worked out, the best way this device allows:
// 1. the SxS Overlay app (Android): a real alarm, with a choice of sound;
// 2. web push: a notification from the site (iPhone once it's on the Home Screen, Android browsers,
//    desktops), with the phone's own notification sound;
// 3. a calendar event, wherever neither works.
import { useEffect, useState } from "react";
import { rich, useT } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { formatEta } from "../lib/xp";
import {
  ALARM_SOUNDS,
  alarmAt,
  alarmProblems,
  alarmSound,
  canAlarm,
  canCheckAlarms,
  openAlarmSettings,
  testAlarm,
  type AlarmProblem,
  canPickSound,
  canRepeat,
  cancelAlarm,
  downloadCalendarEvent,
  overlay,
  playAlarmSound,
  setAlarm,
  setAlarmSound,
  type AlarmSound,
} from "../lib/overlay";
import { accountAlarmId, accountUrl, multipleAccounts } from "../lib/accounts";
import { useAccountName } from "./AccountSwitcher";
import { cancelPushAlarm, isIos, preparePush, PushError, pushAlarmAt, pushState, refreshPushAlarm, setPushAlarm } from "../lib/push";

const APP_LINK = "https://github.com/Lillymara/sxs-overlay/releases/latest";

interface Props {
  /** Which alarm this is ("cart", "level"): setting it again moves it. */
  id: string;
  /** When it should ring (ms). */
  at: number;
  title: string;
  text: string;
  /** The page a push notification opens. */
  url: string;
  /** Rings again every this many minutes (1440: daily). Repeats in the app 0.4.0+ and in calendars; a push alarm rings once. */
  every?: number;
  now: Date;
}

export function AlarmControls(given: Props) {
  // Each game account has its own alarms; with more than one, they say which account they're for,
  // and a push notification opens the page in that account.
  const name = useAccountName();
  const props = {
    ...given,
    id: accountAlarmId(given.id),
    url: accountUrl(given.url),
    title: multipleAccounts() ? `${name}: ${given.title}` : given.title,
  };
  const app = canAlarm();
  if (app) return <AppAlarm {...props} />;
  if (overlay()) return <NoAlarm {...props} reason="oldApp" />;
  const push = pushState();
  if (push === "ok") return <PushAlarm {...props} />;
  return <NoAlarm {...props} reason={push} />;
}

const clock = (ms: number) => formatEta(0, new Date(ms), true);

/** Set / move / cancel, shared by the app and push alarms. */
function Buttons({ set, at, busy, onSet, onCancel }: { set: number; at: number; busy: boolean; onSet: () => void; onCancel: () => void }) {
  const { t } = useT();
  if (!set)
    return (
      <button type="button" className="secondary" onClick={onSet} disabled={busy}>
        {t("al.set", { time: clock(at) })}
      </button>
    );
  return (
    <>
      <p className="ok-text">{t("al.isSet", { time: clock(set) })}</p>
      <div className="ct-buttons">
        {Math.abs(set - at) >= 60_000 && (
          <button type="button" className="secondary" onClick={onSet} disabled={busy}>
            {t("al.move", { time: clock(at) })}
          </button>
        )}
        <button type="button" className="secondary" onClick={onCancel} disabled={busy}>
          {t("al.cancel")}
        </button>
      </div>
    </>
  );
}

function AppAlarm({ id, at, title, text, now, every }: Props) {
  const { t } = useT();
  const [set, setState] = useState(() => alarmAt(id));
  const [sound, setSound] = useState<AlarmSound>(() => alarmSound());
  const [error, setError] = useState("");
  // The app is the one that knows: refresh whenever the clock ticks (it may have rung meanwhile).
  useEffect(() => setState(alarmAt(id)), [id, now]);
  // An automatic alarm (AutoAlarms.tsx) shows here as soon as it's set.
  useEffect(() => {
    const update = () => setState(alarmAt(id));
    window.addEventListener("sxs-auto-alarms", update);
    return () => window.removeEventListener("sxs-auto-alarms", update);
  }, [id]);
  // Anything that would keep the alarm from being heard, checked again as settings may change.
  const [problems, setProblems] = useState<AlarmProblem[]>(() => alarmProblems());
  useEffect(() => setProblems(alarmProblems()), [now, sound]);
  const [testing, setTesting] = useState(0);
  useEffect(() => {
    if (!testing) return;
    const t = setTimeout(() => setTesting(0), 15_000);
    return () => clearTimeout(t);
  }, [testing]);

  return (
    <div className="ct-alarm">
      <Buttons
        set={set > now.getTime() ? set : 0}
        at={at}
        busy={false}
        onSet={() => {
          setError("");
          if (!setAlarm(id, at, title, text, every)) setError(t("al.failed"));
          setState(alarmAt(id));
        }}
        onCancel={() => {
          cancelAlarm(id);
          setState(alarmAt(id));
        }}
      />
      {every && set > now.getTime() && canRepeat() && <p className="hint">{t("al.repeats")}</p>}
      {problems.map((p) => (
        <div key={p} className={p === "exact" ? "al-problem minor" : "al-problem"} role="alert">
          <p>{t(`al.problem.${p}` as MessageKey)}</p>
          <button type="button" className="secondary" onClick={() => openAlarmSettings(p)}>
            {t("al.fix")}
          </button>
        </div>
      ))}
      {canCheckAlarms() && (
        <div className="al-test">
          <button
            type="button"
            className="link-button"
            onClick={() => {
              if (testAlarm()) setTesting(Date.now());
              else setError(t("al.failed"));
            }}
            disabled={!!testing}
          >
            {testing ? t("al.testing") : t("al.test")}
          </button>
          {testing > 0 && <p className="hint">{t("al.testHint")}</p>}
        </div>
      )}
      {canPickSound() && (
        <>
          {/* Buttons, not a <select>: the app's bubble runs in a service, where Android can't open a dropdown's list. */}
          <div className="al-sound" role="group" aria-label={t("al.sound")}>
            <span className="al-sound-label">{t("al.sound")}</span>
            {ALARM_SOUNDS.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={sound === s}
                title={t("al.play")}
                onClick={() => {
                  setSound(s);
                  setAlarmSound(s);
                  playAlarmSound(s);
                }}
              >
                <span aria-hidden="true">▶</span> {t(`snd.${s}` as MessageKey)}
              </button>
            ))}
          </div>
          <p className="hint">{t("al.soundHint")}</p>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function PushAlarm({ id, at, title, text, url, now, every }: Props) {
  const { t } = useT();
  const [set, setState] = useState(() => pushAlarmAt(id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => preparePush(), []);
  // The push service is the one that knows (the alarm may have rung, or been moved on another page).
  useEffect(() => {
    let live = true;
    void refreshPushAlarm(id).then((v) => live && setState(v)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id]);
  useEffect(() => setState(pushAlarmAt(id)), [id, now]);
  useEffect(() => {
    const update = () => setState(pushAlarmAt(id));
    window.addEventListener("sxs-auto-alarms", update);
    return () => window.removeEventListener("sxs-auto-alarms", update);
  }, [id]);

  const fail = (e: unknown) => setError(t(`al.push.${e instanceof PushError ? e.code : "server"}` as MessageKey));

  return (
    <div className="ct-alarm">
      <Buttons
        set={set}
        at={at}
        busy={busy}
        onSet={() => {
          setError("");
          setBusy(true);
          // Straight from the tap: the first time, this asks to allow notifications.
          setPushAlarm(id, at, title, text, url)
            .then(setState, fail)
            .finally(() => setBusy(false));
        }}
        onCancel={() => {
          setError("");
          setBusy(true);
          cancelPushAlarm(id)
            .then(() => setState(0), fail)
            .finally(() => setBusy(false));
        }}
      />
      <p className="hint">{t("al.pushHint")}</p>
      {every ? <p className="hint">{t("al.pushOnce")}</p> : null}
      {!isIos() && (
        <p className="hint">
          {t("al.appTip")}{" "}
          <a href={APP_LINK} target="_blank" rel="noreferrer">
            {t("al.getApp")}
          </a>
        </p>
      )}
      {error && <p className="error">{error}</p>}
      <p className="hint">
        <button type="button" className="link-button" onClick={() => downloadCalendarEvent(at, title, text, every)}>
          {t("al.calendar")}
        </button>
      </p>
    </div>
  );
}

function NoAlarm({ at, title, text, reason, every }: Props & { reason: "oldApp" | "install" | "denied" | "unsupported" }) {
  const { t } = useT();
  const key: MessageKey = reason === "oldApp" ? "al.oldApp" : reason === "install" ? "al.install" : reason === "denied" ? "al.denied" : "al.noApp";
  return (
    <div className="ct-alarm">
      <p className="hint">
        {rich(t(key))}
        {reason === "install" && (
          <>
            {" "}
            <a href="/iphone">{t("inst.guide")}</a>
          </>
        )}
        {(reason === "oldApp" || reason === "unsupported") && (
          <>
            {" "}
            <a href={APP_LINK} target="_blank" rel="noreferrer">
              {t("al.getApp")}
            </a>
          </>
        )}
      </p>
      <button type="button" className="secondary" onClick={() => downloadCalendarEvent(at, title, text, every)}>
        {t("al.calendar")}
      </button>
    </div>
  );
}
