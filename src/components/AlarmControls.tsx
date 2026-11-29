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
  alarmSound,
  canAlarm,
  canPickSound,
  cancelAlarm,
  downloadCalendarEvent,
  overlay,
  playAlarmSound,
  setAlarm,
  setAlarmSound,
  type AlarmSound,
} from "../lib/overlay";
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
  now: Date;
}

export function AlarmControls(props: Props) {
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

function AppAlarm({ id, at, title, text, now }: Props) {
  const { t } = useT();
  const [set, setState] = useState(() => alarmAt(id));
  const [sound, setSound] = useState<AlarmSound>(() => alarmSound());
  const [error, setError] = useState("");
  // The app is the one that knows: refresh whenever the clock ticks (it may have rung meanwhile).
  useEffect(() => setState(alarmAt(id)), [id, now]);

  return (
    <div className="ct-alarm">
      <Buttons
        set={set > now.getTime() ? set : 0}
        at={at}
        busy={false}
        onSet={() => {
          setError("");
          if (!setAlarm(id, at, title, text)) setError(t("al.failed"));
          setState(alarmAt(id));
        }}
        onCancel={() => {
          cancelAlarm(id);
          setState(alarmAt(id));
        }}
      />
      {canPickSound() && (
        <>
          <div className="al-sound">
            <label className="field">
              <span>{t("al.sound")}</span>
              <select
                value={sound}
                onChange={(e) => {
                  const s = e.target.value as AlarmSound;
                  setSound(s);
                  setAlarmSound(s);
                  playAlarmSound(s);
                }}
              >
                {ALARM_SOUNDS.map((s) => (
                  <option key={s} value={s}>
                    {t(`snd.${s}` as MessageKey)}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="fill-btn" onClick={() => playAlarmSound(sound)} aria-label={t("al.play")}>
              ▶
            </button>
          </div>
          <p className="hint">{t("al.soundHint")}</p>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function PushAlarm({ id, at, title, text, url, now }: Props) {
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
        <button type="button" className="link-button" onClick={() => downloadCalendarEvent(at, title, text)}>
          {t("al.calendar")}
        </button>
      </p>
    </div>
  );
}

function NoAlarm({ at, title, text, reason }: Props & { reason: "oldApp" | "install" | "denied" | "unsupported" }) {
  const { t } = useT();
  const key: MessageKey = reason === "oldApp" ? "al.oldApp" : reason === "install" ? "al.install" : reason === "denied" ? "al.denied" : "al.noApp";
  return (
    <div className="ct-alarm">
      <p className="hint">
        {rich(t(key))}
        {(reason === "oldApp" || reason === "unsupported") && (
          <>
            {" "}
            <a href={APP_LINK} target="_blank" rel="noreferrer">
              {t("al.getApp")}
            </a>
          </>
        )}
      </p>
      <button type="button" className="secondary" onClick={() => downloadCalendarEvent(at, title, text)}>
        {t("al.calendar")}
      </button>
    </div>
  );
}
