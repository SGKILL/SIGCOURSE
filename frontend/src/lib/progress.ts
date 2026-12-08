import type { Progress } from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/models";

export interface LessonProgress {
  position: number;
  duration: number;
  completed: boolean;
}

/** Un video se considera completo al terminar o al llegar al final (±3s). */
export function lessonProgress(kind: string, position: number, duration: number): LessonProgress {
  const pos = Math.max(0, position);
  const dur = Math.max(0, duration);
  const completed = kind === "video_completed" || (dur > 0 && pos >= dur - 3);
  return { position: pos, duration: dur, completed };
}

export function courseCompletion(progress: Record<string, LessonProgress>, total: number): { done: number; total: number; pct: number; bar: string } {
  const done = Object.values(progress).filter((p) => p.completed).length;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  const cells = 12;
  const filled = Math.round((pct / 100) * cells);
  return { done, total, pct, bar: "█".repeat(filled) + "░".repeat(cells - filled) };
}

export function numField(meta: Progress["meta"], key: string): number {
  if (!meta) return 0;
  const raw: unknown = meta[key];
  return typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
}

export interface ProgressSummary {
  lessons: number;
  courses: number;
  watchedSeconds: number;
  completed: number;
  recent: { lessonID: string; courseID: string; kind: string; position: number; at: string }[];
}

/**
 * Resume los eventos de progreso: posición máxima por lección (para tiempo visto),
 * cursos con actividad, lecciones completadas y la actividad más reciente.
 */
export function summarizeProgress(rows: Progress[], recentLimit = 10): ProgressSummary {
  const maxByLesson = new Map<string, number>();
  const courses = new Set<string>();
  const completed = new Set<string>();
  const recent: ProgressSummary["recent"] = [];

  for (const row of rows) {
    if (row.course_id) courses.add(row.course_id);
    if (!row.lesson_id) continue;
    const position = numField(row.meta, "position_s");
    maxByLesson.set(row.lesson_id, Math.max(maxByLesson.get(row.lesson_id) ?? 0, position));
    if (row.kind === "video_completed") completed.add(row.lesson_id);
    if (recent.length < recentLimit) {
      recent.push({
        lessonID: row.lesson_id,
        courseID: row.course_id,
        kind: row.kind,
        position,
        at: row.created_at,
      });
    }
  }

  let watchedSeconds = 0;
  for (const seconds of maxByLesson.values()) watchedSeconds += seconds;

  return { lessons: maxByLesson.size, courses: courses.size, watchedSeconds, completed: completed.size, recent };
}

export function fmtDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "00m";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${String(h)}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${String(m)}m ${String(s).padStart(2, "0")}s`;
  return `${String(s)}s`;
}
