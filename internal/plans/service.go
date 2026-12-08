// Paquete plans: planes, suscripciones y entitlements.
package plans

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

type Plan struct {
	Slug       string   `json:"slug"`
	Name       string   `json:"name"`
	PriceCents int      `json:"price_cents"`
	Currency   string   `json:"currency"`
	Features   []string `json:"features"`
	Highlight  bool     `json:"highlight"`
	Position   int      `json:"position"`
}

type MyPlan struct {
	Slug       string   `json:"slug"`
	Name       string   `json:"name"`
	Status     string   `json:"status"`
	PriceCents int      `json:"price_cents"`
	Features   []string `json:"features"`
	ExpiresAt  string   `json:"expires_at"`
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
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if resp.StatusCode >= 400 {
		return fmt.Errorf("%s", extractError(data))
	}
	if out != nil && len(data) > 0 {
		return json.Unmarshal(data, out)
	}
	return nil
}

// ListPlans devuelve el catálogo de planes.
func (s *Service) ListPlans(ctx context.Context) ([]Plan, error) {
	tok, err := s.auth()
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		s.cfg.SupabaseURL+"/rest/v1/plans?select=slug,name,price_cents,currency,features,highlight,position&order=position.asc", nil)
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
		return nil, fmt.Errorf("planes: %s", extractError(data))
	}
	var out []Plan
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, err
	}
	return out, nil
}

type Subscription struct {
	PlanSlug    string `json:"plan_slug"`
	Status      string `json:"status"`
	RequestedAt string `json:"requested_at"`
	ExpiresAt   string `json:"expires_at"`
	Plan        struct {
		Name string `json:"name"`
	} `json:"plan"`
}

// MySubscriptions devuelve las solicitudes y suscripciones del usuario.
func (s *Service) MySubscriptions(ctx context.Context) ([]Subscription, error) {
	tok, err := s.auth()
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		s.cfg.SupabaseURL+"/rest/v1/subscriptions?select=plan_slug,status,requested_at,expires_at,plan:plans(name)&order=requested_at.desc", nil)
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
		return nil, fmt.Errorf("suscripciones: %s", extractError(data))
	}
	var out []Subscription
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, err
	}
	return out, nil
}

// MyPlan devuelve el plan activo del usuario (o free).
func (s *Service) MyPlan(ctx context.Context) (*MyPlan, error) {
	var out MyPlan
	if err := s.rpc(ctx, "my_plan", map[string]any{}, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// RequestPlan registra la solicitud de un plan; el pago se coordina aparte.
func (s *Service) RequestPlan(ctx context.Context, slug string) error {
	slug = strings.TrimSpace(slug)
	if slug == "" {
		return errors.New("plan requerido")
	}
	return s.rpc(ctx, "request_plan", map[string]string{"p_slug": slug}, nil)
}

// MyNameEffect devuelve el efecto del nombre elegido (none o neon).
func (s *Service) MyNameEffect(ctx context.Context) (string, error) {
	var effect string
	if err := s.rpc(ctx, "my_name_effect", map[string]any{}, &effect); err != nil {
		return "", err
	}
	return effect, nil
}

// SetNameEffect activa o desactiva el nombre neon (requiere plan PRO).
func (s *Service) SetNameEffect(ctx context.Context, effect string) error {
	effect = strings.ToLower(strings.TrimSpace(effect))
	if effect != "none" && effect != "neon" {
		return errors.New("efecto inválido")
	}
	return s.rpc(ctx, "set_name_effect", map[string]string{"p_effect": effect}, nil)
}

// MyNameGlow devuelve la intensidad del neon (1 a 3).
func (s *Service) MyNameGlow(ctx context.Context) (int, error) {
	var glow int
	if err := s.rpc(ctx, "my_name_glow", map[string]any{}, &glow); err != nil {
		return 0, err
	}
	return glow, nil
}

// SetNameGlow ajusta la intensidad del neon (requiere plan PRO).
func (s *Service) SetNameGlow(ctx context.Context, glow int) error {
	if glow < 1 || glow > 3 {
		return errors.New("la intensidad debe ser 1, 2 o 3")
	}
	return s.rpc(ctx, "set_name_glow", map[string]int{"p_glow": glow}, nil)
}
