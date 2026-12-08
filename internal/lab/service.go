package lab

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/creack/pty"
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

type LabSummary struct {
	ID           string `json:"id"`
	CourseID     string `json:"course_id"`
	Title        string `json:"title"`
	TimeLimitMin int    `json:"time_limit_min"`
}

type LabSession struct {
	AttemptID    string `json:"attempt_id"`
	LabID        string `json:"lab_id"`
	Title        string `json:"title"`
	Instructions string `json:"instructions"`
	Workdir      string `json:"workdir"`
}

type Grade struct {
	Grade    int    `json:"grade"`
	Passed   bool   `json:"passed"`
	Feedback string `json:"feedback"`
}

type session struct {
	attemptID string
	labID     string
	title     string
	workdir   string
	policy    Policy
	cmd       *exec.Cmd
	ptmx      *os.File
	cancel    context.CancelFunc
	tracker   Tracker
}

type Service struct {
	cfg    Config
	client *http.Client
	token  func() string
	emit   func(name string, data any)

	mu   sync.Mutex
	sess *session
}

func NewService(cfg Config, token func() string, emit func(name string, data any)) *Service {
	if emit == nil {
		emit = func(string, any) {}
	}
	return &Service{cfg: cfg, client: &http.Client{Timeout: 20 * time.Second}, token: token, emit: emit}
}

func (s *Service) auth() (string, error) {
	tok := strings.TrimSpace(s.token())
	if tok == "" {
		return "", errors.New("sesión requerida")
	}
	return tok, nil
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

// Available informa si Firejail está instalado (labs deshabilitados si no).
func (s *Service) Available() (bool, string) {
	path, err := exec.LookPath("firejail")
	if err != nil {
		return false, "firejail no está instalado: los labs quedan deshabilitados"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, path, "--version").Output() // #nosec G204 -- path de LookPath y argumento fijo.
	if err != nil {
		return true, "firejail instalado (no se pudo leer la versión)"
	}
	first := strings.SplitN(strings.TrimSpace(string(out)), "\n", 2)[0]
	return true, first
}

// ListCourseLabs devuelve los labs publicados de un curso.
func (s *Service) ListCourseLabs(ctx context.Context, courseID string) ([]LabSummary, error) {
	tok, err := s.auth()
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		s.cfg.SupabaseURL+"/rest/v1/labs?select=id,course_id,title,time_limit_min&course_id=eq."+courseID+"&order=title.asc", nil)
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
		return nil, fmt.Errorf("labs: %s", extractError(data))
	}
	var out []LabSummary
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, err
	}
	return out, nil
}

const labRC = `PS1='lab$ '
HISTFILE=/dev/null
set +o history
bind 'set disable-completion on' 2>/dev/null
bind 'set enable-bracketed-paste off' 2>/dev/null
umask 022
cd "$HOME" 2>/dev/null
printf 'SIGCOURSE lab sandbox\\n'
`

// StartLab arranca (o retoma) un intento y abre la shell en Firejail.
func (s *Service) StartLab(ctx context.Context, labID string) (*LabSession, error) {
	if strings.TrimSpace(labID) == "" {
		return nil, errors.New("lab requerido")
	}
	firejail, err := exec.LookPath("firejail")
	if err != nil {
		return nil, errors.New("firejail no está instalado: los labs quedan deshabilitados")
	}
	var started struct {
		AttemptID    string   `json:"attempt_id"`
		LabID        string   `json:"lab_id"`
		Title        string   `json:"title"`
		Instructions string   `json:"instructions"`
		Allowlist    []string `json:"allowlist"`
		Denylist     []string `json:"denylist"`
		TimeLimitMin int      `json:"time_limit_min"`
	}
	if err := s.rpc(ctx, "start_lab", map[string]string{"p_lab_id": labID}, &started); err != nil {
		return nil, err
	}
	if started.AttemptID == "" {
		return nil, errors.New("respuesta inválida de start_lab")
	}

	s.KillLab()

	home, err := os.UserHomeDir()
	if err != nil {
		return nil, err
	}
	workdir := filepath.Join(home, ".local", "share", "sigcourse", "labs", started.AttemptID)
	profileDir := filepath.Join(home, ".config", "sigcourse", "profiles")
	rcDir := filepath.Join(home, ".config", "sigcourse", "labs")
	for _, dir := range []string{workdir, profileDir, rcDir} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			return nil, err
		}
	}
	profilePath := filepath.Join(profileDir, started.LabID+".profile")
	rcPath := filepath.Join(rcDir, started.AttemptID+".rc")
	if err := os.WriteFile(profilePath, []byte(RenderProfile(ProfileConfig{Home: home, Workdir: workdir})), 0o600); err != nil {
		return nil, err
	}
	if err := os.WriteFile(rcPath, []byte(labRC), 0o600); err != nil {
		return nil, err
	}

	var runCtx context.Context
	var cancel context.CancelFunc
	if started.TimeLimitMin > 0 {
		runCtx, cancel = context.WithTimeout(context.Background(), time.Duration(started.TimeLimitMin)*time.Minute)
	} else {
		runCtx, cancel = context.WithCancel(context.Background())
	}
	cmd := exec.CommandContext(runCtx, firejail, "--quiet", "--profile="+profilePath, "--", "/bin/bash", "--noprofile", "--rcfile", rcPath, "-i") // #nosec G204 -- firejail de LookPath, argumentos controlados.
	cmd.Dir = workdir
	cmd.Env = []string{
		"HOME=" + workdir,
		"PATH=/usr/local/bin:/usr/bin:/bin",
		"TERM=xterm-256color",
		"LANG=C.UTF-8",
		"SHELL=/bin/bash",
	}
	ptmx, err := pty.StartWithSize(cmd, &pty.Winsize{Rows: 30, Cols: 100})
	if err != nil {
		cancel()
		return nil, fmt.Errorf("no se pudo iniciar el sandbox: %w", err)
	}

	sess := &session{
		attemptID: started.AttemptID,
		labID:     started.LabID,
		title:     started.Title,
		workdir:   workdir,
		policy:    Policy{Allow: started.Allowlist, Deny: started.Denylist},
		cmd:       cmd,
		ptmx:      ptmx,
		cancel:    cancel,
	}
	s.mu.Lock()
	s.sess = sess
	s.mu.Unlock()
	go s.readLoop(sess)

	return &LabSession{
		AttemptID:    started.AttemptID,
		LabID:        started.LabID,
		Title:        started.Title,
		Instructions: started.Instructions,
		Workdir:      workdir,
	}, nil
}

func (s *Service) readLoop(sess *session) {
	buf := make([]byte, 4096)
	for {
		n, err := sess.ptmx.Read(buf)
		if n > 0 {
			s.emit("lab:output", string(buf[:n]))
		}
		if err != nil {
			s.emit("lab:exit", "")
			return
		}
	}
}

// LabWrite recibe las teclas de xterm, valida los comandos y reenvía al PTY.
func (s *Service) LabWrite(data string) error {
	if len(data) > 4096 {
		return errors.New("entrada demasiado grande")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.sess == nil {
		return errors.New("no hay lab activo")
	}
	forward, blocked := s.sess.tracker.Feed(data, s.sess.policy.Check)
	if forward != "" {
		if _, err := s.sess.ptmx.Write([]byte(forward)); err != nil {
			return err
		}
	}
	for _, b := range blocked {
		s.emit("lab:output", "\r\n\x1b[31m[bloqueado] "+b+"\x1b[0m\r\n"+
			"\x1b[33mSIGTERM: ese comando no está en la allowlist del lab. Prueba con uno permitido o preguntame en el chat.\x1b[0m\r\n")
	}
	return nil
}

// LabResize ajusta el PTY al tamaño de xterm.
func (s *Service) LabResize(cols, rows int) error {
	if cols < 20 || cols > 500 || rows < 5 || rows > 200 {
		return errors.New("tamaño inválido")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.sess == nil {
		return errors.New("no hay lab activo")
	}
	return pty.Setsize(s.sess.ptmx, &pty.Winsize{Cols: uint16(cols), Rows: uint16(rows)})
}

func captureEvidence(dir string) (map[string]any, error) {
	files := make([]map[string]any, 0, 32)
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	defer func() { _ = root.Close() }()
	err = filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(dir, p)
		if err != nil || strings.HasPrefix(rel, ".") {
			return nil
		}
		info, err := d.Info()
		if err != nil || info.Size() > 5<<20 {
			return nil
		}
		h := sha256.New()
		f, err := root.Open(rel)
		if err != nil {
			return nil
		}
		_, _ = io.Copy(h, f)
		_ = f.Close()
		files = append(files, map[string]any{
			"path":   filepath.ToSlash(rel),
			"sha256": hex.EncodeToString(h.Sum(nil)),
			"size":   info.Size(),
		})
		return nil
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"files":       files,
		"captured_at": time.Now().UTC().Format(time.RFC3339),
	}, nil
}

// SubmitLab captura la evidencia del workdir, la califica y cierra el sandbox.
func (s *Service) SubmitLab(ctx context.Context) (*Grade, error) {
	s.mu.Lock()
	sess := s.sess
	s.mu.Unlock()
	if sess == nil {
		return nil, errors.New("no hay lab activo")
	}
	evidence, err := captureEvidence(sess.workdir)
	if err != nil {
		return nil, err
	}
	var grade Grade
	if err := s.rpc(ctx, "grade_lab", map[string]any{"p_attempt_id": sess.attemptID, "p_evidence": evidence}, &grade); err != nil {
		return nil, err
	}
	s.KillLab()
	return &grade, nil
}

// KillLab cierra el sandbox y mata todo el grupo de procesos.
func (s *Service) KillLab() {
	s.mu.Lock()
	sess := s.sess
	s.sess = nil
	s.mu.Unlock()
	if sess == nil {
		return
	}
	if sess.cancel != nil {
		sess.cancel()
	}
	if sess.ptmx != nil {
		_ = sess.ptmx.Close()
	}
	if sess.cmd != nil && sess.cmd.Process != nil {
		pid := sess.cmd.Process.Pid
		_ = syscall.Kill(-pid, syscall.SIGKILL)
		_ = sess.cmd.Process.Kill()
		_ = sess.cmd.Wait()
	}
}
