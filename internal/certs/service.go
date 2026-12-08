// Paquete certs: emisión de certificados (RPC) y exportación a PDF con WeasyPrint.
package certs

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"html/template"
	"image/color"
	"io"
	"math"
	"math/rand"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	qrcode "github.com/skip2/go-qrcode"
)

//go:embed assets/font.woff
var fontData []byte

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
	return &Service{cfg: cfg, client: &http.Client{Timeout: 30 * time.Second}, token: token}
}

type Certificate struct {
	Serial      string `json:"serial"`
	Hash        string `json:"hash"`
	CourseTitle string `json:"course_title"`
	Apodo       string `json:"apodo"`
	IssuedAt    string `json:"issued_at"`
	Already     bool   `json:"already"`
}

type CourseRef struct {
	Title string `json:"title"`
}

type CertificateRow struct {
	Serial   string    `json:"serial"`
	Hash     string    `json:"hash"`
	IssuedAt string    `json:"issued_at"`
	Course   CourseRef `json:"course"`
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

// IssueCertificate emite (o devuelve) el certificado de un curso completado.
func (s *Service) IssueCertificate(ctx context.Context, courseID string) (*Certificate, error) {
	tok, err := s.auth()
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(courseID) == "" {
		return nil, errors.New("curso requerido")
	}
	body, err := json.Marshal(map[string]string{"p_course_id": courseID})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.SupabaseURL+"/rest/v1/rpc/issue_certificate", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("%s", extractError(data))
	}
	var out Certificate
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// ListCertificates devuelve los certificados del usuario.
func (s *Service) ListCertificates(ctx context.Context) ([]CertificateRow, error) {
	tok, err := s.auth()
	if err != nil {
		return nil, err
	}
	q := url.Values{}
	q.Set("select", "serial,hash,issued_at,course:courses(title)")
	q.Set("order", "issued_at.desc")
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.SupabaseURL+"/rest/v1/certificates?"+q.Encode(), nil)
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
		return nil, fmt.Errorf("certificados: %s", extractError(data))
	}
	var out []CertificateRow
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, err
	}
	return out, nil
}

type templateData struct {
	Apodo  string
	Course string
	Serial string
	Hash   string
	Date   string
}

const certHTML = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<style>
@font-face { font-family: "JetBrains Mono"; src: url("font.woff"); }
@page { size: A4 landscape; margin: 0; background: #050805; }
body { margin: 0; background: #050805; color: #00ff41; font-family: "JetBrains Mono", monospace; }
.cert { position: relative; overflow: hidden; box-sizing: border-box; width: 297mm; height: 210mm; padding: 16mm 20mm; border: 2px solid #1f7a33; }
.circuit { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0.55; }
.content { position: relative; display: flex; flex-direction: column; height: 100%; }
.brand { font-size: 10pt; letter-spacing: 2px; color: #1f7a33; margin: 0; }
h1 { font-size: 26pt; margin: 10mm 0 2mm; letter-spacing: 3px; text-shadow: 0 0 6px rgba(0,255,65,0.55); }
.sub { font-size: 11pt; color: #c8ffc8; margin: 2mm 0; }
.name { font-size: 20pt; margin: 4mm 0; text-shadow: 0 0 8px rgba(0,255,65,0.65); }
.course { font-size: 14pt; color: #c8ffc8; margin: 3mm 0 6mm; }
.date { font-size: 10pt; color: #1f7a33; }
.bottom { margin-top: auto; display: flex; align-items: flex-end; gap: 8mm; }
.bottom img { width: 36mm; height: 36mm; }
.meta { font-size: 8pt; color: #1f7a33; line-height: 1.6; word-break: break-all; }
.disclaimer { font-size: 7.5pt; color: #1f7a33; border-top: 1px solid #1f7a33; margin-top: 5mm; padding-top: 3mm; }
</style>
</head>
<body>
<div class="cert">
  <img src="circuit.svg" class="circuit" alt="">
  <div class="content">
    <p class="brand">SIGKILL // SIGCOURSE</p>
    <h1>CERTIFICADO DE PARTICIPACION</h1>
    <p class="sub">Se otorga a</p>
    <p class="name">{{.Apodo}}</p>
    <p class="sub">por completar el curso</p>
    <p class="course">{{.Course}}</p>
    <p class="date">emitido: {{.Date}}</p>
    <div class="bottom">
      <img src="qr.png" alt="QR">
      <div class="meta">
        serial: {{.Serial}}<br>
        hash: {{.Hash}}
      </div>
    </div>
    <p class="disclaimer">Certificado de participación comunitaria. Sin validez legal, académica ni institucional. Emitido por la comunidad SIGKILL.</p>
  </div>
</div>
</body>
</html>
`

func renderHTML(data templateData) ([]byte, error) {
	tmpl, err := template.New("cert").Parse(certHTML)
	if err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	if err := tmpl.Execute(&buf, data); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// circuitSVG dibuja una placa de circuito determinística a partir del serial:
// mismo certificado, mismo fondo; certificados distintos, trazas distintas.
func circuitSVG(seed string, width, height int) []byte {
	h := fnv.New64a()
	_, _ = h.Write([]byte(seed))
	// #nosec G115 -- el valor se enmascara para caber siempre en int64.
	rndSeed := int64(h.Sum64() & math.MaxInt64)
	rnd := rand.New(rand.NewSource(rndSeed)) // #nosec G404 -- trazas decorativas determinísticas, no es seguridad.
	grid := 24
	cols := width / grid
	rows := height / grid
	var b strings.Builder
	fmt.Fprintf(&b, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" preserveAspectRatio="none">`, width, height)
	b.WriteString(`<rect width="100%" height="100%" fill="#050805"/>`)
	for i := 0; i < 36; i++ {
		x := rnd.Intn(cols) * grid
		y := rnd.Intn(rows) * grid
		d := fmt.Sprintf("M%d %d", x, y)
		for step := 0; step < 2+rnd.Intn(4); step++ {
			if rnd.Intn(2) == 0 {
				x += (rnd.Intn(2)*2 - 1) * grid * (1 + rnd.Intn(3))
			} else {
				y += (rnd.Intn(2)*2 - 1) * grid * (1 + rnd.Intn(3))
			}
			d += fmt.Sprintf(" L%d %d", x, y)
		}
		opacity := 0.1 + rnd.Float64()*0.18
		fmt.Fprintf(&b, `<path d="%s" fill="none" stroke="#00ff41" stroke-opacity="%.2f" stroke-width="1"/>`, d, opacity)
		fmt.Fprintf(&b, `<circle cx="%d" cy="%d" r="2" fill="#00ff41" fill-opacity="%.2f"/>`, x, y, opacity+0.25)
	}
	for i := 0; i < 70; i++ {
		x := rnd.Intn(cols) * grid
		y := rnd.Intn(rows) * grid
		fmt.Fprintf(&b, `<circle cx="%d" cy="%d" r="1.2" fill="#00ff41" fill-opacity="%.2f"/>`, x, y, 0.08+rnd.Float64()*0.22)
	}
	b.WriteString(`</svg>`)
	return []byte(b.String())
}

func findWeasyPrint() (string, error) {
	if path, err := exec.LookPath("weasyprint"); err == nil {
		return path, nil
	}
	if home, err := os.UserHomeDir(); err == nil {
		candidate := filepath.Join(home, ".local", "bin", "weasyprint")
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			return candidate, nil
		}
	}
	return "", errors.New("weasyprint no está instalado: no se puede exportar el certificado a PDF")
}

func formatDate(raw string) string {
	t, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		return raw
	}
	return t.Local().Format("02/01/2006")
}

func outputPath(serial string) (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	dir := home
	if info, err := os.Stat(filepath.Join(home, "Documentos")); err == nil && info.IsDir() {
		dir = filepath.Join(home, "Documentos")
	}
	return filepath.Join(dir, "sigcourse-"+serial+".pdf"), nil
}

// ExportCertificatePDF genera el PDF y devuelve la ruta.
func (s *Service) ExportCertificatePDF(ctx context.Context, serial, apodo string) (string, error) {
	tok, err := s.auth()
	if err != nil {
		return "", err
	}
	q := url.Values{}
	q.Set("select", "serial,hash,issued_at,course:courses(title)")
	q.Set("serial", "eq."+serial)
	q.Set("limit", "1")
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.cfg.SupabaseURL+"/rest/v1/certificates?"+q.Encode(), nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("apikey", s.cfg.AnonKey)
	req.Header.Set("Authorization", "Bearer "+tok)
	resp, err := s.client.Do(req)
	if err != nil {
		return "", err
	}
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	_ = resp.Body.Close()
	if resp.StatusCode >= 400 {
		return "", fmt.Errorf("certificado: %s", extractError(data))
	}
	var rows []CertificateRow
	if err := json.Unmarshal(data, &rows); err != nil {
		return "", err
	}
	if len(rows) == 0 {
		return "", errors.New("certificado no encontrado")
	}
	row := rows[0]

	weasy, err := findWeasyPrint()
	if err != nil {
		return "", err
	}
	out, err := outputPath(row.Serial)
	if err != nil {
		return "", err
	}
	if err := renderPDF(ctx, weasy, row, apodo, out); err != nil {
		return "", err
	}
	return out, nil
}

// qrPNG genera el QR del certificado con módulos verdes sobre fondo negro.
func qrPNG(content string) ([]byte, error) {
	qr, err := qrcode.New(content, qrcode.Medium)
	if err != nil {
		return nil, err
	}
	qr.ForegroundColor = color.RGBA{R: 0, G: 255, B: 65, A: 255}
	qr.BackgroundColor = color.RGBA{R: 5, G: 8, B: 5, A: 255}
	return qr.PNG(256)
}

func renderPDF(ctx context.Context, weasy string, row CertificateRow, apodo, out string) error {
	html, err := renderHTML(templateData{
		Apodo:  strings.TrimSpace(apodo),
		Course: row.Course.Title,
		Serial: row.Serial,
		Hash:   row.Hash,
		Date:   formatDate(row.IssuedAt),
	})
	if err != nil {
		return err
	}
	qrPNGData, err := qrPNG(row.Serial + "|" + row.Hash)
	if err != nil {
		return err
	}
	dir, err := os.MkdirTemp("", "sigcourse-cert-")
	if err != nil {
		return err
	}
	defer func() { _ = os.RemoveAll(dir) }()
	if err := os.WriteFile(filepath.Join(dir, "font.woff"), fontData, 0o600); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, "qr.png"), qrPNGData, 0o600); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, "circuit.svg"), circuitSVG(row.Serial, 1123, 794), 0o600); err != nil {
		return err
	}
	htmlPath := filepath.Join(dir, "cert.html")
	if err := os.WriteFile(htmlPath, html, 0o600); err != nil {
		return err
	}

	cmdCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	// #nosec G204 -- weasy es la ruta resuelta de weasyprint y los argumentos son rutas locales sin shell.
	cmd := exec.CommandContext(cmdCtx, weasy, htmlPath, out)
	cmd.Env = []string{
		"PATH=" + os.Getenv("PATH"),
		"HOME=" + os.Getenv("HOME"),
		"LANG=C.UTF-8",
	}
	if output, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("weasyprint: %v: %s", err, strings.TrimSpace(string(output)))
	}
	return nil
}
