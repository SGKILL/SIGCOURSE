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
	ID               string `json:"id"`
	ChannelID        string `json:"channel_id"`
	UserID           string `json:"user_id"`
	Body             string `json:"body"`
	CreatedAt        string `json:"created_at"`
	AuthorApodo      string `json:"author_apodo"`
	AuthorBadge      string `json:"author_badge"`
	AuthorNameEffect string `json:"author_name_effect"`
	AuthorNameGlow   int    `json:"author_name_glow"`
}

// Mention es una mención @usuario recibida en el chat.
type Mention struct {
	ID          string `json:"id"`
	MessageID   string `json:"message_id"`
	ChannelID   string `json:"channel_id"`
	ChannelSlug string `json:"channel_slug"`
	ChannelName string `json:"channel_name"`
	AuthorApodo string `json:"author_apodo"`
	Body        string `json:"body"`
	CreatedAt   string `json:"created_at"`
	ReadAt      string `json:"read_at"`
}

// Announcement es una noticia, hackathon o evento publicado por el admin.
type Announcement struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	Body        string `json:"body"`
	Kind        string `json:"kind"`
	URL         string `json:"url"`
	AuthorApodo string `json:"author_apodo"`
	CreatedAt   string `json:"created_at"`
}

// Sanction es una medida de moderación: mute, kick o ban.
type Sanction struct {
	ID          string `json:"id"`
	Kind        string `json:"kind"`
	Reason      string `json:"reason"`
	ExpiresAt   string `json:"expires_at"`
	CreatedAt   string `json:"created_at"`
	AuthorApodo string `json:"author_apodo"`
}

// Broadcast es un aviso global enviado por el staff.
type Broadcast struct {
	ID          string `json:"id"`
	Message     string `json:"message"`
	Kind        string `json:"kind"`
	AuthorApodo string `json:"author_apodo"`
	CreatedAt   string `json:"created_at"`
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
	q.Set("select", "id,channel_id,user_id,body,created_at,author_apodo,author_badge,author_name_effect,author_name_glow")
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

// DeleteMessage borra un mensaje propio o, si el usuario es staff, cualquiera
// (RLS lo restringe al autor o a mod/admin).
func (s *Service) DeleteMessage(ctx context.Context, messageID string) error {
	if strings.TrimSpace(messageID) == "" {
		return errors.New("mensaje requerido")
	}
	return s.do(ctx, http.MethodDelete, "/rest/v1/chat_messages?id=eq."+url.QueryEscape(messageID), nil, "return=minimal", nil)
}

// MyRole devuelve el rol del usuario: user, mod o admin.
func (s *Service) MyRole(ctx context.Context) (string, error) {
	var role string
	if err := s.do(ctx, http.MethodPost, "/rest/v1/rpc/my_role", map[string]any{}, "", &role); err != nil {
		return "", err
	}
	return role, nil
}

// ListMentions devuelve las menciones @usuario recibidas, con su canal.
func (s *Service) ListMentions(ctx context.Context, limit int) ([]Mention, error) {
	if limit <= 0 || limit > 100 {
		limit = 20
	}
	var out []Mention
	if err := s.do(ctx, http.MethodPost, "/rest/v1/rpc/list_my_mentions",
		map[string]int{"p_limit": limit}, "", &out); err != nil {
		return nil, err
	}
	return out, nil
}

// MarkMentionsRead marca menciones como leídas.
func (s *Service) MarkMentionsRead(ctx context.Context, ids []string) (int, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	var updated int
	if err := s.do(ctx, http.MethodPost, "/rest/v1/rpc/mark_mentions_read",
		map[string]any{"p_ids": ids}, "", &updated); err != nil {
		return 0, err
	}
	return updated, nil
}

// ListAnnouncements devuelve los anuncios publicados por el equipo.
func (s *Service) ListAnnouncements(ctx context.Context) ([]Announcement, error) {
	var out []Announcement
	path := "/rest/v1/announcements?select=id,title,body,kind,url,author_apodo,created_at&order=created_at.desc&limit=50"
	if err := s.do(ctx, http.MethodGet, path, nil, "", &out); err != nil {
		return nil, err
	}
	return out, nil
}

var announcementKinds = map[string]bool{"hackathon": true, "evento": true, "noticia": true, "comunidad": true}

// CreateAnnouncement publica un anuncio (solo admin por RLS).
func (s *Service) CreateAnnouncement(ctx context.Context, title, body, kind, link string) (*Announcement, error) {
	title = strings.TrimSpace(title)
	body = strings.TrimSpace(body)
	kind = strings.ToLower(strings.TrimSpace(kind))
	link = strings.TrimSpace(link)
	if n := len([]rune(title)); n < 3 || n > 120 {
		return nil, errors.New("el título debe tener entre 3 y 120 caracteres")
	}
	if n := len([]rune(body)); n < 3 || n > 4000 {
		return nil, errors.New("el contenido debe tener entre 3 y 4000 caracteres")
	}
	if !announcementKinds[kind] {
		return nil, errors.New("tipo de anuncio inválido")
	}
	if link != "" {
		if len(link) > 300 || (!strings.HasPrefix(link, "https://") && !strings.HasPrefix(link, "http://")) {
			return nil, errors.New("el enlace debe empezar con http(s):// y tener menos de 300 caracteres")
		}
	}
	var rows []Announcement
	if err := s.do(ctx, http.MethodPost,
		"/rest/v1/announcements?select=id,title,body,kind,url,author_apodo,created_at",
		map[string]string{"title": title, "body": body, "kind": kind, "url": link},
		"return=representation", &rows); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, errors.New("no se pudo publicar el anuncio")
	}
	return &rows[0], nil
}

// DeleteAnnouncement borra un anuncio (solo admin por RLS).
func (s *Service) DeleteAnnouncement(ctx context.Context, id string) error {
	if strings.TrimSpace(id) == "" {
		return errors.New("anuncio requerido")
	}
	return s.do(ctx, http.MethodDelete, "/rest/v1/announcements?id=eq."+url.QueryEscape(id), nil, "return=minimal", nil)
}

var sanctionKinds = map[string]bool{"mute": true, "kick": true, "ban": true}

// ModerateUser aplica un mute, kick o ban (permisos validados en el servidor).
func (s *Service) ModerateUser(ctx context.Context, apodo, kind string, minutes int, reason string) (*Sanction, error) {
	apodo = strings.TrimSpace(apodo)
	kind = strings.ToLower(strings.TrimSpace(kind))
	reason = strings.TrimSpace(reason)
	if apodo == "" {
		return nil, errors.New("usuario requerido")
	}
	if !sanctionKinds[kind] {
		return nil, errors.New("acción inválida (mute, kick o ban)")
	}
	if minutes < 0 || minutes > 10080 {
		return nil, errors.New("los minutos deben estar entre 0 y 10080")
	}
	if n := len([]rune(reason)); n > 300 {
		return nil, errors.New("el motivo no puede superar 300 caracteres")
	}
	var out Sanction
	if err := s.do(ctx, http.MethodPost, "/rest/v1/rpc/moderate_user", map[string]any{
		"p_apodo": apodo, "p_kind": kind, "p_minutes": minutes, "p_reason": reason,
	}, "", &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// MyActiveSanction devuelve la sanción activa más severa, o nil.
func (s *Service) MyActiveSanction(ctx context.Context) (*Sanction, error) {
	var out *Sanction
	if err := s.do(ctx, http.MethodPost, "/rest/v1/rpc/my_active_sanction", map[string]any{}, "", &out); err != nil {
		return nil, err
	}
	return out, nil
}

// AckSanction marca un kick como mostrado.
func (s *Service) AckSanction(ctx context.Context, id string) error {
	if strings.TrimSpace(id) == "" {
		return errors.New("sanción requerida")
	}
	var ok bool
	return s.do(ctx, http.MethodPost, "/rest/v1/rpc/ack_sanction", map[string]string{"p_id": id}, "", &ok)
}

// RevokeSanction quita una sanción (staff).
func (s *Service) RevokeSanction(ctx context.Context, id string) error {
	if strings.TrimSpace(id) == "" {
		return errors.New("sanción requerida")
	}
	var ok bool
	return s.do(ctx, http.MethodPost, "/rest/v1/rpc/revoke_sanction", map[string]string{"p_id": id}, "", &ok)
}

// PurgeChannel borra todos los mensajes de un canal (staff).
func (s *Service) PurgeChannel(ctx context.Context, channelID string) (int, error) {
	if strings.TrimSpace(channelID) == "" {
		return 0, errors.New("canal requerido")
	}
	var n int
	err := s.do(ctx, http.MethodPost, "/rest/v1/rpc/purge_channel", map[string]string{"p_channel_id": channelID}, "", &n)
	return n, err
}

var broadcastKinds = map[string]bool{"info": true, "alerta": true, "mantenimiento": true}

// SendBroadcast manda un aviso a todos los usuarios conectados (staff).
func (s *Service) SendBroadcast(ctx context.Context, message, kind string) (*Broadcast, error) {
	message = strings.TrimSpace(message)
	kind = strings.ToLower(strings.TrimSpace(kind))
	if n := len([]rune(message)); n < 3 || n > 500 {
		return nil, errors.New("el aviso debe tener entre 3 y 500 caracteres")
	}
	if !broadcastKinds[kind] {
		return nil, errors.New("tipo de aviso inválido (info, alerta, mantenimiento)")
	}
	var out Broadcast
	if err := s.do(ctx, http.MethodPost, "/rest/v1/rpc/broadcast_send", map[string]string{
		"p_message": message, "p_kind": kind,
	}, "", &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// ListBroadcasts devuelve los avisos vigentes.
func (s *Service) ListBroadcasts(ctx context.Context, limit int) ([]Broadcast, error) {
	if limit <= 0 || limit > 20 {
		limit = 5
	}
	var out []Broadcast
	if err := s.do(ctx, http.MethodPost, "/rest/v1/rpc/list_broadcasts", map[string]int{"p_limit": limit}, "", &out); err != nil {
		return nil, err
	}
	return out, nil
}

// Leaderboard devuelve el ranking por lecciones completadas.
func (s *Service) Leaderboard(ctx context.Context) ([]LeaderRow, error) {
	var out []LeaderRow
	if err := s.do(ctx, http.MethodGet, "/rest/v1/leaderboard?select=apodo,completed,lessons,last_activity&order=completed.desc&limit=20", nil, "", &out); err != nil {
		return nil, err
	}
	return out, nil
}
