// SxS Tools on iPhone (/iphone): there is no iPhone app (Apple's developer fees), so this is installing the site from Safari to the Home Screen, where it opens like an
// app and can ring alarms as notifications. No App Store: iOS doesn't let an app float over the game or read
// its screen, so the site on the Home Screen stands in for one.
import { rich, useT } from "../../i18n";
import type { MessageKey } from "../../i18n/en";
import { isIos, standalone } from "../../lib/push";

const SECTIONS: { head: string; icon: string; items: string[]; ordered?: boolean }[] = [
  { head: "ios.installHead", icon: "📲", items: ["ios.step1", "ios.step2", "ios.step3", "ios.step4", "ios.step5"], ordered: true },
  { head: "ios.alarmsHead", icon: "🔔", items: ["ios.alarm1", "ios.alarm2", "ios.alarm3", "ios.alarm4"], ordered: true },
  { head: "ios.shotsHead", icon: "📸", items: ["ios.shots"] },
  { head: "ios.knowHead", icon: "💡", items: ["ios.know1", "ios.know2", "ios.know3", "ios.know4"] },
];

export function IphonePage() {
  const { t } = useT();
  const k = (key: string) => t(key as MessageKey);
  const installed = isIos() && standalone();

  return (
    <div className="ios-guide">
      <p className={installed ? "ok-text ios-status" : "ios-status hint"}>{rich(k(installed ? "ios.here" : isIos() ? "ios.needs" : "ios.notIphone"))}</p>
      {SECTIONS.map((s) => {
        const List = s.ordered ? "ol" : "ul";
        return (
          <section key={s.head} className="card">
            <h2 className="card-title">
              <span aria-hidden>{s.icon}</span> {k(s.head)}
            </h2>
            {s.items.length === 1 ? (
              <p className="ios-text">{rich(k(s.items[0]))}</p>
            ) : (
              <List className={s.ordered ? "ios-steps" : "ios-notes"}>
                {s.items.map((i) => (
                  <li key={i}>{rich(k(i))}</li>
                ))}
              </List>
            )}
          </section>
        );
      })}
    </div>
  );
}
