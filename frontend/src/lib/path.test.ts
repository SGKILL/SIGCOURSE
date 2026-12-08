import { describe, expect, it } from "vitest";
import type { Course } from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/models";
import { buildStudyPath, coursesFromLevel, nextCourse, pathCourses } from "./path";

function c(id: string, title: string, difficulty: string): Course {
  return { id, slug: id, title, difficulty, category: "Red Team", lang: "ES", description: "" };
}

describe("buildStudyPath", () => {
  it("agrupa por etapa y ordena por título", () => {
    const stages = buildStudyPath([c("1", "Zeta", "beginner"), c("2", "Alfa", "beginner"), c("3", "Mid", "intermediate")]);
    expect(stages.map((s) => s.key)).toEqual(["fundamentos", "intermedios"]);
    expect(stages[0]?.courses.map((x) => x.title)).toEqual(["Alfa", "Zeta"]);
    expect(stages[1]?.courses.map((x) => x.title)).toEqual(["Mid"]);
  });

  it("deduplica por id", () => {
    const stages = buildStudyPath([c("1", "A", "beginner"), c("1", "A bis", "beginner")]);
    expect(pathCourses(stages)).toHaveLength(1);
  });

  it("manda dificultades desconocidas a 'otros' al final", () => {
    const stages = buildStudyPath([c("1", "Raro", "experto"), c("2", "Base", "beginner")]);
    expect(stages.map((s) => s.key)).toEqual(["fundamentos", "otros"]);
  });

  it("devuelve vacío sin cursos", () => {
    expect(buildStudyPath([])).toEqual([]);
  });
});

describe("nextCourse", () => {
  it("devuelve el primero no inscrito", () => {
    const stages = buildStudyPath([c("1", "A", "beginner"), c("2", "B", "beginner")]);
    expect(nextCourse(stages, new Set(["1"]))?.id).toBe("2");
    expect(nextCourse(stages, new Set(["1", "2"]))).toBeNull();
  });

  it("respeta el nivel mínimo elegido", () => {
    const stages = buildStudyPath([c("1", "A", "beginner"), c("2", "B", "intermediate"), c("3", "C", "advanced")]);
    expect(nextCourse(stages, new Set(), "intermediate")?.id).toBe("2");
    expect(nextCourse(stages, new Set(["2"]), "intermediate")?.id).toBe("3");
    expect(nextCourse(stages, new Set(["2", "3"]), "intermediate")).toBeNull();
  });
});

describe("coursesFromLevel", () => {
  it("filtra por dificultad", () => {
    const stages = buildStudyPath([c("1", "A", "beginner"), c("2", "B", "intermediate"), c("3", "C", "advanced")]);
    expect(coursesFromLevel(stages, "intermediate").map((x) => x.id)).toEqual(["2", "3"]);
    expect(coursesFromLevel(stages, "advanced").map((x) => x.id)).toEqual(["3"]);
  });
});
