package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/sigkill/sigcourse/internal/ingest"
)

func validateBaseURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil {
		return err
	}
	if u.Scheme != "https" {
		return fmt.Errorf("se requiere https, se recibió %q", u.Scheme)
	}
	if u.Host == "" || u.User != nil {
		return fmt.Errorf("host inválido")
	}
	return nil
}

func loadDotEnv(path string) {
	f, err := os.Open(path) // #nosec G304 -- fixed local config file name
	if err != nil {
		return
	}
	defer func() { _ = f.Close() }()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.Trim(strings.TrimSpace(v), `"'`)
		if k == "" {
			continue
		}
		if _, exists := os.LookupEnv(k); !exists {
			_ = os.Setenv(k, v)
		}
	}
}

type lessonJSON struct {
	Position  int    `json:"position"`
	Title     string `json:"title"`
	Kind      string `json:"kind"`
	SourceURL string `json:"source_url"`
}

type moduleJSON struct {
	Position int          `json:"position"`
	Title    string       `json:"title"`
	Lessons  []lessonJSON `json:"lessons"`
}

type courseResponse struct {
	ID string `json:"id"`
}

func main() {
	indexURL := flag.String("index-url", "https://elhacker.info/Cursos/", "URL del índice")
	indexFile := flag.String("index-file", "", "Archivo HTML local (para tests/dry-run)")
	dryRun := flag.Bool("dry-run", false, "No escribe en Supabase")
	only := flag.String("only", "", "Slugs separados por coma (opcional)")
	offset := flag.Int("offset", 0, "Saltar N cursos del índice")
	limit := flag.Int("limit", 0, "Procesar como máximo N cursos (0 = todos)")
	delay := flag.Duration("delay", 2*time.Second, "Pausa entre requests al origen")
	maxDepth := flag.Int("max-depth", 10, "Profundidad máxima por curso")
	maxPages := flag.Int("max-pages", 400, "Páginas máximas por curso")
	cacheDir := flag.String("cache-dir", ".cache/ingest", "Caché de HTML (vacío = sin caché)")
	refresh := flag.Bool("refresh", false, "Ignorar la caché y volver a descargar")
	fixLang := flag.Bool("fix-lang", false, "Recalcula el idioma de los cursos ya cargados y lo actualiza en Supabase")
	flag.Parse()

	loadDotEnv(".env")

	rows, err := loadIndex(*indexURL, *indexFile)
	if err != nil {
		fmt.Fprintln(os.Stderr, "error índice:", err)
		os.Exit(1)
	}
	fmt.Println("courses in index:", len(rows))

	rows = filterRows(rows, *only, *offset, *limit)
	if len(rows) == 0 {
		fmt.Fprintln(os.Stderr, "error: no hay cursos para procesar")
		os.Exit(1)
	}
	fmt.Println("courses to process:", len(rows))

	var cfg struct {
		url string
		key string
	}
	if !*dryRun || *fixLang {
		cfg.url = strings.TrimRight(strings.TrimSpace(os.Getenv("SUPABASE_URL")), "/")
		cfg.key = strings.TrimSpace(os.Getenv("SUPABASE_SERVICE_ROLE_KEY"))
		if cfg.url == "" || cfg.key == "" {
			fmt.Fprintln(os.Stderr, "error: SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY requeridos")
			os.Exit(1)
		}
		if err := validateBaseURL(cfg.url); err != nil {
			fmt.Fprintln(os.Stderr, "error: SUPABASE_URL inválida:", err)
			os.Exit(1)
		}
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	db := &http.Client{Timeout: 60 * time.Second}
	if *fixLang {
		if err := recomputeLangs(ctx, db, cfg.url, cfg.key, *dryRun); err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			os.Exit(1)
		}
		return
	}

	fetcher := ingest.NewHTTPFetcher(*delay, *cacheDir, *refresh)

	ok, skipped, failed := 0, 0, 0
	var totalLessons int
	for i, row := range rows {
		if ctx.Err() != nil {
			fmt.Println("interrumpido por señal; estado guardado por curso")
			break
		}
		prefix := fmt.Sprintf("[%d/%d] %s", i+1, len(rows), row.Slug)
		start := time.Now()
		tree, stats, err := ingest.CrawlCourse(ctx, fetcher, row.SourceURL, row.Title, *maxDepth, *maxPages)
		if err != nil {
			failed++
			fmt.Printf("%s ERROR crawl: %v\n", prefix, err)
			continue
		}
		modules := ingest.Normalize(tree, row.Title)
		langTitles := []string{row.Title}
		for _, m := range modules {
			langTitles = append(langTitles, m.Title)
			for _, l := range m.Lessons {
				langTitles = append(langTitles, l.Title)
			}
		}
		row.Lang = ingest.InferCourseLang(row.Title, langTitles[1:])
		lessonCount := 0
		for _, m := range modules {
			lessonCount += len(m.Lessons)
		}
		if lessonCount == 0 {
			skipped++
			fmt.Printf("%s SIN VIDEOS (%d páginas, %s)\n", prefix, stats.Pages, time.Since(start).Round(time.Millisecond))
			continue
		}

		if *dryRun {
			fmt.Printf("%s %d módulos / %d lecciones (%d páginas, %s)\n", prefix, len(modules), lessonCount, stats.Pages, time.Since(start).Round(time.Millisecond))
			printModules(modules, 4)
			ok++
			totalLessons += lessonCount
			continue
		}

		desc := fmt.Sprintf("%d módulos, %d lecciones. Contenido importado desde elhacker.info.", len(modules), lessonCount)
		courseID, err := upsertCourse(ctx, db, cfg.url, cfg.key, row, desc)
		if err != nil {
			failed++
			fmt.Printf("%s ERROR upsert: %v\n", prefix, err)
			continue
		}
		payload := make([]moduleJSON, 0, len(modules))
		for mi, m := range modules {
			mod := moduleJSON{Position: mi + 1, Title: m.Title, Lessons: make([]lessonJSON, 0, len(m.Lessons))}
			for li, l := range m.Lessons {
				mod.Lessons = append(mod.Lessons, lessonJSON{Position: li + 1, Title: l.Title, Kind: l.Kind, SourceURL: l.SourceURL})
			}
			payload = append(payload, mod)
		}
		written, err := replaceContent(ctx, db, cfg.url, cfg.key, courseID, payload)
		if err != nil {
			failed++
			fmt.Printf("%s ERROR contenido: %v\n", prefix, err)
			continue
		}
		ok++
		totalLessons += written
		fmt.Printf("%s OK %d módulos / %d lecciones (%d páginas, %s)\n", prefix, len(modules), written, stats.Pages, time.Since(start).Round(time.Millisecond))
	}

	fmt.Printf("resumen: ok=%d sin_videos=%d errores=%d lecciones=%d\n", ok, skipped, failed, totalLessons)
	if failed > 0 {
		os.Exit(1)
	}
}

type langCourse struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Lang  string `json:"lang"`
}

type langModule struct {
	ID       string `json:"id"`
	CourseID string `json:"course_id"`
}

type langLesson struct {
	ModuleID string `json:"module_id"`
	Title    string `json:"title"`
}

// fetchPaged lee una tabla de PostgREST de a 1000 filas.
func fetchPaged[T any](ctx context.Context, client *http.Client, baseURL, key, path string) ([]T, error) {
	var out []T
	for offset := 0; ; offset += 1000 {
		u := baseURL + path + "&limit=1000&offset=" + fmt.Sprintf("%d", offset)
		// #nosec G704 -- baseURL es https validada y viene de la config local.
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("apikey", key)
		req.Header.Set("Authorization", "Bearer "+key)
		resp, err := client.Do(req) // #nosec G704 -- baseURL es https validada y viene de la config local.
		if err != nil {
			return nil, err
		}
		data, _ := io.ReadAll(io.LimitReader(resp.Body, 50<<20))
		_ = resp.Body.Close()
		if resp.StatusCode >= 400 {
			return nil, fmt.Errorf("status %s: %s", resp.Status, strings.TrimSpace(string(data)))
		}
		var page []T
		if err := json.Unmarshal(data, &page); err != nil {
			return nil, err
		}
		out = append(out, page...)
		if len(page) < 1000 {
			return out, nil
		}
	}
}

// recomputeLangs recalcula courses.lang con el título del curso y sus lecciones.
func recomputeLangs(ctx context.Context, client *http.Client, baseURL, key string, dryRun bool) error {
	courses, err := fetchPaged[langCourse](ctx, client, baseURL, key, "/rest/v1/courses?select=id,title,lang&order=id.asc")
	if err != nil {
		return fmt.Errorf("cursos: %w", err)
	}
	modules, err := fetchPaged[langModule](ctx, client, baseURL, key, "/rest/v1/modules?select=id,course_id&order=id.asc")
	if err != nil {
		return fmt.Errorf("modulos: %w", err)
	}
	lessons, err := fetchPaged[langLesson](ctx, client, baseURL, key, "/rest/v1/lessons?select=module_id,title&order=id.asc")
	if err != nil {
		return fmt.Errorf("lecciones: %w", err)
	}

	courseByModule := make(map[string]string, len(modules))
	for _, m := range modules {
		courseByModule[m.ID] = m.CourseID
	}
	titles := make(map[string][]string, len(courses))
	for _, l := range lessons {
		if cid := courseByModule[l.ModuleID]; cid != "" {
			titles[cid] = append(titles[cid], l.Title)
		}
	}

	changed := 0
	for _, c := range courses {
		lang := ingest.InferCourseLang(c.Title, titles[c.ID])
		if lang == c.Lang {
			continue
		}
		changed++
		if dryRun {
			fmt.Printf("%s %s -> %s (%s)\n", c.ID, c.Lang, lang, c.Title)
			continue
		}
		body, err := json.Marshal(map[string]string{"lang": lang})
		if err != nil {
			return err
		}
		// #nosec G704 -- baseURL es https validada y viene de la config local.
		req, err := http.NewRequestWithContext(ctx, http.MethodPatch, baseURL+"/rest/v1/courses?id=eq."+url.QueryEscape(c.ID), bytes.NewReader(body))
		if err != nil {
			return err
		}
		req.Header.Set("apikey", key)
		req.Header.Set("Authorization", "Bearer "+key)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Prefer", "return=minimal")
		resp, err := client.Do(req) // #nosec G704 -- baseURL es https validada y viene de la config local.
		if err != nil {
			return err
		}
		data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		_ = resp.Body.Close()
		if resp.StatusCode >= 400 {
			return fmt.Errorf("status %s: %s", resp.Status, strings.TrimSpace(string(data)))
		}
	}
	fmt.Printf("idioma recalculado: %d curso(s)%s\n", changed, map[bool]string{true: " (dry-run)"}[dryRun])
	return nil
}

func loadIndex(indexURL, indexFile string) ([]ingest.CourseRow, error) {
	if indexFile != "" {
		b, err := os.ReadFile(indexFile) // #nosec G304 -- explicit CLI flag
		if err != nil {
			return nil, err
		}
		return ingest.ParseIndexHTML(indexURL, string(b))
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, indexURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "SIGCOURSE-ingest/1.0 (+https://github.com/SGKILL/SIGCOURSE)")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 20<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("status %s", resp.Status)
	}
	return ingest.ParseIndexHTML(indexURL, string(b))
}

func filterRows(rows []ingest.CourseRow, only string, offset, limit int) []ingest.CourseRow {
	if strings.TrimSpace(only) != "" {
		want := map[string]bool{}
		for _, s := range strings.Split(only, ",") {
			s = strings.TrimSpace(s)
			if s != "" {
				want[s] = true
			}
		}
		var out []ingest.CourseRow
		for _, r := range rows {
			if want[r.Slug] {
				out = append(out, r)
			}
		}
		return out
	}
	if offset < 0 {
		offset = 0
	}
	if offset >= len(rows) {
		return nil
	}
	rows = rows[offset:]
	if limit > 0 && limit < len(rows) {
		rows = rows[:limit]
	}
	return rows
}

func printModules(modules []ingest.Module, maxModules int) {
	for i, m := range modules {
		if i >= maxModules {
			fmt.Printf("  ... %d módulos más\n", len(modules)-i)
			return
		}
		fmt.Printf("  [%02d] %s (%d lecciones)\n", i+1, m.Title, len(m.Lessons))
		for j, l := range m.Lessons {
			if j >= 3 {
				fmt.Printf("       ... %d lecciones más\n", len(m.Lessons)-j)
				break
			}
			fmt.Printf("       - %s\n", l.Title)
		}
	}
}

func upsertCourse(ctx context.Context, client *http.Client, baseURL, key string, row ingest.CourseRow, description string) (string, error) {
	payload := map[string]string{
		"slug":        row.Slug,
		"title":       row.Title,
		"category":    row.Category,
		"difficulty":  row.Difficulty,
		"lang":        row.Lang,
		"description": description,
	}
	b, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	// #nosec G704 -- baseURL es https validada y viene de la config local, no de input del usuario.
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, baseURL+"/rest/v1/courses?on_conflict=slug", bytes.NewReader(b))
	if err != nil {
		return "", err
	}
	req.Header.Set("apikey", key)
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Prefer", "resolution=merge-duplicates,return=representation")
	resp, err := client.Do(req) // #nosec G704 -- mismo request validado arriba.
	if err != nil {
		return "", err
	}
	defer func() { _ = resp.Body.Close() }()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return "", fmt.Errorf("status %s: %s", resp.Status, strings.TrimSpace(string(data)))
	}
	var out []courseResponse
	if err := json.Unmarshal(data, &out); err != nil || len(out) == 0 || out[0].ID == "" {
		return "", fmt.Errorf("respuesta sin id de curso")
	}
	return out[0].ID, nil
}

func replaceContent(ctx context.Context, client *http.Client, baseURL, key, courseID string, modules []moduleJSON) (int, error) {
	body, err := json.Marshal(map[string]any{"p_course_id": courseID, "p_modules": modules})
	if err != nil {
		return 0, err
	}
	// #nosec G704 -- baseURL es https validada y viene de la config local, no de input del usuario.
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, baseURL+"/rest/v1/rpc/replace_course_content", bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	req.Header.Set("apikey", key)
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req) // #nosec G704 -- mismo request validado arriba.
	if err != nil {
		return 0, err
	}
	defer func() { _ = resp.Body.Close() }()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return 0, fmt.Errorf("status %s: %s", resp.Status, strings.TrimSpace(string(data)))
	}
	var count int
	if err := json.Unmarshal(data, &count); err != nil {
		return 0, fmt.Errorf("respuesta inválida: %s", strings.TrimSpace(string(data)))
	}
	return count, nil
}
