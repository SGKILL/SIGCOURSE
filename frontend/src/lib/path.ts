import type { Course } from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/models";

export interface PathStage {
  key: string;
  label: string;
  courses: Course[];
}

const STAGE_ORDER: { key: string; label: string; difficulty: string }[] = [
  { key: "fundamentos", label: "etapa 1 · fundamentos", difficulty: "beginner" },
  { key: "intermedios", label: "etapa 2 · intermedios", difficulty: "intermediate" },
  { key: "avanzados", label: "etapa 3 · avanzados", difficulty: "advanced" },
];

const OTHER: PathStage = { key: "otros", label: "otros", courses: [] };

/**
 * Agrupa los cursos recomendados por etapa. No inventa cursos: deduplica por id,
 * ordena por título dentro de cada etapa y conserva el orden de dificultad.
 */
export function buildStudyPath(courses: Course[]): PathStage[] {
  const seen = new Set<string>();
  const stages = STAGE_ORDER.map((s) => ({ key: s.key, label: s.label, courses: [] as Course[] }));
  const other: Course[] = [];
  for (const c of courses) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    const idx = STAGE_ORDER.findIndex((s) => s.difficulty === c.difficulty.toLowerCase());
    if (idx >= 0) stages[idx]?.courses.push(c);
    else other.push(c);
  }
  for (const s of stages) {
    s.courses.sort((a, b) => a.title.localeCompare(b.title, "es"));
  }
  other.sort((a, b) => a.title.localeCompare(b.title, "es"));
  const out = stages.filter((s) => s.courses.length > 0);
  if (other.length > 0) out.push({ ...OTHER, courses: other });
  return out;
}

const RANK: Record<string, number> = { beginner: 0, intermediate: 1, advanced: 2 };

export function difficultyRank(difficulty: string): number {
  return RANK[difficulty.toLowerCase()] ?? 3;
}

/** Cursos de la ruta desde un nivel mínimo (para saltear lo que ya sabés). */
export function coursesFromLevel(stages: PathStage[], level: string): Course[] {
  const min = difficultyRank(level);
  return stages.flatMap((s) => s.courses.filter((c) => difficultyRank(c.difficulty) >= min));
}

export function nextCourse(stages: PathStage[], enrolled: Set<string>, level?: string): Course | null {
  const min = level ? difficultyRank(level) : 0;
  for (const stage of stages) {
    for (const c of stage.courses) {
      if (difficultyRank(c.difficulty) < min) continue;
      if (!enrolled.has(c.id)) return c;
    }
  }
  return null;
}

export function pathCourses(stages: PathStage[]): Course[] {
  return stages.flatMap((s) => s.courses);
}
