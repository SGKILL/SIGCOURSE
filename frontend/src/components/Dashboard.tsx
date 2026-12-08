import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "../../bindings/github.com/sigkill/sigcourse/internal/auth/models";
import type { Course, Enrollment } from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/models";
import * as CatalogAPI from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/service";
import { interestsLabel } from "../lib/categories";
import { useLocale } from "../lib/locale";
import { categoryLabel } from "../lib/labels";
import { buildStudyPath, coursesFromLevel, nextCourse, pathCourses } from "../lib/path";
import type { PathStage } from "../lib/path";
import { Button, Panel } from "./ui";

type View = "catalog" | "enrolled" | "settings";

const STAGE_EN: Record<string, string> = {
  fundamentos: "foundations",
  intermedios: "intermediate",
  avanzados: "advanced",
  otros: "other",
};

export function Dashboard({
  session,
  enrolledCount,
  onNavigate,
  onOpenCourse,
  onEnrolled,
}: {
  session: Session;
  enrolledCount: number | null;
  onNavigate: (v: View) => void;
  onOpenCourse: (courseID: string) => void;
  onEnrolled: () => void;
}) {
  const meta = session.user.user_metadata;
  const fallback = session.user.email.split("@")[0] ?? "operador";
  const apodo = meta.apodo.length > 0 ? meta.apodo : fallback;
  const interests = useMemo(() => meta.intereses ?? [], [meta.intereses]);
  // sin preferencia guardada, la app y el contenido del origen son en español
  const idioma = meta.idioma.length > 0 ? meta.idioma : "ES";
  const { t, locale } = useLocale();

  const [courses, setCourses] = useState<Course[]>([]);
  const [enrolled, setEnrolled] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(interests.length > 0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [level, setLevel] = useState<string>(() => {
    try {
      return localStorage.getItem("sigcourse.path.level") ?? "beginner";
    } catch {
      return "beginner";
    }
  });

  const load = useCallback(async () => {
    if (interests.length === 0) {
      setCourses([]);
      setEnrolled(new Set());
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [recs, items] = await Promise.all([
        CatalogAPI.Recommend(interests, idioma),
        CatalogAPI.ListEnrollments(),
      ]);
      setCourses(Array.isArray(recs) ? recs : []);
      setEnrolled(new Set((Array.isArray(items) ? items : []).filter((e: Enrollment) => e.status !== "dropped").map((e: Enrollment) => e.course.id)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [interests, idioma]);

  useEffect(() => {
    void load();
  }, [load]);

  async function enroll(ids: string[]) {
    if (ids.length === 0 || busy) return;
    setBusy(true);
    setNotice(null);
    let done = 0;
    let failed = 0;
    for (const id of ids) {
      try {
        await CatalogAPI.Enroll(id);
        done++;
      } catch {
        failed++;
      }
    }
    setBusy(false);
    setNotice(
      locale === "en"
        ? `${String(done)} course(s) enrolled${failed > 0 ? `, ${String(failed)} failed` : ""}.`
        : `${String(done)} curso(s) inscritos${failed > 0 ? `, ${String(failed)} fallaron` : ""}.`,
    );
    await load();
    onEnrolled();
  }

  const stages = buildStudyPath(courses);
  const all = pathCourses(stages);
  const next = nextCourse(stages, enrolled, level);
  const pending = coursesFromLevel(stages, level).filter((c) => !enrolled.has(c.id));
  const LEVELS = [
    { id: "beginner", label: t("basico", "basic") },
    { id: "intermediate", label: t("intermedio", "intermediate") },
    { id: "advanced", label: t("avanzado", "advanced") },
  ];

  function pickLevel(id: string) {
    setLevel(id);
    try {
      localStorage.setItem("sigcourse.path.level", id);
    } catch {
      // persistencia best-effort
    }
  }
  const position = new Map(all.map((c, i) => [c.id, i + 1]));

  function stageLabel(stage: PathStage): string {
    const m = /etapa (\d+) · (.+)/.exec(stage.label);
    const num = m?.[1] ?? "";
    const name = m?.[2] ?? stage.label;
    return `${t("etapa", "stage")} ${num} · ${locale === "en" ? (STAGE_EN[name] ?? name) : name}`;
  }

  return (
    <div className="space-y-4">
      <Panel title={t("SISTEMA", "SYSTEM")}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
          <div>
            <p className="text-dim text-[10px] uppercase tracking-wider">{t("operador", "operator")}</p>
            <p className="text-primary">{apodo}</p>
          </div>
          <div>
            <p className="text-dim text-[10px] uppercase tracking-wider">{t("estado", "status")}</p>
            <p className="text-primary">{t("conectado / aal2", "connected / aal2")}</p>
          </div>
          <div>
            <p className="text-dim text-[10px] uppercase tracking-wider">{t("cursos", "courses")}</p>
            <p className="text-primary">{enrolledCount === null ? "--" : String(enrolledCount).padStart(2, "0")}</p>
          </div>
          <div>
            <p className="text-dim text-[10px] uppercase tracking-wider">SIGTERM</p>
            <p className="text-dim">{t("modo guia activo", "guide mode active")}</p>
          </div>
        </div>
        <div className="mt-3 pt-2 border-t border-dim/20 flex items-center gap-2 text-[11px]">
          <span className="text-dim">{t("ruta:", "path:")}</span>
          <span className="text-text truncate">{interestsLabel(interests, locale)}</span>
          <button className="text-dim hover:text-primary ml-auto shrink-0" onClick={() => { onNavigate("settings"); }}>
            [ {t("editar", "edit")} ]
          </button>
        </div>
      </Panel>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <Panel title={t("RUTA DE ESTUDIO", "STUDY PATH")}>
            {interests.length === 0 ? (
              <div className="text-xs text-dim space-y-3 py-2">
                <p>{t("tu ruta se arma con tus intereses.", "your path is built from your interests.")}</p>
                <p className="text-dim/70">{t("elige al menos un área y te ofrezco los cursos en orden.", "pick at least one area and I'll offer the courses in order.")}</p>
                <Button variant="primary" onClick={() => { onNavigate("settings"); }}>{t("elegir intereses", "choose interests")} &gt;</Button>
              </div>
            ) : (
              <>
                <p className="text-dim text-[11px] mb-2">
                  {t("armada para:", "built for:")} <span className="text-text">{interestsLabel(interests, locale)}</span>
                </p>
                <div className="flex flex-wrap items-center gap-1 mb-3 text-[10px]">
                  <span className="text-dim/70 mr-1">{t("empezar en:", "start at:")}</span>
                  {LEVELS.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      className={`border px-1.5 py-0.5 ${level === l.id ? "border-primary text-primary bg-primary/5" : "border-dim/40 text-dim hover:text-text"}`}
                      onClick={() => { pickLevel(l.id); }}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
                {loading ? <p className="text-dim text-xs animate-pulse">{t("armando ruta...", "building path...")}</p> : null}
                {error ? <p className="text-danger text-xs">error: {error}</p> : null}

                {next ? (
                  <div className="border border-primary/60 bg-primary/5 p-2 mb-3 text-xs">
                    <p className="text-primary mb-1">{t("oferta :: próximo curso", "offer :: next course")}</p>
                    <p className="text-text mb-2">{next.title}</p>
                    <div className="flex gap-2">
                      <Button variant="primary" disabled={busy} onClick={() => { void enroll([next.id]); }}>
                        {t("inscribirme", "enroll")}
                      </Button>
                      <Button onClick={() => { onOpenCourse(next.id); }}>{t("ver temario", "view syllabus")}</Button>
                    </div>
                  </div>
                ) : null}

                {!loading && !error && all.length === 0 ? (
                  <p className="text-dim text-xs">{t("no hay cursos para esos intereses todavía.", "no courses for those interests yet.")}</p>
                ) : null}

                {stages.map((stage) => (
                  <div key={stage.key} className="mb-3 last:mb-0">
                    <p className="text-primary/80 text-[10px] uppercase tracking-wider mb-1">
                      {stageLabel(stage)} <span className="text-dim/60">({stage.courses.length})</span>
                    </p>
                    <div className="divide-y divide-dim/15">
                      {stage.courses.map((c) => {
                        const isNext = next?.id === c.id;
                        const done = enrolled.has(c.id);
                        return (
                          <div
                            key={c.id}
                            className={`flex items-center gap-2 py-1.5 text-xs px-1 ${isNext ? "bg-primary/5" : ""}`}
                          >
                            <span className="text-dim w-7 shrink-0">
                              {String(position.get(c.id) ?? 0).padStart(2, "0")}
                            </span>
                            <button
                              className="flex-1 min-w-0 text-left truncate text-text hover:text-primary"
                              onClick={() => { onOpenCourse(c.id); }}
                            >
                              {isNext ? "▸ " : ""}{c.title}
                            </button>
                            <span className="text-[10px] text-dim/70 w-16 hidden md:inline truncate">{categoryLabel(c.category, locale)}</span>
                            {done ? (
                              <span className="text-primary text-[10px] w-16 text-right shrink-0">{t("inscrito", "enrolled")}</span>
                            ) : (
                              <span className="shrink-0">
                                <Button variant={isNext ? "primary" : "ghost"} disabled={busy} onClick={() => { void enroll([c.id]); }}>
                                  {t("inscribirme", "enroll")}
                                </Button>
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}

                {pending.length > 0 ? (
                  <div className="mt-3 pt-2 border-t border-dim/20 flex flex-wrap items-center gap-2">
                    <Button variant="primary" disabled={busy} onClick={() => { void enroll(pending.map((c) => c.id)); }}>
                      {busy ? t("procesando...", "processing...") : `${t("inscribirme a la ruta", "enroll in path")} (${String(pending.length)})`}
                    </Button>
                    <Button onClick={() => { onNavigate("enrolled"); }}>{t("ver mis cursos", "my courses")}</Button>
                  </div>
                ) : null}
                {notice ? <p className="text-primary text-[11px] mt-2">{notice}</p> : null}
              </>
            )}
          </Panel>
        </div>
        <div>
          <Panel title={t("ACCIONES", "ACTIONS")}>
            <div className="space-y-2 text-xs">
              <button className="block w-full text-left text-text hover:text-primary" onClick={() => { onNavigate("catalog"); }}>
                &gt; {t("explorar catalogo", "explore catalog")}
              </button>
              <button className="block w-full text-left text-text hover:text-primary" onClick={() => { onNavigate("enrolled"); }}>
                &gt; {t("mis cursos", "my courses")}{enrolledCount !== null && enrolledCount > 0 ? ` (${String(enrolledCount)})` : ""}
              </button>
              <button className="block w-full text-left text-text hover:text-primary" onClick={() => { onNavigate("settings"); }}>
                &gt; {t("ajustes", "settings")}
              </button>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
