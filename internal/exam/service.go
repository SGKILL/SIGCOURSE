// Paquete exam: exámenes server-authoritative. El cliente nunca ve la respuesta
// correcta ni la rúbrica; la calificación vive en RPC de Postgres.
package exam

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

type Config struct {
	SupabaseURL string
	AnonKey     string
}

func ConfigFromEnv() (Config, error) {
	cfg := Config{
		SupabaseURL: strings.TrimRight(strings.TrimSpace(os.Getenv("SUPABASE_URL")), "/"),
		AnonKey:     strings.TrimSpace(os.Getenv("SUPABASE_ANON_KEY")),
	}
	if cfg.SupabaseURL == "" || cfg.AnonKey == "" {
		return Config{}, errors.New("SUPABASE_URL y SUPABASE_ANON_KEY son requeridos")
	}
	return cfg, nil
}

type Service struct {
	cfg    Config
	client *http.Client
	token  func() string
}

func NewService(cfg Config, token func() string) *Service {
	return &Service{cfg: cfg, client: &http.Client{Timeout: 20 * time.Second}, token: token}
}

type ExamSummary struct {
	ID          string `json:"id"`
	CourseID    string `json:"course_id"`
	Title       string `json:"title"`
	DurationMin int    `json:"duration_min"`
	PassScore   int    `json:"pass_score"`
}

type Question struct {
	ID      string   `json:"id"`
	Prompt  string   `json:"prompt"`
	Options []string `json:"options"`
}

type Attempt struct {
	AttemptID  string     `json:"attempt_id"`
	Title      string     `json:"title"`
	EndsAt     string     `json:"ends_at"`
	RemainingS int        `json:"remaining_s"`
	Questions  []Question `json:"questions"`
}

type Result struct {
	Score     int  `json:"score"`
	Passed    bool `json:"passed"`
	PassScore int  `json:"pass_score"`
}

type Heartbeat struct {
	EndsAt     string `json:"ends_at"`
	RemainingS int    `json:"remaining_s"`
}

func extractError(data []byte) string {
	var m map[string]any
	if err := json.Unmarshal(data, &m); err != nil {
		return strings.TrimSpace(string(data))
	}
	for _, k := range []string{"message", "msg", "error_description", "error"} {
		if v, ok := m[k].(string); ok && strings.TrimSpace(v) != "" {
			return v
		}
	}
	return strings.TrimSpace(string(data))
}

func (s *Service) auth() (string, error) {
	tok := strings.TrimSpace(s.token())
	if tok == "" {
		return "", errors.New("sesión requerida")
	}
	return tok, nil
}

func (s *Service) rpc(ctx context.Context, name string, body any, out any) error {
	tok, err := s.auth()
	if err != nil {
		return err
	}
	b, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.SupabaseURL+"/rest/v1/rpc/"+name, bytes.NewReader(b))
	if err != nil {
		return err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 5<<20))
	if resp.StatusCode >= 400 {
		return fmt.Errorf("%s", extractError(data))
	}
	if out != nil && len(data) > 0 {
		return json.Unmarshal(data, out)
	}
	return nil
}

// ListCourseExams devuelve los exámenes publicados de un curso.
func (s *Service) ListCourseExams(ctx context.Context, courseID string) ([]ExamSummary, error) {
	tok, err := s.auth()
	if err != nil {
		return nil, err
	}
	q := "/rest/v1/exams?select=id,course_id,title,duration_min,pass_score&course_id=eq."
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.SupabaseURL+q+courseID+"&order=title.asc", nil)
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
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("exámenes: %s", extractError(data))
	}
	var out []ExamSummary
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, err
	}
	return out, nil
}

// StartExam arranca o retoma un intento.
func (s *Service) StartExam(ctx context.Context, examID string) (*Attempt, error) {
	if strings.TrimSpace(examID) == "" {
		return nil, errors.New("examen requerido")
	}
	var out Attempt
	if err := s.rpc(ctx, "start_exam", map[string]string{"p_exam_id": examID}, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// SubmitExam envía las respuestas y devuelve la nota calculada en el servidor.
func (s *Service) SubmitExam(ctx context.Context, attemptID string, answers map[string]int) (*Result, error) {
	if strings.TrimSpace(attemptID) == "" {
		return nil, errors.New("intento requerido")
	}
	var out Result
	if err := s.rpc(ctx, "submit_exam", map[string]any{"p_attempt_id": attemptID, "p_answers": answers}, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// ExamHeartbeat resincroniza el reloj con el servidor.
func (s *Service) ExamHeartbeat(ctx context.Context, attemptID string) (*Heartbeat, error) {
	if strings.TrimSpace(attemptID) == "" {
		return nil, errors.New("intento requerido")
	}
	var out Heartbeat
	if err := s.rpc(ctx, "exam_heartbeat", map[string]string{"p_attempt_id": attemptID}, &out); err != nil {
		return nil, err
	}
	return &out, nil
}
