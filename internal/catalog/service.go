package catalog

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strings"
	"time"
)

type Config struct {
	SupabaseURL string
	AnonKey     string
}

func ConfigFromEnv() (Config, error) {
	cfg := Config{SupabaseURL: strings.TrimRight(strings.TrimSpace(os.Getenv("SUPABASE_URL")), "/"), AnonKey: strings.TrimSpace(os.Getenv("SUPABASE_ANON_KEY"))}
	if cfg.SupabaseURL == "" || cfg.AnonKey == "" {
		return Config{}, errors.New("SUPABASE_URL y SUPABASE_ANON_KEY son requeridos")
	}
	return cfg, nil
}

type Course struct {
	ID          string `json:"id"`
	Slug        string `json:"slug"`
	Title       string `json:"title"`
	Category    string `json:"category"`
	Difficulty  string `json:"difficulty"`
	Lang        string `json:"lang"`
	Description string `json:"description"`
}

type Filter struct {
	Search     string `json:"search"`
	Lang       string `json:"lang"`
	Category   string `json:"category"`
	Difficulty string `json:"difficulty"`
}

type Service struct {
	cfg    Config
	client *http.Client
	token  func() string
}

func NewService(cfg Config, token func() string) *Service {
	return &Service{cfg: cfg, client: &http.Client{Timeout: 20 * time.Second}, token: token}
}

func (s *Service) ListCourses(ctx context.Context, filter Filter) ([]Course, error) {
	tok := strings.TrimSpace(s.token())
	if tok == "" {
		return nil, errors.New("sesión requerida")
	}
	q := url.Values{}
	q.Set("select", "id,slug,title,category,difficulty,lang,description")
	q.Set("order", "title.asc")
	q.Set("limit", "500")
	if v := strings.TrimSpace(filter.Lang); v != "" {
		q.Set("lang", "eq."+v)
	}
	if v := strings.TrimSpace(filter.Category); v != "" {
		q.Set("category", "eq."+v)
	}
	if v := strings.TrimSpace(filter.Difficulty); v != "" {
		q.Set("difficulty", "eq."+v)
	}
	if v := strings.TrimSpace(filter.Search); v != "" {
		// PostgREST ilike on title
		q.Set("title", "ilike.*"+escapeLike(v)+"*")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.SupabaseURL+"/rest/v1/courses?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+tok)
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 5<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("catálogo: %s", strings.TrimSpace(string(data)))
	}
	var out []Course
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func escapeLike(s string) string {
	s = strings.ReplaceAll(s, "%", "")
	s = strings.ReplaceAll(s, ",", " ")
	return s
}

func (s *Service) Enroll(ctx context.Context, courseID string) error {
	tok := strings.TrimSpace(s.token())
	if tok == "" {
		return errors.New("sesión requerida")
	}
	// get user id from token
	uid, err := userIDFromToken(tok)
	if err != nil {
		return err
	}
	payload := map[string]any{"user_id": uid, "course_id": courseID, "status": "active"}
	b, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.SupabaseURL+"/rest/v1/enrollments?on_conflict=user_id,course_id", bytes.NewReader(b))
	if err != nil {
		return err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Prefer", "resolution=merge-duplicates,return=minimal")
	resp, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode >= 400 {
		data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		return fmt.Errorf("enroll: %s", strings.TrimSpace(string(data)))
	}
	return nil
}

// pathQuota es la cantidad de cursos por etapa (fundamentos, intermedios, avanzados)
// que se ofrece de cada interés.
var pathQuota = [3]int{4, 2, 1}

func difficultyRank(d string) int {
	switch strings.ToLower(strings.TrimSpace(d)) {
	case "beginner":
		return 0
	case "intermediate":
		return 1
	case "advanced":
		return 2
	default:
		return 3
	}
}

func normalizeInterests(in []string) []string {
	out := make([]string, 0, len(in))
	seen := make(map[string]struct{}, len(in))
	for _, v := range in {
		v = strings.TrimSpace(v)
		if v == "" || len(v) > 60 {
			continue
		}
		key := strings.ToLower(v)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, v)
		if len(out) == 8 {
			break
		}
	}
	return out
}

// Recommend arma una ruta curada de cursos a partir de los intereses del usuario.
func (s *Service) Recommend(ctx context.Context, interests []string, lang string) ([]Course, error) {
	tok := strings.TrimSpace(s.token())
	if tok == "" {
		return nil, errors.New("sesión requerida")
	}
	cleaned := normalizeInterests(interests)
	if len(cleaned) == 0 {
		return nil, errors.New("sin intereses: elige tus intereses en ajustes")
	}
	lang = strings.ToUpper(strings.TrimSpace(lang))
	if lang != "ES" && lang != "EN" {
		lang = ""
	}
	courses := make([]Course, 0, len(cleaned)*64)
	for _, interest := range cleaned {
		q := url.Values{}
		q.Set("select", "id,slug,title,category,difficulty,lang,description")
		q.Set("category", "eq."+interest)
		if lang != "" {
			q.Set("lang", "eq."+lang)
		}
		q.Set("order", "title.asc")
		q.Set("limit", "300")
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.SupabaseURL+"/rest/v1/courses?"+q.Encode(), nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("apikey", s.cfg.AnonKey)
		req.Header.Set("Authorization", "Bearer "+tok)
		resp, err := s.client.Do(req)
		if err != nil {
			return nil, err
		}
		data, _ := io.ReadAll(io.LimitReader(resp.Body, 5<<20))
		_ = resp.Body.Close()
		if resp.StatusCode >= 400 {
			return nil, fmt.Errorf("recomendaciones (%s): %s", interest, strings.TrimSpace(string(data)))
		}
		var page []Course
		if err := json.Unmarshal(data, &page); err != nil {
			return nil, err
		}
		courses = append(courses, page...)
	}
	return curatePath(courses, cleaned), nil
}

type pathBucket struct {
	courses [3][]Course
}

// curatePath elige pocos cursos por interés y etapa, priorizando fundamentos y
// completando con lo que haya cuando una etapa no tiene cursos.
func curatePath(courses []Course, interests []string) []Course {
	byCategory := make(map[string]*pathBucket, len(interests))
	for _, c := range courses {
		rank := difficultyRank(c.Difficulty)
		if rank > 2 {
			continue
		}
		b, ok := byCategory[c.Category]
		if !ok {
			b = &pathBucket{}
			byCategory[c.Category] = b
		}
		b.courses[rank] = append(b.courses[rank], c)
	}
	for _, b := range byCategory {
		for r := range b.courses {
			sort.Slice(b.courses[r], func(i, j int) bool {
				if b.courses[r][i].Title != b.courses[r][j].Title {
					return b.courses[r][i].Title < b.courses[r][j].Title
				}
				return b.courses[r][i].ID < b.courses[r][j].ID
			})
		}
	}
	stageOrder := [3][3]int{{0, 1, 2}, {1, 0, 2}, {2, 1, 0}}
	out := make([]Course, 0, len(interests)*7)
	for stage := 0; stage < 3; stage++ {
		for _, cat := range interests {
			b, ok := byCategory[cat]
			if !ok {
				continue
			}
			for picked := 0; picked < pathQuota[stage]; picked++ {
				added := false
				for _, r := range stageOrder[stage] {
					if len(b.courses[r]) == 0 {
						continue
					}
					out = append(out, b.courses[r][0])
					b.courses[r] = b.courses[r][1:]
					added = true
					break
				}
				if !added {
					break
				}
			}
		}
	}
	return out
}

// Unenroll da de baja la inscripción (conserva el historial con status "dropped").
func (s *Service) Unenroll(ctx context.Context, courseID string) error {
	tok := strings.TrimSpace(s.token())
	if tok == "" {
		return errors.New("sesión requerida")
	}
	uid, err := userIDFromToken(tok)
	if err != nil {
		return err
	}
	q := url.Values{}
	q.Set("user_id", "eq."+uid)
	q.Set("course_id", "eq."+courseID)
	req, err := http.NewRequestWithContext(ctx, http.MethodPatch, s.cfg.SupabaseURL+"/rest/v1/enrollments?"+q.Encode(), strings.NewReader(`{"status":"dropped"}`))
	if err != nil {
		return err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Prefer", "return=minimal")
	resp, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode >= 400 {
		data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		return fmt.Errorf("baja: %s", strings.TrimSpace(string(data)))
	}
	return nil
}

func userIDFromToken(token string) (string, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return "", errors.New("token inválido")
	}
	payload, err := base64URLDecode(parts[1])
	if err != nil {
		return "", err
	}
	var claims map[string]any
	if err := json.Unmarshal(payload, &claims); err != nil {
		return "", err
	}
	sub, _ := claims["sub"].(string)
	if sub == "" {
		return "", errors.New("token sin sub")
	}
	return sub, nil
}

func base64URLDecode(s string) ([]byte, error) {
	return base64.RawURLEncoding.DecodeString(s)
}

type Enrollment struct {
	ID      string `json:"id"`
	Status  string `json:"status"`
	Started string `json:"started_at"`
	Course  Course `json:"course"`
}

type Progress struct {
	ID        string         `json:"id"`
	CourseID  string         `json:"course_id"`
	LessonID  string         `json:"lesson_id"`
	Kind      string         `json:"kind"`
	Meta      map[string]any `json:"meta"`
	CreatedAt string         `json:"created_at"`
}

var progressKinds = map[string]struct{}{
	"video_started":   {},
	"video_progress":  {},
	"video_paused":    {},
	"video_seeked":    {},
	"video_completed": {},
}

// LessonSource pide la URL de origen de una lección (RPC con chequeo de inscripción).
func (s *Service) LessonSource(ctx context.Context, lessonID string) (string, error) {
	tok := strings.TrimSpace(s.token())
	if tok == "" {
		return "", errors.New("sesión requerida")
	}
	if strings.TrimSpace(lessonID) == "" {
		return "", errors.New("lección requerida")
	}
	body, err := json.Marshal(map[string]string{"p_lesson_id": lessonID})
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.SupabaseURL+"/rest/v1/rpc/get_lesson_source", bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.client.Do(req)
	if err != nil {
		return "", err
	}
	defer func() { _ = resp.Body.Close() }()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return "", fmt.Errorf("fuente: %s", strings.TrimSpace(string(data)))
	}
	var out string
	if err := json.Unmarshal(data, &out); err != nil {
		return "", err
	}
	if out == "" {
		return "", errors.New("fuente vacía")
	}
	return out, nil
}

// RecordProgress guarda un evento de avance del player.
func (s *Service) RecordProgress(ctx context.Context, courseID, lessonID, kind string, positionS, durationS int) error {
	tok := strings.TrimSpace(s.token())
	if tok == "" {
		return errors.New("sesión requerida")
	}
	kind = strings.TrimSpace(kind)
	if _, ok := progressKinds[kind]; !ok {
		return errors.New("tipo de progreso inválido")
	}
	uid, err := userIDFromToken(tok)
	if err != nil {
		return err
	}
	if positionS < 0 {
		positionS = 0
	}
	if durationS < 0 {
		durationS = 0
	}
	payload := map[string]any{
		"user_id": uid, "course_id": courseID, "lesson_id": lessonID, "kind": kind,
		"meta": map[string]int{"position_s": positionS, "duration_s": durationS},
	}
	b, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.SupabaseURL+"/rest/v1/progress_events", bytes.NewReader(b))
	if err != nil {
		return err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Prefer", "return=minimal")
	resp, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode >= 400 {
		data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		return fmt.Errorf("progreso: %s", strings.TrimSpace(string(data)))
	}
	return nil
}

// ListProgressAll devuelve los últimos eventos de progreso del usuario.
func (s *Service) ListProgressAll(ctx context.Context, limit int) ([]Progress, error) {
	tok := strings.TrimSpace(s.token())
	if tok == "" {
		return nil, errors.New("sesión requerida")
	}
	if limit <= 0 || limit > 2000 {
		limit = 500
	}
	q := url.Values{}
	q.Set("select", "id,course_id,lesson_id,kind,meta,created_at")
	q.Set("order", "created_at.desc")
	q.Set("limit", fmt.Sprintf("%d", limit))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.SupabaseURL+"/rest/v1/progress_events?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+tok)
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 5<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("progreso: %s", strings.TrimSpace(string(data)))
	}
	var out []Progress
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, err
	}
	return out, nil
}

// ListProgress devuelve los eventos de progreso de un curso, más nuevos primero.
func (s *Service) ListProgress(ctx context.Context, courseID string) ([]Progress, error) {
	tok := strings.TrimSpace(s.token())
	if tok == "" {
		return nil, errors.New("sesión requerida")
	}
	q := url.Values{}
	q.Set("select", "id,course_id,lesson_id,kind,meta,created_at")
	q.Set("course_id", "eq."+courseID)
	q.Set("order", "created_at.desc")
	q.Set("limit", "500")
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.SupabaseURL+"/rest/v1/progress_events?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+tok)
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 5<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("progreso: %s", strings.TrimSpace(string(data)))
	}
	var out []Progress
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *Service) ListEnrollments(ctx context.Context) ([]Enrollment, error) {
	tok := strings.TrimSpace(s.token())
	if tok == "" {
		return nil, errors.New("sesión requerida")
	}
	q := url.Values{}
	q.Set("select", "id,status,started_at,course:courses(id,slug,title,category,difficulty,lang,description)")
	q.Set("order", "started_at.desc")
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.SupabaseURL+"/rest/v1/enrollments?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+tok)
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 5<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("inscripciones: %s", strings.TrimSpace(string(data)))
	}
	var out []Enrollment
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, err
	}
	return out, nil
}

type Module struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Position int    `json:"position"`
}

type Lesson struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Position int    `json:"position"`
	Kind     string `json:"kind"`
}

type ModuleWithLessons struct {
	Module  Module   `json:"module"`
	Lessons []Lesson `json:"lessons"`
}

func (s *Service) GetCourse(ctx context.Context, courseID string) (*Course, []ModuleWithLessons, error) {
	tok := strings.TrimSpace(s.token())
	if tok == "" {
		return nil, nil, errors.New("sesión requerida")
	}
	cq := url.Values{}
	cq.Set("select", "id,slug,title,category,difficulty,lang,description")
	cq.Set("id", "eq."+courseID)
	cq.Set("limit", "1")
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.SupabaseURL+"/rest/v1/courses?"+cq.Encode(), nil)
	if err != nil {
		return nil, nil, err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+tok)
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, nil, err
	}
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	_ = resp.Body.Close()
	if resp.StatusCode >= 400 {
		return nil, nil, fmt.Errorf("curso: %s", strings.TrimSpace(string(data)))
	}
	var courses []Course
	if err := json.Unmarshal(data, &courses); err != nil {
		return nil, nil, err
	}
	if len(courses) == 0 {
		return nil, nil, errors.New("curso no encontrado")
	}
	course := courses[0]

	mq := url.Values{}
	mq.Set("select", "id,title,position")
	mq.Set("course_id", "eq."+courseID)
	mq.Set("order", "position.asc")
	mreq, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.SupabaseURL+"/rest/v1/modules?"+mq.Encode(), nil)
	if err != nil {
		return &course, nil, err
	}
	mreq.Header.Set("apikey", s.cfg.AnonKey)
	mreq.Header.Set("Authorization", "Bearer "+tok)
	mresp, err := s.client.Do(mreq)
	if err != nil {
		return &course, nil, err
	}
	mdata, _ := io.ReadAll(io.LimitReader(mresp.Body, 1<<20))
	_ = mresp.Body.Close()
	if mresp.StatusCode >= 400 {
		return &course, nil, fmt.Errorf("modulos: %s", strings.TrimSpace(string(mdata)))
	}
	var mods []Module
	if err := json.Unmarshal(mdata, &mods); err != nil {
		return &course, nil, err
	}

	out := make([]ModuleWithLessons, 0, len(mods))
	for _, m := range mods {
		lq := url.Values{}
		lq.Set("select", "id,title,position,kind")
		lq.Set("module_id", "eq."+m.ID)
		lq.Set("order", "position.asc")
		lreq, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.SupabaseURL+"/rest/v1/lessons?"+lq.Encode(), nil)
		if err != nil {
			return &course, out, err
		}
		lreq.Header.Set("apikey", s.cfg.AnonKey)
		lreq.Header.Set("Authorization", "Bearer "+tok)
		lresp, err := s.client.Do(lreq)
		if err != nil {
			return &course, out, err
		}
		ldata, _ := io.ReadAll(io.LimitReader(lresp.Body, 1<<20))
		_ = lresp.Body.Close()
		var lessons []Lesson
		if lresp.StatusCode < 400 {
			_ = json.Unmarshal(ldata, &lessons)
		}
		out = append(out, ModuleWithLessons{Module: m, Lessons: lessons})
	}
	return &course, out, nil
}
