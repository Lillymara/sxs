// "Are you sure?" and "Name it" questions drawn in the page, in place of window.confirm and
// window.prompt: inside the SxS Overlay app the site runs in a floating panel, where Android can't
// open the browser's own pop-ups, so they quietly answer "no" and the button seems to do nothing.
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";

type Ask =
  | { kind: "confirm"; text: string; ok?: string; danger?: boolean; done: (v: boolean) => void }
  | { kind: "text"; text: string; value: string; multiline?: boolean; done: (v: string | null) => void };

let show: ((a: Ask) => void) | null = null;

/** True when OK is tapped. Falls back to the browser's pop-up if the page has no dialog host. */
export function askConfirm(text: string, opts: { ok?: string; danger?: boolean } = {}): Promise<boolean> {
  if (!show) return Promise.resolve(window.confirm(text));
  return new Promise((done) => show!({ kind: "confirm", text, ...opts, done }));
}

/** The text typed, or null when cancelled. `multiline` shows a box of text to copy. */
export function askText(text: string, value = "", opts: { multiline?: boolean } = {}): Promise<string | null> {
  if (!show) return Promise.resolve(window.prompt(text, value));
  return new Promise((done) => show!({ kind: "text", text, value, ...opts, done }));
}

/** Mounted once, beside the app. */
export function DialogHost() {
  const { t } = useT();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [value, setValue] = useState("");
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    show = (a) => {
      setAsk((prev) => {
        // A new question answers any open one with "no".
        if (prev) (prev.done as (v: null | false) => void)(prev.kind === "confirm" ? false : null);
        return a;
      });
      setValue(a.kind === "text" ? a.value : "");
    };
    return () => {
      show = null;
    };
  }, []);

  useEffect(() => {
    if (!ask) return;
    if (ask.kind === "text") {
      field.current?.focus();
      field.current?.select();
    } else okRef.current?.focus();
  }, [ask]);

  if (!ask) return null;
  const answer = (yes: boolean) => {
    if (ask.kind === "confirm") ask.done(yes);
    else ask.done(yes ? value : null);
    setAsk(null);
  };

  return (
    <div className="dlg-back" onPointerDown={(e) => e.target === e.currentTarget && answer(false)}>
      <form
        className="dlg"
        role="dialog"
        aria-modal="true"
        aria-label={ask.text}
        onSubmit={(e) => {
          e.preventDefault();
          answer(true);
        }}
        onKeyDown={(e) => e.key === "Escape" && answer(false)}
      >
        <p className="dlg-text">{ask.text}</p>
        {ask.kind === "text" &&
          (ask.multiline ? (
            <textarea ref={field} value={value} readOnly rows={8} />
          ) : (
            <input ref={field} type="text" value={value} onChange={(e) => setValue(e.target.value)} />
          ))}
        <div className="dlg-buttons">
          <button type="button" className="link-button" onClick={() => answer(false)}>
            {ask.kind === "text" && ask.multiline ? t("dlg.close") : t("dlg.cancel")}
          </button>
          {!(ask.kind === "text" && ask.multiline) && (
            <button ref={okRef} type="submit" className={ask.kind === "confirm" && ask.danger ? "dlg-danger" : "dlg-ok"}>
              {(ask.kind === "confirm" && ask.ok) || t("dlg.ok")}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
