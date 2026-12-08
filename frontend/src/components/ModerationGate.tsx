import { useEffect, useRef, useState } from "react";
import type { Broadcast, Sanction } from "../../bindings/github.com/sigkill/sigcourse/internal/community/models";
import * as CommunityAPI from "../../bindings/github.com/sigkill/sigcourse/internal/community/service";
import { useLocale } from "../lib/locale";
import { playBroadcast } from "../lib/sound";

const SEEN_KEY = "sigcourse.broadcasts.seen";
const POLL_MS = 15000;

function loadSeen(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

function saveSeen(seen: Set<string>): void {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-100)));
  } catch {
    // persistencia best-effort
  }
}

function Overlay({
  z,
  title,
  tone,
  children,
}: {
  z: string;
  title: string;
  tone: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`fixed inset-0 ${z} flex items-center justify-center bg-bg/90 p-4`} role="dialog" aria-modal="true">
      <div className={`w-full max-w-md border ${tone} bg-panel p-4 term-panel`}>
        <p className="mb-2 border-b border-dim/40 pb-1 text-xs tracking-wide">{title}</p>
        {children}
      </div>
    </div>
  );
}

/**
 * Vigila sanciones (mute/kick/ban) y avisos globales del staff.
 * Se monta dentro del Workspace y consulta cada 15 s.
 */
export function ModerationGate({ onLogout }: { onLogout: () => void }) {
  const { t } = useLocale();
  const [sanction, setSanction] = useState<Sanction | null>(null);
  const [queue, setQueue] = useState<Broadcast[]>([]);
  const [broadcast, setBroadcast] = useState<Broadcast | null>(null);
  const seen = useRef<Set<string>>(loadSeen());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    async function poll() {
      try {
        const current = await CommunityAPI.MyActiveSanction();
        if (alive) setSanction(current ?? null);
      } catch {
        // sin conexión: se reintenta
      }
      try {
        const list = await CommunityAPI.ListBroadcasts(5);
        const fresh = (Array.isArray(list) ? list : []).filter((b) => !seen.current.has(b.id));
        if (fresh.length > 0) {
          for (const b of fresh) seen.current.add(b.id);
          saveSeen(seen.current);
          if (alive) {
            setQueue((prev) => [...prev, ...fresh]);
            playBroadcast();
          }
        }
      } catch {
        // sin conexión: se reintenta
      }
    }
    void poll();
    const id = window.setInterval(() => { void poll(); }, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    if (broadcast || queue.length === 0) return;
    const [next, ...rest] = queue;
    setBroadcast(next ?? null);
    setQueue(rest);
  }, [broadcast, queue]);

  async function dismissKick() {
    if (busy) return;
    setBusy(true);
    try {
      if (sanction) await CommunityAPI.AckSanction(sanction.id);
    } catch {
      // el kick expira solo
    } finally {
      setBusy(false);
      setSanction(null);
      onLogout();
    }
  }

  const until = sanction?.expires_at
    ? new Date(sanction.expires_at).toLocaleString()
    : t("permanente", "permanent");

  return (
    <>
      {sanction?.kind === "mute" ? (
        <div className="fixed bottom-4 left-4 z-40 max-w-sm border border-amber/60 bg-bg/95 p-2 text-[11px] text-amber">
          {t("estás silenciado", "you are muted")} · {t("hasta", "until")}: {until}
          {sanction.reason ? <span className="block text-dim">{t("motivo", "reason")}: {sanction.reason}</span> : null}
        </div>
      ) : null}

      {broadcast ? (
        <Overlay z="z-[85]" title={`[ ${t("AVISO DEL EQUIPO", "TEAM ANNOUNCEMENT")} ]`} tone="border-primary/60 text-primary">
          <p className="text-text text-sm whitespace-pre-wrap break-words">{broadcast.message}</p>
          <p className="mt-2 text-[10px] text-dim">
            {broadcast.kind} · {broadcast.author_apodo} · {new Date(broadcast.created_at).toLocaleTimeString()}
          </p>
          <div className="mt-3 text-right">
            <button
              type="button"
              className="border border-primary/60 px-2 py-1 text-[11px] text-primary hover:bg-primary/10"
              onClick={() => { setBroadcast(null); }}
            >
              {t("cerrar", "close")}
            </button>
          </div>
        </Overlay>
      ) : null}

      {sanction?.kind === "ban" ? (
        <Overlay z="z-[90]" title={`[ ${t("CUENTA BANEADA", "ACCOUNT BANNED")} ]`} tone="border-danger/70 text-danger">
          <p className="text-text text-xs">{t("tu cuenta fue baneada por el staff.", "your account was banned by the staff.")}</p>
          {sanction.reason ? <p className="mt-1 text-dim text-[11px]">{t("motivo", "reason")}: {sanction.reason}</p> : null}
          <p className="mt-1 text-dim text-[11px]">{t("hasta", "until")}: {until}</p>
          <div className="mt-3 text-right">
            <button type="button" className="border border-danger/70 px-2 py-1 text-[11px] text-danger hover:bg-danger/10" onClick={onLogout}>
              {t("cerrar sesión", "sign out")}
            </button>
          </div>
        </Overlay>
      ) : null}

      {sanction?.kind === "kick" ? (
        <Overlay z="z-[90]" title={`[ ${t("EXPULSADO DEL CHAT", "REMOVED FROM CHAT")} ]`} tone="border-amber/70 text-amber">
          <p className="text-text text-xs">{t("el staff te expulsó de la sesión.", "the staff removed you from the session.")}</p>
          {sanction.reason ? <p className="mt-1 text-dim text-[11px]">{t("motivo", "reason")}: {sanction.reason}</p> : null}
          <div className="mt-3 text-right">
            <button
              type="button"
              disabled={busy}
              className="border border-amber/70 px-2 py-1 text-[11px] text-amber hover:bg-amber/10 disabled:opacity-40"
              onClick={() => { void dismissKick(); }}
            >
              {t("salir", "sign out")}
            </button>
          </div>
        </Overlay>
      ) : null}
    </>
  );
}
