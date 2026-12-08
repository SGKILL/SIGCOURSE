// Paquete metrics: consentimiento, heartbeats y eventos de uso.
// Todo envío está gateado por consents('analytics').
package metrics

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
	"runtime"
	"strings"
	"time"

	"github.com/sigkill/sigcourse/internal/buildinfo"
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
	return &Service{cfg: cfg, client: &http.Client{Timeout: 15 * time.Second}, token: token}
}

const ConsentAnalytics = "analytics"

var eventKinds = map[string]bool{
	"course_open":     true,
	"lesson_complete": true,
	"lab_attempt":     true,
	"exam_submit":     true,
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

func userIDFromToken(token string) (string, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return "", errors.New("token inválido")
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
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

func (s *Service) auth() (string, string, error) {
	tok := strings.TrimSpace(s.token())
	if tok == "" {
		return "", "", errors.New("sesión requerida")
	}
	uid, err := userIDFromToken(tok)
	if err != nil {
		return "", "", err
	}
	return tok, uid, nil
}

func validConsentKind(kind string) bool {
	return kind == ConsentAnalytics
}

// GetConsent devuelve si el usuario otorgó el consentimiento.
func (s *Service) GetConsent(ctx context.Context, kind string) (bool, error) {
	tok, _, err := s.auth()
	if err != nil {
		return false, err
	}
	if !validConsentKind(kind) {
		return false, errors.New("tipo de consentimiento inválido")
	}
	q := url.Values{}
	q.Set("select", "granted")
	q.Set("kind", "eq."+kind)
	q.Set("limit", "1")
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.SupabaseURL+"/rest/v1/consents?"+q.Encode(), nil)
	if err != nil {
		return false, err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+tok)
	resp, err := s.client.Do(req)
	if err != nil {
		return false, err
	}
	defer func() { _ = resp.Body.Close() }()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return false, fmt.Errorf("consentimiento: %s", extractError(data))
	}
	var rows []struct {
		Granted bool `json:"granted"`
	}
	if err := json.Unmarshal(data, &rows); err != nil {
		return false, err
	}
	return len(rows) > 0 && rows[0].Granted, nil
}

// SetConsent otorga o revoca el consentimiento.
func (s *Service) SetConsent(ctx context.Context, kind string, granted bool) error {
	tok, uid, err := s.auth()
	if err != nil {
		return err
	}
	if !validConsentKind(kind) {
		return errors.New("tipo de consentimiento inválido")
	}
	payload := map[string]any{"user_id": uid, "kind": kind, "granted": granted, "updated_at": time.Now().UTC().Format(time.RFC3339)}
	b, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.SupabaseURL+"/rest/v1/consents?on_conflict=user_id,kind", bytes.NewReader(b))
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
		return fmt.Errorf("consentimiento: %s", extractError(data))
	}
	return nil
}

// Heartbeat registra actividad. Sin consentimiento no envía nada.
func (s *Service) Heartbeat(ctx context.Context) error {
	granted, err := s.GetConsent(ctx, ConsentAnalytics)
	if err != nil {
		return err
	}
	if !granted {
		return nil
	}
	tok, uid, err := s.auth()
	if err != nil {
		return err
	}
	b, err := json.Marshal(map[string]any{"user_id": uid})
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.SupabaseURL+"/rest/v1/session_heartbeats", bytes.NewReader(b))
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
		return fmt.Errorf("heartbeat: %s", extractError(data))
	}
	return nil
}

// Event registra un evento de uso. Sin consentimiento no envía nada.
func (s *Service) Event(ctx context.Context, kind, courseID, lessonID string) error {
	kind = strings.TrimSpace(kind)
	if !eventKinds[kind] {
		return errors.New("evento inválido")
	}
	granted, err := s.GetConsent(ctx, ConsentAnalytics)
	if err != nil {
		return err
	}
	if !granted {
		return nil
	}
	tok, uid, err := s.auth()
	if err != nil {
		return err
	}
	payload := map[string]any{
		"user_id":     uid,
		"kind":        kind,
		"props":       map[string]any{},
		"app_version": buildinfo.Version,
		"os":          runtime.GOOS,
		"arch":        runtime.GOARCH,
	}
	if strings.TrimSpace(courseID) != "" {
		payload["course_id"] = courseID
	}
	if strings.TrimSpace(lessonID) != "" {
		payload["lesson_id"] = lessonID
	}
	b, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.SupabaseURL+"/rest/v1/analytics_events", bytes.NewReader(b))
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
		return fmt.Errorf("evento: %s", extractError(data))
	}
	return nil
}
