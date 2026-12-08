import { useEffect, useState } from "react";
import type { LeaderRow } from "../../bindings/github.com/sigkill/sigcourse/internal/community/models";
import * as CommunityAPI from "../../bindings/github.com/sigkill/sigcourse/internal/community/service";
import { useLocale } from "../lib/locale";
import { Panel } from "./ui";

export function Leaderboard() {
  const [board, setBoard] = useState<LeaderRow[]>([]);
  const { t } = useLocale();

  useEffect(() => {
    let alive = true;
    void CommunityAPI.Leaderboard()
      .then((rows) => { if (alive) setBoard(Array.isArray(rows) ? rows.slice(0, 10) : []); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  return (
    <Panel title="LEADERBOARD">
      {board.length === 0 ? (
        <p className="text-dim text-xs">{t("todavía no hay actividad para rankear.", "no activity to rank yet.")}</p>
      ) : (
        <div className="divide-y divide-dim/15">
          {board.map((row, i) => (
            <div key={`${row.apodo}-${String(i)}`} className="flex items-center gap-2 py-1 text-[11px]">
              <span className={`w-6 shrink-0 ${i < 3 ? "text-primary" : "text-dim"}`}>{String(i + 1).padStart(2, "0")}</span>
              <span className="text-text flex-1 truncate">{row.apodo || "anon"}</span>
              <span className="text-dim text-[10px] shrink-0">{row.completed}</span>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
