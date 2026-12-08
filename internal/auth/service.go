package auth

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/mail"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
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

type Session struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	TokenType    string `json:"token_type"`
	ExpiresIn    int    `json:"expires_in"`
	User         User   `json:"user"`
}

type User struct {
	ID           string       `json:"id"`
	Email        string       `json:"email"`
	UserMetadata UserMetadata `json:"user_metadata"`
}

type UserMetadata struct {
	Apodo     string   `json:"apodo"`
	Nombre    string   `json:"nombre"`
	Apellido  string   `json:"apellido"`
	Pais      string   `json:"pais"`
	Idioma    string   `json:"idioma"`
	Intereses []string `json:"intereses"`
}

type MFAFactor struct {
	ID           string `json:"id"`
	FriendlyName string `json:"friendly_name"`
	FactorType   string `json:"factor_type"`
	Status       string `json:"status"`
}

type AuthenticatorAssuranceLevel struct {
	CurrentLevel string `json:"currentLevel"`
	NextLevel    string `json:"nextLevel"`
}

type MFAEnrollResponse struct {
	ID   string     `json:"id"`
	Type string     `json:"type"`
	TOTP enrollTOTP `json:"totp"`
}

type enrollTOTP struct {
	QRCode string `json:"qr_code"`
	Secret string `json:"secret"`
	URI    string `json:"uri"`
}

type LoginResult struct {
	Session          *Session `json:"session,omitempty"`
	MFARequired      bool     `json:"mfa_required"`
	FactorID         string   `json:"factor_id,omitempty"`
	ChallengeID      string   `json:"challenge_id,omitempty"`
	EnrollmentNeeded bool     `json:"enrollment_needed"`
}

type Service struct {
	cfg    Config
	client *http.Client
	mu     sync.RWMutex
	sess   *Session
	sleep  func(context.Context, time.Duration) error
}

func NewService(cfg Config) *Service {
	return &Service{
		cfg:    cfg,
		client: &http.Client{Timeout: 20 * time.Second},
		sleep:  sleepCtx,
	}
}

func sleepCtx(ctx context.Context, d time.Duration) error {
	if d <= 0 {
		return nil
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

// retryDelay respeta Retry-After y, si falta, usa backoff exponencial acotado.
func retryDelay(retryAfter string, attempt int) time.Duration {
	if secs, err := strconv.Atoi(strings.TrimSpace(retryAfter)); err == nil && secs > 0 {
		d := time.Duration(secs) * time.Second
		if d > 30*time.Second {
			return 30 * time.Second
		}
		return d
	}
	d := 500 * time.Millisecond * time.Duration(1<<(attempt-1))
	if d > 8*time.Second {
		return 8 * time.Second
	}
	return d
}

func (s *Service) CurrentSession() *Session {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.sess == nil {
		return nil
	}
	cp := *s.sess
	if cp.User.UserMetadata.Intereses == nil {
		cp.User.UserMetadata.Intereses = []string{}
	}
	return &cp
}

func (s *Service) AccessToken() string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.sess == nil {
		return ""
	}
	return s.sess.AccessToken
}

func (s *Service) setSession(sess *Session) {
	s.mu.Lock()
	s.sess = sess
	s.mu.Unlock()
}

func (s *Service) ClearSession() { s.mu.Lock(); s.sess = nil; s.mu.Unlock() }

func (s *Service) doJSON(ctx context.Context, method, path, token string, body any, out any) error {
	var payload []byte
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return err
		}
		payload = b
	}
	const maxAttempts = 3
	wait := time.Duration(0)
	for attempt := 1; attempt <= maxAttempts; attempt++ {
		if err := s.sleep(ctx, wait); err != nil {
			return err
		}
		var r io.Reader
		if payload != nil {
			r = bytes.NewReader(payload)
		}
		req, err := http.NewRequestWithContext(ctx, method, s.cfg.SupabaseURL+path, r)
		if err != nil {
			return err
		}
		req.Header.Set("apikey", s.cfg.AnonKey)
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		} else {
			req.Header.Set("Authorization", "Bearer "+s.cfg.AnonKey)
		}
		if payload != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := s.client.Do(req)
		if err != nil {
			return err
		}
		data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		_ = resp.Body.Close()
		if (resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusServiceUnavailable) && attempt < maxAttempts {
			wait = retryDelay(resp.Header.Get("Retry-After"), attempt)
			continue
		}
		if resp.StatusCode >= 400 {
			msg := extractError(data)
			if msg == "" {
				msg = resp.Status
			}
			return fmt.Errorf("%s", msg)
		}
		if out != nil && len(data) > 0 {
			if err := json.Unmarshal(data, out); err != nil {
				return err
			}
		}
		return nil
	}
	return errors.New("el servidor está saturado: intenta de nuevo en unos segundos")
}

func extractError(data []byte) string {
	var m map[string]any
	if err := json.Unmarshal(data, &m); err != nil {
		return strings.TrimSpace(string(data))
	}
	for _, k := range []string{"msg", "message", "error_description", "error"} {
		if v, ok := m[k].(string); ok && strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

type signUpRequest struct {
	Email    string         `json:"email"`
	Password string         `json:"password"`
	Data     map[string]any `json:"data,omitempty"`
}
type signInRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (s *Service) Register(ctx context.Context, nombre, apellido, pais, apodo, email, lang string, interests []string, password string) (*Session, error) {
	apodo = strings.TrimSpace(apodo)
	email = strings.ToLower(strings.TrimSpace(email))
	if addr, err := mail.ParseAddress(email); err != nil || addr.Address != email {
		return nil, errors.New("email inválido")
	}
	body := signUpRequest{Email: email, Password: password, Data: map[string]any{
		"nombre": strings.TrimSpace(nombre), "apellido": strings.TrimSpace(apellido),
		"pais": strings.ToUpper(strings.TrimSpace(pais)), "apodo": apodo,
		"idioma": normalizeLang(lang), "intereses": sanitizeInterests(interests),
	}}
	var sess Session
	if err := s.doJSON(ctx, http.MethodPost, "/auth/v1/signup", "", body, &sess); err != nil {
		return nil, err
	}
	if sess.AccessToken == "" {
		// con confirmación de email el signup no devuelve sesión: probamos login directo
		var login Session
		loginErr := s.doJSON(ctx, http.MethodPost, "/auth/v1/token?grant_type=password", "",
			signInRequest{Email: email, Password: password}, &login)
		if loginErr != nil || login.AccessToken == "" {
			if loginErr != nil && strings.Contains(strings.ToLower(loginErr.Error()), "not confirmed") {
				return nil, errors.New("cuenta creada: confirma tu email antes de iniciar sesión (revisa también el spam)")
			}
			return nil, errors.New("no se pudo completar el registro: revisa los datos o inicia sesión si ya tienes cuenta")
		}
		sess = login
	}
	s.setSession(&sess)
	if err := s.ensureProfile(ctx, &sess, nombre, apellido, pais, apodo, email); err != nil {
		return nil, err
	}
	return s.CurrentSession(), nil
}

// ResendConfirmation reenvía el email de confirmación de una cuenta.
func (s *Service) ResendConfirmation(ctx context.Context, email string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	if addr, err := mail.ParseAddress(email); err != nil || addr.Address != email {
		return errors.New("email inválido")
	}
	return s.doJSON(ctx, http.MethodPost, "/auth/v1/resend", "",
		map[string]string{"type": "signup", "email": email}, nil)
}

// normalizeLang deja solo ES o EN (vacío = sin preferencia).
func normalizeLang(lang string) string {
	v := strings.ToLower(strings.TrimSpace(lang))
	switch {
	case strings.HasPrefix(v, "es"), strings.HasPrefix(v, "spanish"):
		return "ES"
	case strings.HasPrefix(v, "en"), strings.HasPrefix(v, "ingl"):
		return "EN"
	default:
		return ""
	}
}

// sanitizeInterests normaliza la lista de intereses y la acota a 8 entradas únicas.
func sanitizeInterests(in []string) []string {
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

// UpdateInterests guarda los intereses del usuario y devuelve la sesión actualizada.
func (s *Service) updateMetadata(ctx context.Context, meta UserMetadata) (*Session, error) {
	sess := s.CurrentSession()
	if sess == nil {
		return nil, errors.New("sin sesión")
	}
	body := map[string]any{"data": map[string]any{
		"nombre": meta.Nombre, "apellido": meta.Apellido, "pais": meta.Pais,
		"apodo": meta.Apodo, "idioma": normalizeLang(meta.Idioma), "intereses": sanitizeInterests(meta.Intereses),
	}}
	var user User
	if err := s.doJSON(ctx, http.MethodPut, "/auth/v1/user", sess.AccessToken, body, &user); err != nil {
		return nil, err
	}
	s.mu.Lock()
	if s.sess != nil {
		s.sess.User = user
	}
	s.mu.Unlock()
	return s.CurrentSession(), nil
}

func (s *Service) UpdateInterests(ctx context.Context, interests []string) (*Session, error) {
	sess := s.CurrentSession()
	if sess == nil {
		return nil, errors.New("sin sesión")
	}
	meta := sess.User.UserMetadata
	meta.Intereses = interests
	return s.updateMetadata(ctx, meta)
}

// UpdateLanguage cambia el idioma de preferencia de la ruta de estudio.
func (s *Service) UpdateLanguage(ctx context.Context, lang string) (*Session, error) {
	sess := s.CurrentSession()
	if sess == nil {
		return nil, errors.New("sin sesión")
	}
	meta := sess.User.UserMetadata
	meta.Idioma = lang
	return s.updateMetadata(ctx, meta)
}

func (s *Service) ensureProfile(ctx context.Context, sess *Session, nombre, apellido, pais, apodo, email string) error {
	payload := map[string]any{"id": sess.User.ID, "nombre": strings.TrimSpace(nombre), "apellido": strings.TrimSpace(apellido), "pais": strings.ToUpper(strings.TrimSpace(pais)), "apodo": strings.TrimSpace(apodo), "email": email}
	b, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.SupabaseURL+"/rest/v1/profiles?on_conflict=id", bytes.NewReader(b))
	if err != nil {
		return err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+sess.AccessToken)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Prefer", "resolution=merge-duplicates,return=minimal")
	resp, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode >= 400 {
		data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		msg := extractError(data)
		if msg == "" {
			msg = resp.Status
		}
		return fmt.Errorf("crear perfil: %s", msg)
	}
	return nil
}

func (s *Service) ResolveApodo(ctx context.Context, apodo string) (string, error) {
	var email string
	if err := s.doJSON(ctx, http.MethodPost, "/rest/v1/rpc/resolve_apodo", "", map[string]any{"p_apodo": strings.TrimSpace(apodo)}, &email); err != nil {
		return "", err
	}
	email = strings.Trim(strings.TrimSpace(email), `"`)
	if email == "" {
		return "", errors.New("apodo no encontrado")
	}
	return email, nil
}

// loginEmail permite iniciar sesión con el email directamente, sin pasar por
// resolve_apodo. Es necesario cuando la cuenta existe pero el perfil todavía
// no (por ejemplo, tras confirmar un registro por email).
func loginEmail(input string) (string, bool) {
	v := strings.ToLower(strings.TrimSpace(input))
	if strings.Contains(v, "@") {
		return v, true
	}
	return "", false
}

// ensureProfileFromSession repara el perfil que el registro no pudo crear
// cuando el email requería confirmación.
func (s *Service) ensureProfileFromSession(ctx context.Context) error {
	sess := s.CurrentSession()
	if sess == nil {
		return errors.New("sin sesión")
	}
	meta := sess.User.UserMetadata
	apodo := strings.TrimSpace(meta.Apodo)
	if apodo == "" {
		return nil
	}
	q := url.Values{}
	q.Set("select", "id")
	q.Set("id", "eq."+sess.User.ID)
	q.Set("limit", "1")
	var rows []map[string]any
	if err := s.doJSON(ctx, http.MethodGet, "/rest/v1/profiles?"+q.Encode(), sess.AccessToken, nil, &rows); err != nil {
		return fmt.Errorf("consultar perfil: %w", err)
	}
	if len(rows) > 0 {
		return nil
	}
	return s.ensureProfile(ctx, sess, meta.Nombre, meta.Apellido, meta.Pais, apodo, sess.User.Email)
}

func (s *Service) Login(ctx context.Context, apodo, password string) (*LoginResult, error) {
	email, isEmail := loginEmail(apodo)
	if !isEmail {
		resolved, err := s.ResolveApodo(ctx, apodo)
		if err != nil {
			return nil, errors.New("credenciales inválidas")
		}
		email = resolved
	}
	var sess Session
	if err := s.doJSON(ctx, http.MethodPost, "/auth/v1/token?grant_type=password", "", signInRequest{Email: email, Password: password}, &sess); err != nil {
		return nil, errors.New("credenciales inválidas")
	}
	s.setSession(&sess)
	if err := s.ensureProfileFromSession(ctx); err != nil {
		return nil, err
	}
	return s.evaluateMFA(ctx)
}

// HasVerifiedTOTP informa si la cuenta ya tiene un factor TOTP verificado.
func (s *Service) HasVerifiedTOTP(ctx context.Context) (bool, error) {
	sess := s.CurrentSession()
	if sess == nil {
		return false, errors.New("sin sesión")
	}
	factors, err := s.listFactors(ctx, sess.AccessToken)
	if err != nil {
		return false, err
	}
	for _, f := range factors {
		if f.FactorType == "totp" && f.Status == "verified" {
			return true, nil
		}
	}
	return false, nil
}

func (s *Service) evaluateMFA(ctx context.Context) (*LoginResult, error) {
	sess := s.CurrentSession()
	if sess == nil {
		return nil, errors.New("sin sesión")
	}
	factors, err := s.listFactors(ctx, sess.AccessToken)
	if err != nil {
		return nil, err
	}
	var verified *MFAFactor
	for i := range factors {
		if factors[i].FactorType == "totp" && factors[i].Status == "verified" {
			verified = &factors[i]
			break
		}
	}
	if verified == nil {
		return &LoginResult{Session: sess, EnrollmentNeeded: true}, nil
	}
	challengeID, err := s.createChallenge(ctx, sess.AccessToken, verified.ID)
	if err != nil {
		return nil, err
	}
	return &LoginResult{
		Session:     sess,
		MFARequired: true,
		FactorID:    verified.ID,
		ChallengeID: challengeID,
	}, nil
}

func (s *Service) listFactors(ctx context.Context, token string) ([]MFAFactor, error) {
	var out struct {
		Factors []MFAFactor `json:"factors"`
	}
	if err := s.doJSON(ctx, http.MethodGet, "/auth/v1/user", token, nil, &out); err != nil {
		return nil, err
	}
	return out.Factors, nil
}

func (s *Service) EnrollTOTP(ctx context.Context) (*MFAEnrollResponse, error) {
	sess := s.CurrentSession()
	if sess == nil {
		return nil, errors.New("sin sesión")
	}
	// Remove stale unverified TOTP factors so re-enroll works cleanly.
	factors, err := s.listFactors(ctx, sess.AccessToken)
	if err == nil {
		for _, f := range factors {
			if f.FactorType == "totp" && f.Status != "verified" {
				_ = s.doJSON(ctx, http.MethodDelete, "/auth/v1/factors/"+f.ID, sess.AccessToken, nil, nil)
			}
		}
	}
	var out MFAEnrollResponse
	if err := s.doJSON(ctx, http.MethodPost, "/auth/v1/factors", sess.AccessToken, map[string]any{
		"factor_type": "totp", "friendly_name": "sigcourse-totp",
	}, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (s *Service) createChallenge(ctx context.Context, token, factorID string) (string, error) {
	var out struct {
		ID string `json:"id"`
	}
	if err := s.doJSON(ctx, http.MethodPost, "/auth/v1/factors/"+factorID+"/challenge", token, map[string]any{}, &out); err != nil {
		return "", err
	}
	if out.ID == "" {
		return "", errors.New("challenge inválido")
	}
	return out.ID, nil
}

func (s *Service) ChallengeAndVerify(ctx context.Context, factorID, code string) (*Session, error) {
	sess := s.CurrentSession()
	if sess == nil {
		return nil, errors.New("sin sesión")
	}
	challengeID, err := s.createChallenge(ctx, sess.AccessToken, factorID)
	if err != nil {
		return nil, err
	}
	return s.VerifyTOTP(ctx, factorID, challengeID, code)
}

func (s *Service) VerifyTOTP(ctx context.Context, factorID, challengeID, code string) (*Session, error) {
	sess := s.CurrentSession()
	if sess == nil {
		return nil, errors.New("sin sesión")
	}
	var out Session
	if err := s.doJSON(ctx, http.MethodPost, "/auth/v1/factors/"+factorID+"/verify", sess.AccessToken, map[string]any{
		"challenge_id": challengeID, "code": strings.TrimSpace(code),
	}, &out); err != nil {
		return nil, err
	}
	if out.AccessToken == "" {
		return nil, errors.New("verificación TOTP falló")
	}
	s.setSession(&out)
	return s.CurrentSession(), nil
}

func (s *Service) VerifyEnrollTOTP(ctx context.Context, factorID, code string) (*Session, error) {
	sess := s.CurrentSession()
	if sess == nil {
		return nil, errors.New("sin sesión")
	}
	challengeID, err := s.createChallenge(ctx, sess.AccessToken, factorID)
	if err != nil {
		return nil, err
	}
	return s.VerifyTOTP(ctx, factorID, challengeID, code)
}

func (s *Service) HasAcceptedTerms(ctx context.Context, versionID string) (bool, error) {
	sess := s.CurrentSession()
	if sess == nil {
		return false, errors.New("sin sesión")
	}
	if strings.TrimSpace(versionID) == "" {
		return false, nil
	}
	q := url.Values{}
	q.Set("select", "id")
	q.Set("user_id", "eq."+sess.User.ID)
	q.Set("version_id", "eq."+versionID)
	q.Set("limit", "1")
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.SupabaseURL+"/rest/v1/terms_acceptances?"+q.Encode(), nil)
	if err != nil {
		return false, err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+sess.AccessToken)
	resp, err := s.client.Do(req)
	if err != nil {
		return false, err
	}
	defer func() { _ = resp.Body.Close() }()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return false, fmt.Errorf("términos aceptados: %s", extractError(data))
	}
	var rows []struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(data, &rows); err != nil {
		return false, err
	}
	return len(rows) > 0, nil
}

func (s *Service) AcceptTerms(ctx context.Context, versionID, appVersion string) error {
	sess := s.CurrentSession()
	if sess == nil {
		return errors.New("sin sesión")
	}
	payload := map[string]any{"user_id": sess.User.ID, "version_id": versionID, "app_version": appVersion}
	b, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.SupabaseURL+"/rest/v1/terms_acceptances?on_conflict=user_id,version_id", bytes.NewReader(b))
	if err != nil {
		return err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+sess.AccessToken)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Prefer", "resolution=merge-duplicates,return=minimal")
	resp, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode >= 400 {
		data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		msg := extractError(data)
		if msg == "" {
			msg = resp.Status
		}
		return fmt.Errorf("aceptar términos: %s", msg)
	}
	return nil
}

func (s *Service) LatestTerms(ctx context.Context) (map[string]any, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.SupabaseURL+"/rest/v1/terms_versions?select=id,version,body_md,published_at&order=version.desc&limit=1", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+s.cfg.AnonKey)
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("términos: %s", extractError(data))
	}
	var rows []map[string]any
	if err := json.Unmarshal(data, &rows); err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, errors.New("no hay términos publicados")
	}
	return rows[0], nil
}

func (s *Service) RestoreSession(ctx context.Context, refreshToken string) (*Session, error) {
	refreshToken = strings.TrimSpace(refreshToken)
	if refreshToken == "" {
		return nil, errors.New("refresh token vacío")
	}
	var sess Session
	if err := s.doJSON(ctx, http.MethodPost, "/auth/v1/token?grant_type=refresh_token", "", map[string]any{"refresh_token": refreshToken}, &sess); err != nil {
		return nil, err
	}
	if sess.AccessToken == "" {
		return nil, errors.New("no se pudo restaurar sesión")
	}
	s.setSession(&sess)
	return s.CurrentSession(), nil
}

func (s *Service) Logout() {
	s.ClearSession()
}
