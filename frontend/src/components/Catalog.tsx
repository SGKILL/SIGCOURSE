import { useCallback, useEffect, useState } from "react";
import * as CatalogAPI from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/service";
import type { Course, Filter } from "../../bindings/github.com/sigkill/sigcourse/internal/catalog/models";
import { CATEGORIES } from "../lib/categories";
import { categoryLabel, difficultyLabel, langLabel } from "../lib/labels";
import { useLocale } from "../lib/locale";
import { Button, Dropdown, Empty, Input, Panel } from "./ui";

const DIFFICULTIES = ["beginner", "intermediate", "advanced"];

export function Catalog({
  onOpenCourse,
  onGoEnrolled,
  onEnrolled,
}: {
  onOpenCourse: (c: Course) => void;
  onGoEnrolled: () => void;
  onEnrolled: () => void;
}) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [search, setSearch] = useState("");
  const [lang, setLang] = useState("");
  const [category, setCategory] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [enrolled, setEnrolled] = useState<Set<string>>(new Set());
  const [lastEnrolled, setLastEnrolled] = useState<Course | null>(null);
  const { t, locale } = useLocale();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const filter: Filter = { search, lang, category, difficulty };
      const list = await CatalogAPI.ListCourses(filter);
      setCourses(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [search, lang, category, difficulty]);

  useEffect(() => {
    const id = window.setTimeout(() => { void load(); }, 220);
    return () => { window.clearTimeout(id); };
  }, [load]);

  useEffect(() => {
    let alive = true;
    CatalogAPI.ListEnrollments()
      .then((items) => {
        if (!alive) return;
        setEnrolled(new Set((Array.isArray(items) ? items : []).map((e) => e.course.id)));
      })
      .catch(() => { /* sin sesion o sin datos: el catalogo igual funciona */ });
    return () => { alive = false; };
  }, []);

  async function enroll(course: Course) {
    try {
      await CatalogAPI.Enroll(course.id);
      setEnrolled((prev) => new Set(prev).add(course.id));
      setLastEnrolled(course);
      onEnrolled();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function clearFilters() {
    setSearch("");
    setLang("");
    setCategory("");
    setDifficulty("");
  }

  const hasFilters = search !== "" || lang !== "" || category !== "" || difficulty !== "";

  return (
    <div className="space-y-4">
      <Panel title={t("FILTROS", "FILTERS")} className="relative z-20">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="space-y-1">
            <span className="text-dim text-[10px] uppercase tracking-wider">{t("buscar", "search")}</span>
            <Input value={search} onChange={setSearch} placeholder="nmap, python, linux..." tourID="catalogo-search" />
          </div>
          <div className="space-y-1">
            <span className="text-dim text-[10px] uppercase tracking-wider">{t("idioma", "language")}</span>
            <Dropdown
              value={lang}
              onChange={setLang}
              options={[
                { value: "", label: t("todos", "all") },
                { value: "ES", label: langLabel("ES", locale) },
                { value: "EN", label: langLabel("EN", locale) },
              ]}
            />
          </div>
          <div className="space-y-1">
            <span className="text-dim text-[10px] uppercase tracking-wider">{t("categoria", "category")}</span>
            <Dropdown
              value={category}
              onChange={setCategory}
              options={[{ value: "", label: t("todas", "all") }, ...CATEGORIES.map((c) => ({ value: c, label: categoryLabel(c, locale) }))]}
            />
          </div>
          <div className="space-y-1">
            <span className="text-dim text-[10px] uppercase tracking-wider">{t("dificultad", "difficulty")}</span>
            <Dropdown
              value={difficulty}
              onChange={setDifficulty}
              options={[{ value: "", label: t("todas", "all") }, ...DIFFICULTIES.map((d) => ({ value: d, label: difficultyLabel(d, locale) }))]}
            />
          </div>
        </div>
        <div className="mt-3 flex items-center gap-3 text-[11px]">
          <span className={loading ? "text-primary animate-pulse" : "text-primary"}>
            {loading ? t("consultando...", "loading...") : t("listo", "ready")}
          </span>
          {hasFilters ? <Button onClick={clearFilters}>{t("limpiar filtros", "clear filters")}</Button> : null}
          <span className="text-dim ml-auto">{courses.length} {t("cursos", "courses")}</span>
        </div>
      </Panel>

      {lastEnrolled ? (
        <div className="border border-primary/60 bg-primary/5 px-3 py-2 text-xs flex items-center gap-3 term-line">
          <span className="text-primary">[ok]</span>
          <span className="text-text flex-1 truncate">{t("inscrito en", "enrolled in")} {lastEnrolled.title}</span>
          <Button variant="primary" onClick={onGoEnrolled}>{t("ver mis cursos", "my courses")} &gt;</Button>
          <button className="text-dim hover:text-primary" onClick={() => { setLastEnrolled(null); }}>[x]</button>
        </div>
      ) : null}

      {error ? <p className="text-danger text-xs">error: {error}</p> : null}

      <Panel title={t("CATALOGO", "CATALOG")}>
        {courses.length === 0 && !loading ? (
          <Empty>
            <span className="block mb-2">{t("no hay cursos con esos filtros", "no courses match those filters")}</span>
            <Button onClick={clearFilters}>{t("limpiar filtros", "clear filters")}</Button>
          </Empty>
        ) : (
          <div className="max-h-[52vh] overflow-y-auto divide-y divide-dim/20">
            {courses.map((c, i) => (
              <div key={c.id} className="flex items-center gap-3 py-2 text-xs term-line hover:bg-primary/5 px-1">
                <span className="text-dim w-8 shrink-0">{String(i + 1).padStart(3, "0")}</span>
                <div className="flex-1 min-w-0">
                  <button className="block w-full text-left text-text hover:text-primary truncate" onClick={() => { onOpenCourse(c); }}>
                    {c.title}
                  </button>
                  <div className="flex gap-3 text-[10px] text-dim/80 mt-0.5">
                    <span>{langLabel(c.lang, locale)}</span>
                    <span className="truncate">{categoryLabel(c.category, locale)}</span>
                    <span className="hidden md:inline">{difficultyLabel(c.difficulty, locale)}</span>
                  </div>
                </div>
                {enrolled.has(c.id) ? (
                  <span className="text-primary w-24 text-right shrink-0">{t("inscrito", "enrolled")}</span>
                ) : (
                  <span className="shrink-0">
                    <Button onClick={() => { void enroll(c); }}>{t("inscribirme", "enroll")}</Button>
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
