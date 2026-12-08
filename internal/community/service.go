// Paquete community: chat por canales, leaderboard y reportes.
package community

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

type Report struct {
	ID        string `json:"id"`
	Subject   string `json:"subject"`
	Body      string `json:"body"`
	Status    string `json:"status"`
	CreatedAt string `json:"created_at"`
}

type Channel struct {
	ID       string `json:"id"`
	Slug     string `json:"slug"`
	Name     string `json:"name"`
	Category string `json:"category"`
	Position int    `json:"position"`
	MinPlan  string `json:"min_plan"`
}

type Message struct {
	ID          string `json:"id"`
	ChannelID   string `json:"channel_id"`
	UserID      string `json:"user_id"`
	Body        string `json:"body"`
	CreatedAt   string `json:"created_at"`
	AuthorApodo string `json:"author_apodo"`
	AuthorBadge string `json:"author_badge"`
}

type LeaderRow struct {
	Apodo        string `json:"apodo"`
	Completed    int    `json:"completed"`
	Lessons      int    `json:"lessons"`
	LastActivity string `json:"last_activity"`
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

func userIDFromToken(token string) (string, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return "", errors.New("token inválido")
	}
	payload, err := decodeBase64URL(parts[1])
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

func decodeBase64URL(s string) ([]byte, error) {
	return base64.RawURLEncoding.DecodeString(s)
}

func (s *Service) do(ctx context.Context, method, path string, body any, prefer string, out any) error {
	tok, _, err := s.auth()
	if err != nil {
		return err
	}
	var reader io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, s.cfg.SupabaseURL+path, reader)
	if err != nil {
		return err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+tok)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if prefer != "" {
		req.Header.Set("Prefer", prefer)
	}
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

// SendReport guarda un reporte del usuario.
func (s *Service) SendReport(ctx context.Context, subject, body string) (*Report, error) {
	subject = strings.TrimSpace(subject)
	body = strings.TrimSpace(body)
	if len(subject) < 3 || len(subject) > 120 {
		return nil, errors.New("el asunto debe tener entre 3 y 120 caracteres")
	}
	if len(body) < 3 || len(body) > 4000 {
		return nil, errors.New("el mensaje debe tener entre 3 y 4000 caracteres")
	}
	_, uid, err := s.auth()
	if err != nil {
		return nil, err
	}
	var rows []Report
	if err := s.do(ctx, http.MethodPost, "/rest/v1/reports", map[string]string{
		"user_id": uid, "subject": subject, "body": body,
	}, "return=representation", &rows); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, errors.New("no se pudo guardar el reporte")
	}
	return &rows[0], nil
}

// ListMyReports devuelve los reportes del usuario.
func (s *Service) ListMyReports(ctx context.Context) ([]Report, error) {
	var out []Report
	if err := s.do(ctx, http.MethodGet, "/rest/v1/reports?select=id,subject,body,status,created_at&order=created_at.desc", nil, "", &out); err != nil {
		return nil, err
	}
	return out, nil
}

// ListChannels devuelve los canales del chat.
func (s *Service) ListChannels(ctx context.Context) ([]Channel, error) {
	var out []Channel
	if err := s.do(ctx, http.MethodGet, "/rest/v1/chat_channels?select=id,slug,name,category,position,min_plan&order=position.asc", nil, "", &out); err != nil {
		return nil, err
	}
	return out, nil
}

// ListMessages devuelve los últimos mensajes de un canal (más viejos primero).
func (s *Service) ListMessages(ctx context.Context, channelID string, limit int) ([]Message, error) {
	if strings.TrimSpace(channelID) == "" {
		return nil, errors.New("canal requerido")
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	q := url.Values{}
	q.Set("select", "id,channel_id,user_id,body,created_at,author_apodo,author_badge")
	q.Set("channel_id", "eq."+channelID)
	q.Set("order", "created_at.desc")
	q.Set("limit", fmt.Sprintf("%d", limit))
	var out []Message
	if err := s.do(ctx, http.MethodGet, "/rest/v1/chat_messages?"+q.Encode(), nil, "", &out); err != nil {
		return nil, err
	}
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return out, nil
}

// SendMessage publica un mensaje en un canal.
func (s *Service) SendMessage(ctx context.Context, channelID, body string) error {
	body = strings.TrimSpace(body)
	if strings.TrimSpace(channelID) == "" {
		return errors.New("canal requerido")
	}
	if body == "" || len(body) > 2000 {
		return errors.New("el mensaje debe tener entre 1 y 2000 caracteres")
	}
	_, uid, err := s.auth()
	if err != nil {
		return err
	}
	return s.do(ctx, http.MethodPost, "/rest/v1/chat_messages", map[string]string{
		"channel_id": channelID, "user_id": uid, "body": body,
	}, "return=minimal", nil)
}

// DeleteMessage borra un mensaje propio (RLS lo restringe al autor).
func (s *Service) DeleteMessage(ctx context.Context, messageID string) error {
	if strings.TrimSpace(messageID) == "" {
		return errors.New("mensaje requerido")
	}
	return s.do(ctx, http.MethodDelete, "/rest/v1/chat_messages?id=eq."+url.QueryEscape(messageID), nil, "return=minimal", nil)
}

// Leaderboard devuelve el ranking por lecciones completadas.
func (s *Service) Leaderboard(ctx context.Context) ([]LeaderRow, error) {
	var out []LeaderRow
	if err := s.do(ctx, http.MethodGet, "/rest/v1/leaderboard?select=apodo,completed,lessons,last_activity&order=completed.desc&limit=20", nil, "", &out); err != nil {
		return nil, err
	}
	return out, nil
}
