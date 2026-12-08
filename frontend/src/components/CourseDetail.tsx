import { useCallback, useEffect, useState } from "react";
import * as CatalogAPI from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/service";
import * as ExamAPI from "../../bindings/github.com/sigkill/sigcourse/internal/exam/service";
import * as LabAPI from "../../bindings/github.com/sigkill/sigcourse/internal/lab/service";
import * as MetricsAPI from "../../bindings/github.com/sigkill/sigcourse/internal/metrics/service";
import type { LabSession as LabSessionModel, LabSummary } from "../../bindings/github.com/sigkill/sigcourse/internal/lab/models";
import type { Attempt, ExamSummary } from "../../bindings/github.com/sigkill/sigcourse/internal/exam/models";
import * as Player from "../../bindings/github.com/sigkill/sigcourse/internal/player/service";
import type { Status } from "../../bindings/github.com/sigkill/sigcourse/internal/proxy/models";
import type { Course, Lesson, ModuleWithLessons } from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/models";
import { categoryLabel, difficultyLabel, langLabel } from "../lib/labels";
import { useLocale } from "../lib/locale";
import { courseCompletion, lessonProgress, numField } from "../lib/progress";
import type { LessonProgress } from "../lib/progress";
import { Button, Empty, Panel } from "./ui";
import { Exam } from "./Exam";
import { LabTerminal } from "./LabTerminal";
import { VideoPlayer } from "./VideoPlayer";
import type { ProgressReport } from "./VideoPlayer";

function mmss(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function CourseDetail({
  courseID,
  onBack,
  onEnrolled,
}: {
  courseID: string;
  onBack: () => void;
  onEnrolled?: () => void;
}) {
  const [course, setCourse] = useState<Course | null>(null);
  const [modules, setModules] = useState<ModuleWithLessons[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Lesson | null>(null);
  const [resumeAt, setResumeAt] = useState(0);
  const [streamURL, setStreamURL] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [loadingStream, setLoadingStream] = useState(false);
  const [progress, setProgress] = useState<Record<string, LessonProgress>>({});
  const [progressError, setProgressError] = useState<string | null>(null);
  const [download, setDownload] = useState<Status | null>(null);
  const [enrolled, setEnrolled] = useState<boolean | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [exams, setExams] = useState<ExamSummary[]>([]);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [examError, setExamError] = useState<string | null>(null);
  const [startingExam, setStartingExam] = useState<string | null>(null);
  const [labs, setLabs] = useState<LabSummary[]>([]);
  const [labAvailable, setLabAvailable] = useState<boolean | null>(null);
  const [labMessage, setLabMessage] = useState("");
  const [labSession, setLabSession] = useState<LabSessionModel | null>(null);
  const [labError, setLabError] = useState<string | null>(null);
  const [startingLab, setStartingLab] = useState<string | null>(null);
  const { t, locale } = useLocale();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await CatalogAPI.GetCourse(courseID);
      const [c, mods] = result;
      setCourse(c);
      setModules(Array.isArray(mods) ? mods : []);
      void MetricsAPI.Event("course_open", courseID, "").catch(() => undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [courseID]);

  const loadProgress = useCallback(async () => {
    try {
      const rows = await Player.ListProgress(courseID);
      const map: Record<string, LessonProgress> = {};
      for (const row of rows ?? []) {
        if (!row.lesson_id || map[row.lesson_id]) continue; // el primero es el más nuevo
        map[row.lesson_id] = lessonProgress(row.kind, numField(row.meta, "position_s"), numField(row.meta, "duration_s"));
      }
      setProgress(map);
    } catch {
      // el progreso es best-effort, no bloquea el curso
    }
  }, [courseID]);

  useEffect(() => {
    void load();
    void loadProgress();
  }, [load, loadProgress]);

  useEffect(() => {
    let alive = true;
    void ExamAPI.ListCourseExams(courseID)
      .then((list) => { if (alive) setExams(Array.isArray(list) ? list : []); })
      .catch(() => { if (alive) setExams([]); });
    return () => { alive = false; };
  }, [courseID]);

  useEffect(() => {
    let alive = true;
    void LabAPI.Available()
      .then(([ok, msg]) => {
        if (!alive) return;
        setLabAvailable(ok);
        setLabMessage(msg);
      })
      .catch(() => { if (alive) setLabAvailable(false); });
    void LabAPI.ListCourseLabs(courseID)
      .then((list) => { if (alive) setLabs(Array.isArray(list) ? list : []); })
      .catch(() => { if (alive) setLabs([]); });
    return () => { alive = false; };
  }, [courseID]);

  async function startLab(id: string) {
    if (startingLab) return;
    setStartingLab(id);
    setLabError(null);
    try {
      const session = await LabAPI.StartLab(id);
      if (session) {
        setLabSession(session);
        void MetricsAPI.Event("lab_attempt", courseID, "").catch(() => undefined);
      }
    } catch (e) {
      setLabError(e instanceof Error ? e.message : String(e));
    } finally {
      setStartingLab(null);
    }
  }

  async function startExam(id: string) {
    if (startingExam) return;
    setStartingExam(id);
    setExamError(null);
    try {
      const a = await ExamAPI.StartExam(id);
      if (a) setAttempt(a);
    } catch (e) {
      setExamError(e instanceof Error ? e.message : String(e));
    } finally {
      setStartingExam(null);
    }
  }

  useEffect(() => {
    let alive = true;
    void CatalogAPI.ListEnrollments()
      .then((list) => {
        if (!alive) return;
        setEnrolled((list ?? []).some((e) => e.course.id === courseID && e.status !== "dropped"));
      })
      .catch(() => {
        if (alive) setEnrolled(null);
      });
    return () => { alive = false; };
  }, [courseID]);

  async function enroll() {
    if (enrolling) return;
    setEnrolling(true);
    setEnrollError(null);
    try {
      await CatalogAPI.Enroll(courseID);
      setEnrolled(true);
      onEnrolled?.();
    } catch (e) {
      setEnrollError(e instanceof Error ? e.message : String(e));
    } finally {
      setEnrolling(false);
    }
  }

  // mientras hay una lección abierta, mostramos el avance de la descarga local
  useEffect(() => {
    if (!selected) {
      setDownload(null);
      return;
    }
    const lessonID = selected.id;
    let alive = true;
    async function tick() {
      try {
        const st = await Player.StreamStatus(lessonID);
        if (alive) setDownload(st);
      } catch {
        // el estado de descarga es informativo
      }
    }
    void tick();
    const id = window.setInterval(() => { void tick(); }, 1000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [selected]);

  async function selectLesson(lesson: Lesson) {
    setSelected(lesson);
    setStreamURL(null);
    setStreamError(null);
    setProgressError(null);
    setResumeAt(progress[lesson.id]?.position ?? 0);
    if (enrolled === false) {
      setLoadingStream(false);
      return;
    }
    setLoadingStream(true);
    try {
      const url = await Player.StreamURL(lesson.id);
      if (!url) throw new Error("sin URL local");
      setStreamURL(url);
    } catch (e) {
      setStreamError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingStream(false);
    }
  }

  function handleProgress(report: ProgressReport) {
    if (!selected) return;
    setProgress((prev) => ({
      ...prev,
      [selected.id]: lessonProgress(report.kind, report.positionS, report.durationS),
    }));
    void Player.RecordProgress(courseID, selected.id, report.kind, report.positionS, report.durationS).catch(
      (e: unknown) => { setProgressError(e instanceof Error ? e.message : String(e)); },
    );
    if (report.kind === "video_completed") {
      void MetricsAPI.Event("lesson_complete", courseID, selected.id).catch(() => undefined);
    }
  }

  const totalLessons = modules.reduce((acc, m) => acc + (m.lessons?.length ?? 0), 0);
  const completion = courseCompletion(progress, totalLessons);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Button onClick={onBack}>&lt; {t("volver", "back")}</Button>
        <span className="text-dim text-[11px]">{t("CATALOGO", "CATALOG")} / {courseID.slice(0, 8)}</span>
      </div>

      {error ? <p className="text-danger text-xs">error: {error}</p> : null}
      {loading ? <p className="text-dim text-xs">{t("cargando curso...", "loading course...")}</p> : null}

      {course ? (
        <Panel title={`${t("CURSO", "COURSE")}: ${course.slug}`}>
          <div className="space-y-2">
            <h2 className="text-primary text-sm">{course.title}</h2>
            <p className="text-text text-xs">{course.description}</p>
            <div className="flex gap-4 text-[11px] text-dim">
              <span>{t("idioma:", "language:")} {langLabel(course.lang, locale)}</span>
              <span>{t("categoria:", "category:")} {categoryLabel(course.category, locale)}</span>
              <span>{t("dificultad:", "difficulty:")} {difficultyLabel(course.difficulty, locale)}</span>
            </div>
          </div>
        </Panel>
      ) : null}

      {exams.length > 0 ? (
        <Panel title={t("EXAMENES", "EXAMS")}>
          {examError ? <p className="text-danger text-xs">error: {examError}</p> : null}
          <div className="divide-y divide-dim/15">
            {exams.map((ex) => (
              <div key={ex.id} className="flex items-center gap-3 py-2 text-xs px-1">
                <span className="text-text flex-1 truncate">{ex.title}</span>
                <span className="text-dim text-[10px] shrink-0">{ex.duration_min} min · {t("minimo", "pass")} {ex.pass_score}</span>
                <Button variant="primary" disabled={startingExam !== null} onClick={() => { void startExam(ex.id); }}>
                  {startingExam === ex.id ? t("abriendo...", "opening...") : t("rendir", "take exam")}
                </Button>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}

      {labs.length > 0 || labAvailable === false ? (
        <Panel title={t("LABS", "LABS")}>
          {labAvailable === false ? (
            <p className="text-amber text-xs">{labMessage || "firejail no está instalado: los labs quedan deshabilitados."}</p>
          ) : null}
          {labError ? <p className="text-danger text-xs">error: {labError}</p> : null}
          <div className="divide-y divide-dim/15">
            {labs.map((lb) => (
              <div key={lb.id} className="flex items-center gap-3 py-2 text-xs px-1">
                <span className="text-text flex-1 truncate">{lb.title}</span>
                <span className="text-dim text-[10px] shrink-0">{lb.time_limit_min} min</span>
                <Button
                  variant="primary"
                  disabled={labAvailable !== true || startingLab !== null}
                  onClick={() => { void startLab(lb.id); }}
                >
                  {startingLab === lb.id ? t("abriendo...", "opening...") : t("abrir terminal", "open terminal")}
                </Button>
              </div>
            ))}
          </div>
          {labAvailable === true && labs.length === 0 ? <p className="text-dim text-xs">{t("este curso no tiene labs todavía.", "this course has no labs yet.")}</p> : null}
        </Panel>
      ) : null}
      {labSession ? <LabTerminal session={labSession} onClose={() => { setLabSession(null); }} /> : null}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-1">
          <Panel title={t("INDICE", "INDEX")}>
            {totalLessons > 0 ? (
              <div className="mb-2 space-y-0.5">
                <p className="text-[10px] text-dim/70">
                  {t("completadas:", "completed:")} {completion.done}/{completion.total} ({completion.pct}%)
                </p>
                <pre className="text-[10px] text-primary/70">{`[${completion.bar}]`}</pre>
              </div>
            ) : null}
            {modules.length === 0 && !loading ? (
              <Empty>{t("este curso no tiene modulos cargados todavia", "this course has no modules yet")}</Empty>
            ) : (
              <div className="space-y-3">
                {modules.map((m) => (
                  <div key={m.module.id}>
                    <p className="text-primary text-[11px] mb-1">
                      {String(m.module.position).padStart(2, "0")}. {m.module.title}
                    </p>
                    <div className="space-y-0.5">
                      {(m.lessons ?? []).map((l) => {
                        const pr = progress[l.id];
                        return (
                          <button
                            key={l.id}
                            className={`flex items-center gap-1 w-full text-left text-[11px] px-2 py-1 border-l ${
                              selected?.id === l.id ? "border-primary text-primary bg-primary/5" : "border-dim/40 text-dim hover:text-text"
                            }`}
                            onClick={() => { void selectLesson(l); }}
                          >
                            <span className="shrink-0">{pr?.completed ? "✓" : l.kind === "video" ? "▶" : "≡"}</span>
                            <span className={`flex-1 truncate ${pr?.completed ? "text-primary/80" : ""}`}>{l.title}</span>
                            {pr?.completed ? (
                              <span className="text-primary shrink-0">ok</span>
                            ) : pr ? (
                              <span className="text-primary/70 shrink-0">{mmss(pr.position) || "●"}</span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
        <div className="lg:col-span-2">
          <Panel title="PLAYER">
            {selected ? (
              <div className="space-y-2">
                {loadingStream ? <p className="text-dim text-xs animate-pulse">{t("preparando stream local...", "preparing local stream...")}</p> : null}
                {streamError ? <p className="text-danger text-xs">error: {streamError}</p> : null}
                {progressError ? <p className="text-danger text-[10px]">{t("progreso:", "progress:")} {progressError}</p> : null}
                {progress[selected.id]?.completed ? (
                  <p className="text-primary text-[10px]">✓ {t("lección completada", "lesson completed")}</p>
                ) : null}
                {enrolled === false ? (
                  <div className="aspect-video border border-dim/40 bg-black flex items-center justify-center">
                    <div className="text-center space-y-2 px-4">
                      <p className="text-amber text-xs">{t("no estas inscripto en este curso.", "you are not enrolled in this course.")}</p>
                      <p className="text-dim text-[10px]">{t("inscribite para poder ver las lecciones.", "enroll to watch the lessons.")}</p>
                      {enrollError ? <p className="text-danger text-[10px]">error: {enrollError}</p> : null}
                      <Button variant="primary" disabled={enrolling} onClick={() => { void enroll(); }}>
                        {enrolling ? t("inscribiendo...", "enrolling...") : t("inscribirme", "enroll")}
                      </Button>
                    </div>
                  </div>
                ) : null}
                {streamURL && enrolled !== false ? (
                  <VideoPlayer
                    key={selected.id}
                    src={streamURL}
                    title={selected.title}
                    startAt={resumeAt}
                    onProgress={handleProgress}
                    download={download}
                  />
                ) : null}
              </div>
            ) : (
              <div className="aspect-video border border-dim/40 bg-black flex items-center justify-center">
                <p className="text-dim text-xs">{t("selecciona una leccion del indice", "select a lesson from the index")}</p>
              </div>
            )}
          </Panel>
        </div>
      </div>
      {attempt ? <Exam attempt={attempt} courseID={courseID} onClose={() => { setAttempt(null); }} /> : null}
    </div>
  );
}
