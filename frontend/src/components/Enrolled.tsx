import { useCallback, useEffect, useState } from "react";
import * as CatalogAPI from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/service";
import type { Enrollment } from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/models";
import { categoryLabel, difficultyLabel, langLabel } from "../lib/labels";
import { useLocale } from "../lib/locale";
import { Button, Empty, Panel } from "./ui";

function statusLabel(status: string, locale: "es" | "en"): string {
  if (locale === "en") return status;
  if (status === "active") return "activo";
  if (status === "completed") return "completado";
  if (status === "paused") return "en pausa";
  if (status === "dropped") return "dado de baja";
  return status;
}

function formatDate(raw: string, locale: "es" | "en"): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(locale === "en" ? "en-US" : "es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function Enrolled({
  onOpenCourse,
  onGoCatalog,
  onChanged,
}: {
  onOpenCourse: (courseID: string) => void;
  onGoCatalog: () => void;
  onChanged: () => void;
}) {
  const [items, setItems] = useState<Enrollment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showDropped, setShowDropped] = useState(false);
  const { t, locale } = useLocale();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await CatalogAPI.ListEnrollments();
      setItems(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const droppedCount = items.filter((e) => e.status === "dropped").length;
  const visible = items.filter((e) => showDropped || e.status !== "dropped");

  async function drop(courseID: string) {
    if (busy) return;
    setBusy(courseID);
    setError(null);
    try {
      await CatalogAPI.Unenroll(courseID);
      setConfirming(null);
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function reenroll(courseID: string) {
    if (busy) return;
    setBusy(courseID);
    setError(null);
    try {
      await CatalogAPI.Enroll(courseID);
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <Panel title={`${t("MIS CURSOS", "MY COURSES")} :: ${String(items.filter((e) => e.status !== "dropped").length).padStart(2, "0")}`}>
        {error ? <p className="text-danger text-xs">error: {error}</p> : null}
        {loading ? <p className="text-dim text-xs animate-pulse">{t("cargando inscripciones...", "loading enrollments...")}</p> : null}
        {!loading && visible.length === 0 ? (
          <Empty>
            <span className="block mb-3">todavia no estas inscrito en ningun curso.</span>
            <Button variant="primary" onClick={onGoCatalog}>{t("explorar catalogo", "explore catalog")} &gt;</Button>
          </Empty>
        ) : (
          <div className="divide-y divide-dim/20">
            {visible.map((e, i) => {
              const dropped = e.status === "dropped";
              return (
                <div key={e.id} className="flex items-center gap-3 py-2.5 text-xs term-line px-1 hover:bg-primary/5">
                  <span className="text-dim w-8 shrink-0">{String(i + 1).padStart(3, "0")}</span>
                  <div className="flex-1 min-w-0">
                    <button className="block w-full text-left text-text hover:text-primary truncate" onClick={() => { onOpenCourse(e.course.id); }}>
                      {e.course.title}
                    </button>
                    <div className="flex gap-3 text-[10px] text-dim/80 mt-0.5">
                      <span>{langLabel(e.course.lang)}</span>
                      <span>{categoryLabel(e.course.category)}</span>
                      <span>{difficultyLabel(e.course.difficulty)}</span>
                      <span className="hidden md:inline">{t("alta:", "since:")} {formatDate(e.started_at, locale)}</span>
                    </div>
                  </div>
                  <span className={`w-20 text-right shrink-0 ${dropped ? "text-dim/60" : "text-primary"}`}>{statusLabel(e.status, locale)}</span>
                  <span className="shrink-0 flex items-center gap-1">
                    {dropped ? (
                      <Button variant="primary" disabled={busy !== null} onClick={() => { void reenroll(e.course.id); }}>
                        inscribirme de nuevo
                      </Button>
                    ) : confirming === e.id ? (
                      <>
                        <span className="text-danger text-[10px] mr-1">{t("confirmar baja?", "confirm unenroll?")}</span>
                        <Button variant="danger" disabled={busy !== null} onClick={() => { void drop(e.course.id); }}>
                          {busy === e.course.id ? "..." : t("si", "yes")}
                        </Button>
                        <Button disabled={busy !== null} onClick={() => { setConfirming(null); }}>{t("no", "no")}</Button>
                      </>
                    ) : (
                      <>
                        <Button variant="primary" onClick={() => { onOpenCourse(e.course.id); }}>{t("abrir", "open")}</Button>
                        <Button disabled={busy !== null} onClick={() => { setConfirming(e.id); }}>{t("darse de baja", "unenroll")}</Button>
                      </>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {droppedCount > 0 ? (
          <div className="mt-2 pt-2 border-t border-dim/20">
            <button
              className="text-[10px] text-dim hover:text-primary"
              onClick={() => { setShowDropped((v) => !v); }}
            >
              {showDropped ? `[ - ] ${t("ocultar dados de baja", "hide dropped")}` : `[ + ] ${t("mostrar dados de baja", "show dropped")} (${String(droppedCount)})`}
            </button>
          </div>
        ) : null}
      </Panel>
    </div>
  );
}
