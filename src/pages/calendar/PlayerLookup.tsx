import { useState } from "react";
import { serverIdFromPlayerId, type Server } from "../../lib/calendar";
import { useT } from "../../i18n";

/** Paste a player ID, see which server the character started on. */
export function PlayerLookup({ servers }: { servers: Server[] }) {
  const { t } = useT();
  const [playerId, setPlayerId] = useState("");
  const serverId = serverIdFromPlayerId(playerId);
  const server = servers.find((s) => s.id === serverId);

  return (
    <section className="card" aria-labelledby="player-lookup-heading">
      <div className="card-head">
        <h2 id="player-lookup-heading">{t("pid.title")}</h2>
      </div>
      <label className="field">
        <span>{t("pid.label")}</span>
        <input inputMode="numeric" autoComplete="off" placeholder={t("pid.ph")} value={playerId} onChange={(e) => setPlayerId(e.target.value)} />
      </label>
      <div role="status">
        {server ? (
          <>
            <p className="tile-big">{server.name}</p>
            <p className="eta">
              {t("ss.nexusNum", { nexus: server.nexus, n: server.number })} · {server.opened ? t("ss.opened", { date: server.opened }) : t("ss.openedUnknown")}
            </p>
          </>
        ) : (
          playerId.trim() && <p className="hint">{t(serverId ? "pid.none" : "pid.bad")}</p>
        )}
      </div>
      <p className="hint">{t("pid.hint")}</p>
    </section>
  );
}
