// The SxS Overlay Android app (the floating bubble over the game) shows the site in a panel and adds
// a bridge object, window.SxSOverlay, to the page:
// - capture() hides the panel, reads the game screen behind it, and answers with an
//   "sxs-overlay-shot" event (app 0.2.0+);
// - setAlarm / cancelAlarm / alarmAt set real phone alarms that ring even when the panel is closed
//   (app 0.3.0+);
// - setStrip(dp) shrinks the panel to a strip across the top of the screen, setBar(dp) to a bar you
//   can drag up and down, and hidePanel() tucks it away (app 0.4.0+);
// - alarmProblems() says what would keep alarms from being heard, openAlarmSettings(which) opens the
//   settings screen that fixes it, and testAlarm() rings one in 10 seconds (app 0.4.3+);
// - captureText() is capture() that also reads the screen's words with Android's text reader and
//   sends them with the picture (app 0.4.4+);
// - barHole() says where the camera hole is while the timers bar sits at the very top of the screen,
//   and "sxs-bar-hole" fires when that changes (app 0.4.6+);
// - setTopStrip(dp) is setStrip at the very top of the screen, beside the camera hole, which
//   barHole() then describes (app 0.4.7+).

/** A word Android's text reader found, its box in the picture's pixels. */
export type ShotWord = { t: string; x0: number; y0: number; x1: number; y1: number };
/** The app's answer to capture(): the picture (or why not), and from captureText() its words. */
export type OverlayShot = { image?: string; error?: string; words?: ShotWord[]; width?: number };
type Bridge = {
  capture: () => void;
  captureText?: () => void;
  version?: () => number;
  setAlarm?: (id: string, at: number, title: string, text: string) => boolean;
  setRepeatingAlarm?: (id: string, at: number, everyMinutes: number, title: string, text: string) => boolean;
  cancelAlarm?: (id: string) => void;
  alarmAt?: (id: string) => number;
  alarmSound?: () => string;
  setAlarmSound?: (sound: string) => boolean;
  playAlarmSound?: (sound: string) => void;
  setStrip?: (heightDp: number) => void;
  setTopStrip?: (heightDp: number) => void;
  setBar?: (heightDp: number) => void;
  barHole?: () => string;
  hidePanel?: () => void;
  alarmProblems?: () => string;
  openAlarmSettings?: (which: string) => void;
  testAlarm?: () => boolean;
};

/** Where the choice to use Android's text reader (Google's ML Kit) is kept; on unless turned off. */
export const GOOGLE_READER_KEY = "sxs.googleReader";
export function googleReaderOn(): boolean {
  try {
    return (JSON.parse(localStorage.getItem(GOOGLE_READER_KEY) ?? "{}") as { on?: boolean }).on !== false;
  } catch {
    return true;
  }
}

export const overlay = (): Bridge | undefined => (window as Window & { SxSOverlay?: Bridge }).SxSOverlay;

/** A data URL from the app as a File, so it goes through the same reader as a picked screenshot. */
export function dataUrlFile(url: string, name: string): File {
  const [head, body = ""] = url.split(",");
  const type = /^data:([^;,]+)/.exec(head)?.[1] ?? "image/jpeg";
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], `${name}.${type === "image/png" ? "png" : "jpg"}`, { type, lastModified: Date.now() });
}

/** True when the app here can set alarms (an older app can only read the screen). */
export const canAlarm = () => typeof overlay()?.setAlarm === "function";

/** True when the app here can repeat an alarm (0.4.0+). */
export const canRepeat = () => typeof overlay()?.setRepeatingAlarm === "function";

/**
 * Sets (or moves) the alarm with this id, ringing again every `everyMinutes` when given and the app
 * can repeat. False when the app refused, e.g. a time already past.
 */
export function setAlarm(id: string, at: number, title: string, text: string, everyMinutes?: number): boolean {
  try {
    const o = overlay();
    if (everyMinutes && o?.setRepeatingAlarm) return !!o.setRepeatingAlarm(id, at, everyMinutes, title, text);
    return !!o?.setAlarm?.(id, at, title, text);
  } catch {
    return false;
  }
}

export function cancelAlarm(id: string) {
  try {
    overlay()?.cancelAlarm?.(id);
  } catch {
    /* the app went away */
  }
}

/** When the app's alarm with this id rings (ms), or 0 when none is set or it has already rung. */
export function alarmAt(id: string): number {
  try {
    return Number(overlay()?.alarmAt?.(id)) || 0;
  } catch {
    return 0;
  }
}

/** The sounds the app can ring with: six of its own, then the phone's notification and alarm sounds. */
export const ALARM_SOUNDS = ["chime", "bell", "marimba", "fanfare", "beeps", "sparkle", "phone", "alarm"] as const;
export type AlarmSound = (typeof ALARM_SOUNDS)[number];

export const canPickSound = () => typeof overlay()?.setAlarmSound === "function";

export function alarmSound(): AlarmSound {
  try {
    const s = overlay()?.alarmSound?.();
    return (ALARM_SOUNDS as readonly string[]).includes(s ?? "") ? (s as AlarmSound) : "chime";
  } catch {
    return "chime";
  }
}

export function setAlarmSound(sound: AlarmSound) {
  try {
    overlay()?.setAlarmSound?.(sound);
  } catch {
    /* the app went away */
  }
}

export function playAlarmSound(sound: AlarmSound) {
  try {
    overlay()?.playAlarmSound?.(sound);
  } catch {
    /* the app went away */
  }
}

const icsTime = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

/** A calendar event with a reminder at `at`, for phones without the app (iPhone included). */
export function downloadCalendarEvent(at: number, title: string, text: string, everyMinutes?: number) {
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//LM Things//Sundials and Seasons//EN",
    "BEGIN:VEVENT",
    `UID:${at}-${Math.random().toString(36).slice(2)}@sxs.lmthings.com`,
    `DTSTAMP:${icsTime(Date.now())}`,
    `DTSTART:${icsTime(at)}`,
    `DTEND:${icsTime(at + 15 * 60_000)}`,
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(text)}`,
    ...(everyMinutes === 1440 ? ["RRULE:FREQ=DAILY"] : []),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsText(title)}`,
    "TRIGGER:PT0M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "sxs-alarm.ics";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** True when the app here can shrink its panel to a strip (Follow along). */
export const canStrip = () => typeof overlay()?.setStrip === "function";

/** Shrinks the panel to a strip this many CSS px (= dp) tall; 0 restores the full panel. */
export function setStrip(heightPx: number) {
  try {
    overlay()?.setStrip?.(Math.round(heightPx));
  } catch {
    /* the app went away */
  }
}

/**
 * Like setStrip, but at the very top of the screen beside the camera hole (app 0.4.7+), where
 * barHole() says where the hole is; older apps put the strip below the camera instead.
 */
export function setTopStrip(heightPx: number) {
  const o = overlay();
  try {
    if (typeof o?.setTopStrip === "function") o.setTopStrip(Math.round(heightPx));
    else o?.setStrip?.(Math.round(heightPx));
  } catch {
    /* the app went away */
  }
}

/** Tucks the app's panel away, back to the bubble. */
export function hidePanel() {
  try {
    overlay()?.hidePanel?.();
  } catch {
    /* the app went away */
  }
}

/** True when the app here can shrink its panel to a draggable bar (Timers bar). */
export const canBar = () => typeof overlay()?.setBar === "function";

/** Shrinks the panel to a draggable bar this many CSS px (= dp) tall; 0 restores the full panel. */
export function setBar(heightPx: number) {
  try {
    overlay()?.setBar?.(Math.round(heightPx));
  } catch {
    /* the app went away */
  }
}

/** The camera hole beside a timers bar at the very top of the screen, in the page's pixels. */
export type BarHole = { l: number; r: number; b: number };
export const BAR_HOLE_EVENT = "sxs-bar-hole";
/** Where the camera hole is while the bar sits at the top ({l:0,r:0} when there's none); null otherwise. */
export function barHole(): BarHole | null {
  try {
    const raw = overlay()?.barHole?.();
    if (!raw) return null;
    const h = JSON.parse(raw) as BarHole;
    return typeof h.l === "number" && typeof h.r === "number" ? h : null;
  } catch {
    return null;
  }
}

/** What would keep the app's alarms from being seen or heard. */
export type AlarmProblem = "notifications" | "channel" | "dnd" | "silent" | "volume" | "exact";
const PROBLEMS: AlarmProblem[] = ["notifications", "channel", "dnd", "silent", "volume", "exact"];

export const canCheckAlarms = () => typeof overlay()?.alarmProblems === "function";

export function alarmProblems(): AlarmProblem[] {
  try {
    const list = String(overlay()?.alarmProblems?.() ?? "").split(",");
    return PROBLEMS.filter((p) => list.includes(p));
  } catch {
    return [];
  }
}

export function openAlarmSettings(which: AlarmProblem) {
  try {
    overlay()?.openAlarmSettings?.(which);
  } catch {
    /* the app went away */
  }
}

/** Rings a test alarm in 10 seconds; false when the app couldn't set it. */
export function testAlarm(): boolean {
  try {
    return !!overlay()?.testAlarm?.();
  } catch {
    return false;
  }
}
