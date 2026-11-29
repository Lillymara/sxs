// A phone alarm for a time the page worked out. In the SxS Overlay app it sets a real alarm (with a
// choice of sound); anywhere else it offers a calendar event instead.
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

const APP_LINK = "https://github.com/Lillymara/sxs-overlay/releases/latest";

interface Props {
  /** Which alarm this is ("cart", "level"): setting it again moves it. */
  id: string;
  /** When it should ring (ms). */
  at: number;
  title: string;
  text: string;
  now: Date;
}

export function AlarmControls({ id, at, title, text, now }: Props) {
  const { t } = useT();
  const inOverlay = !!overlay();
  const alarms = canAlarm();
  const [set, setState] = useState(() => alarmAt(id));
  const [sound, setSound] = useState<AlarmSound>(() => alarmSound());
  const [error, setError] = useState("");
  // The app is the one that knows: refresh whenever the clock ticks (it may have rung meanwhile).
  useEffect(() => setState(alarmAt(id)), [id, now]);
  const clock = (ms: number) => formatEta(0, new Date(ms), true);

  const ring = () => {
    setError("");
    if (!setAlarm(id, at, title, text)) setError(t("al.failed"));
    setState(alarmAt(id));
  };

  if (!alarms) {
    return (
      <div className="ct-alarm">
        <p className="hint">
          {rich(t(inOverlay ? "al.oldApp" : "al.noApp"))}{" "}
          <a href={APP_LINK} target="_blank" rel="noreferrer">
            {t("al.getApp")}
          </a>
        </p>
        <button type="button" className="secondary" onClick={() => downloadCalendarEvent(at, title, text)}>
          {t("al.calendar")}
        </button>
      </div>
    );
  }

  return (
    <div className="ct-alarm">
      {set > now.getTime() ? (
        <>
          <p className="ok-text">{t("al.isSet", { time: clock(set) })}</p>
          <div className="ct-buttons">
            {Math.abs(set - at) >= 60_000 && (
              <button type="button" className="secondary" onClick={ring}>
                {t("al.move", { time: clock(at) })}
              </button>
            )}
            <button
              type="button"
              className="secondary"
              onClick={() => {
                cancelAlarm(id);
                setState(alarmAt(id));
              }}
            >
              {t("al.cancel")}
            </button>
          </div>
        </>
      ) : (
        <button type="button" className="secondary" onClick={ring}>
          {t("al.set", { time: clock(at) })}
        </button>
      )}
      {canPickSound() && (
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
      )}
      {canPickSound() && <p className="hint">{t("al.soundHint")}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
