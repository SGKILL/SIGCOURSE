import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Release } from "../../bindings/github.com/sigkill/sigcourse/internal/update/models";
import * as UpdateAPI from "../../bindings/github.com/sigkill/sigcourse/internal/update/service";
import { notesFor } from "../lib/changelog";
import { useLocale } from "../lib/locale";

const SEEN_KEY = "sigcourse.version.seen";

function emptyRelease(version: string): Release {
  return { version, notes: "", url: "" };
}

/**
 * Aviso de actualización y changelog de una sola vez.
 * El changelog se muestra cuando la versión del binario difiere de la última
 * que el usuario ya vio en este equipo.
 */
export function UpdateBanner() {
  const { t, locale } = useLocale();
  const [current, setCurrent] = useState("");
  const [release, setRelease] = useState<Release | null>(null);
  const [changelog, setChangelog] = useState<Release | null>(null);
  const [open, setOpen] = useState(false);
  const [selfUpdate, setSelfUpdate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const current = await UpdateAPI.CurrentVersion();
        setCurrent(current);
        const rel = await UpdateAPI.Check().catch(() => null);
        const seen = localStorage.getItem(SEEN_KEY);
        if (seen && seen !== current) {
          setChangelog(rel?.version === current ? rel : emptyRelease(current));
          localStorage.setItem(SEEN_KEY, current);
        } else if (!seen) {
          localStorage.setItem(SEEN_KEY, current);
        }
        const canSelf = await UpdateAPI.CanSelfUpdate();
        setSelfUpdate(canSelf);
        if (rel && (await UpdateAPI.Available(rel))) setRelease(rel);
      } catch {
        // sin red o sin release: no molesta al usuario
      }
    })();
  }, []);

  const modal = changelog ?? (open ? release : null);

  useEffect(() => {
    if (!modal) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setMessage("");
      setChangelog(null);
      setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); };
  }, [modal]);

  function closeModal() {
    setMessage("");
    setChangelog(null);
    setOpen(false);
  }

  async function apply() {
    if (!release) return;
    setBusy(true);
    setMessage("");
    setDone(false);
    try {
      const result = await UpdateAPI.Apply();
      if (result?.restart) {
        setDone(true);
        setMessage(t(`Actualizado a v${result.version}. Reinicia la app para usarla.`, `Updated to v${result.version}. Restart the app to use it.`));
      } else {
        setMessage(t(`Ya estás en v${result?.version ?? release.version}.`, `You are already on v${result?.version ?? release.version}.`));
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function copyURL() {
    if (!release?.url) return;
    try {
      await navigator.clipboard.writeText(release.url);
      setMessage(t("enlace copiado.", "link copied."));
    } catch {
      setMessage(release.url);
    }
  }

  const localNotes = modal ? notesFor(modal.version, locale) : "";
  const notes = modal && modal.notes.trim().length > 0 ? modal.notes : localNotes;

  return (
    <>
      {current ? <span className="text-dim">v{current}</span> : null}
      {release ? (
        <button
          type="button"
          onClick={() => { setMessage(""); setChangelog(null); setOpen(true); }}
          className="border border-primary/60 px-2 py-0.5 text-[10px] text-primary hover:bg-primary/10 term-glow"
        >
          [ {t("actualización", "update")} v{release.version} ]
        </button>
      ) : null}

      {modal
        ? createPortal(
            <div
              className="fixed inset-0 z-[80] flex items-center justify-center bg-bg/80 p-4"
              role="dialog"
              aria-modal="true"
              onClick={closeModal}
            >
              <div
                className="w-full max-w-lg border border-primary/50 bg-panel p-4 shadow-[0_0_24px_rgb(var(--primary)/0.25)]"
                onClick={(e) => { e.stopPropagation(); }}
              >
                <div className="mb-2 flex items-center justify-between border-b border-dim/40 pb-1">
                  <span className="text-primary text-xs">
                    {changelog
                      ? t(`novedades de v${modal.version}`, `what's new in v${modal.version}`)
                      : t(`actualización disponible: v${modal.version}`, `update available: v${modal.version}`)}
                  </span>
                  <button type="button" className="text-dim hover:text-text" aria-label={t("cerrar", "close")} onClick={closeModal}>x</button>
                </div>
                <div className="max-h-64 overflow-auto whitespace-pre-wrap text-xs text-text/90">
                  {notes.length > 0 ? notes : t("sin notas de la versión.", "no release notes.")}
                </div>
                {message ? <p className="mt-2 text-[11px] text-primary">{message}</p> : null}
                {release && !changelog ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {selfUpdate && !done ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => { void apply(); }}
                        className="border border-primary px-2 py-1 text-[11px] text-primary hover:bg-primary/10 disabled:opacity-40"
                      >
                        {busy ? t("descargando...", "downloading...") : t("actualizar ahora", "update now")}
                      </button>
                    ) : (
                      <button type="button" onClick={() => { void copyURL(); }} className="border border-primary px-2 py-1 text-[11px] text-primary hover:bg-primary/10">
                        {t("copiar enlace de descarga", "copy download link")}
                      </button>
                    )}
                    {release.url ? <span className="break-all text-[10px] text-dim">{release.url}</span> : null}
                    <button type="button" className="ml-auto text-[11px] text-dim hover:text-text" onClick={() => { setOpen(false); }}>
                      {t("más tarde", "later")}
                    </button>
                  </div>
                ) : (
                  <div className="mt-3 text-right">
                    <button type="button" className="border border-dim/60 px-2 py-1 text-[11px] text-dim hover:text-text" onClick={closeModal}>
                      {t("cerrar", "close")}
                    </button>
                  </div>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
