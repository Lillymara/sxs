// In the SxS Overlay app, the page lives in a WebView inside a service, where Android can't open a
// dropdown's (<select>'s) list of choices. So there, tapping any dropdown opens this list instead,
// and picking a choice sets it just as the dropdown would.
import { useEffect, useState } from "react";
import { useT } from "../i18n";
import { overlay } from "../lib/overlay";

interface Choice {
  value: string;
  label: string;
  disabled: boolean;
  group?: string;
}

interface Open {
  select: HTMLSelectElement;
  title: string;
  choices: Choice[];
}

/** The text that names a dropdown: its label, or its aria-label. */
function titleOf(s: HTMLSelectElement): string {
  const own = s.getAttribute("aria-label");
  if (own) return own;
  const label = s.closest("label") ?? (s.id ? document.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(s.id)}"]`) : null);
  const text = label?.querySelector("span")?.textContent ?? label?.textContent ?? "";
  return text.replace(/\s+/g, " ").trim();
}

function choicesOf(s: HTMLSelectElement): Choice[] {
  return [...s.options].map((o) => ({
    value: o.value,
    label: o.textContent?.trim() ?? o.value,
    disabled: o.disabled,
    group: o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : undefined,
  }));
}

export function AppSelects() {
  const { t } = useT();
  const [open, setOpen] = useState<Open | null>(null);

  useEffect(() => {
    const target = (e: Event) => {
      if (!overlay()) return null;
      const s = (e.target as Element | null)?.closest?.("select");
      return s instanceof HTMLSelectElement && !s.disabled && !s.multiple ? s : null;
    };
    const stop = (e: Event) => {
      if (target(e)) e.preventDefault();
    };
    const tap = (e: Event) => {
      const s = target(e);
      if (!s) return;
      e.preventDefault();
      s.blur();
      setOpen({ select: s, title: titleOf(s), choices: choicesOf(s) });
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    document.addEventListener("mousedown", stop, true);
    document.addEventListener("click", tap, true);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", stop, true);
      document.removeEventListener("click", tap, true);
      document.removeEventListener("keydown", key);
    };
  }, []);

  if (!open) return null;
  const current = open.select.value;
  const pick = (v: string) => {
    setOpen(null);
    if (v === current) return;
    open.select.value = v;
    open.select.dispatchEvent(new Event("change", { bubbles: true }));
  };

  let lastGroup: string | undefined;
  return (
    <div className="app-select" onClick={() => setOpen(null)}>
      <div className="app-select-panel" role="listbox" aria-label={open.title} onClick={(e) => e.stopPropagation()}>
        <div className="app-select-head">
          <strong>{open.title}</strong>
          <button type="button" className="link-button" onClick={() => setOpen(null)}>
            {t("nav.close")}
          </button>
        </div>
        {open.choices.map((c, i) => {
          const heading = c.group && c.group !== lastGroup ? c.group : undefined;
          lastGroup = c.group;
          return (
            <div key={i}>
              {heading && <p className="app-select-group">{heading}</p>}
              <button
                type="button"
                role="option"
                aria-selected={c.value === current}
                disabled={c.disabled}
                onClick={() => pick(c.value)}
              >
                {c.label}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
