// Paquete update: chequeo de versión, descarga verificada y auto-actualización
// del AppImage. La fuente de verdad es el último release publicado en GitHub.
package update

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/sigkill/sigcourse/internal/buildinfo"
)

const defaultAPIURL = "https://api.github.com/repos/SGKILL/SIGCOURSE/releases/latest"

type Asset struct {
	Name string `json:"name"`
	URL  string `json:"url"`
	Size int64  `json:"size"`
}

type Release struct {
	Version   string `json:"version"`
	Notes     string `json:"notes"`
	URL       string `json:"url"`
	AppImage  *Asset `json:"appimage,omitempty"`
	Checksums *Asset `json:"checksums,omitempty"`
}

type ApplyResult struct {
	Version string `json:"version"`
	Restart bool   `json:"restart"`
}

type Service struct {
	client   *http.Client
	apiURL   string
	current  string
	appImage string
}

func NewService() *Service {
	apiURL := strings.TrimSpace(os.Getenv("SIGCOURSE_UPDATE_URL"))
	if apiURL == "" {
		apiURL = defaultAPIURL
	}
	return &Service{
		client:   newHTTPClient(),
		apiURL:   apiURL,
		current:  buildinfo.Version,
		appImage: strings.TrimSpace(os.Getenv("APPIMAGE")),
	}
}

func newHTTPClient() *http.Client {
	return &http.Client{
		Timeout: 30 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if req.URL.Scheme != "https" {
				return errors.New("redirección no https rechazada")
			}
			if len(via) >= 5 {
				return errors.New("demasiadas redirecciones")
			}
			return nil
		},
	}
}

func (s *Service) CurrentVersion() string { return s.current }

// CanSelfUpdate indica si corre como AppImage (único formato reemplazable en caliente).
func (s *Service) CanSelfUpdate() bool { return s.appImage != "" }

type githubRelease struct {
	TagName string  `json:"tag_name"`
	Body    string  `json:"body"`
	HTMLURL string  `json:"html_url"`
	Assets  []Asset `json:"assets"`
}

func normalizeVersion(v string) string {
	v = strings.TrimSpace(v)
	v = strings.TrimPrefix(v, "v")
	return v
}

// compareVersions compara dos versiones semánticas simples. Devuelve <0, 0 o >0.
func compareVersions(a, b string) int {
	pa, prea := splitVersion(a)
	pb, preb := splitVersion(b)
	for i := 0; i < len(pa) || i < len(pb); i++ {
		na, nb := 0, 0
		if i < len(pa) {
			na = pa[i]
		}
		if i < len(pb) {
			nb = pb[i]
		}
		if na != nb {
			if na < nb {
				return -1
			}
			return 1
		}
	}
	switch {
	case prea == preb:
		return 0
	case prea == "":
		return 1
	case preb == "":
		return -1
	case prea < preb:
		return -1
	default:
		return 1
	}
}

func splitVersion(v string) ([]int, string) {
	v = normalizeVersion(v)
	pre := ""
	if i := strings.IndexAny(v, "-+"); i >= 0 {
		pre = v[i+1:]
		v = v[:i]
	}
	var nums []int
	for _, part := range strings.Split(v, ".") {
		n, _ := strconv.Atoi(strings.TrimSpace(part))
		nums = append(nums, n)
	}
	return nums, pre
}

func pickAsset(assets []Asset, suffix string) *Asset {
	for _, a := range assets {
		if strings.HasSuffix(a.Name, suffix) {
			cp := a
			return &cp
		}
	}
	return nil
}

// Check consulta el último release y arma la vista para la UI.
func (s *Service) Check(ctx context.Context) (*Release, error) {
	if err := httpsOnly(s.apiURL); err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, s.apiURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "SIGCOURSE/"+s.current)
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("no se pudo consultar el release: %s", resp.Status)
	}
	var rel githubRelease
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&rel); err != nil {
		return nil, err
	}
	if rel.TagName == "" {
		return nil, errors.New("release sin versión")
	}
	out := &Release{
		Version:   normalizeVersion(rel.TagName),
		Notes:     rel.Body,
		URL:       rel.HTMLURL,
		AppImage:  pickAsset(rel.Assets, ".AppImage"),
		Checksums: pickAsset(rel.Assets, "SHA256SUMS"),
	}
	return out, nil
}

// Available indica si el release remoto es más nuevo que el binario actual.
func (s *Service) Available(rel *Release) bool {
	return rel != nil && compareVersions(rel.Version, s.current) > 0
}

func parseChecksums(data []byte, name string) (string, error) {
	for _, line := range strings.Split(string(data), "\n") {
		fields := strings.Fields(line)
		if len(fields) != 2 {
			continue
		}
		got := strings.TrimPrefix(fields[1], "*")
		if got == name || filepath.Base(got) == name {
			return strings.ToLower(fields[0]), nil
		}
	}
	return "", fmt.Errorf("sin checksum para %s", name)
}

func httpsOnly(raw string) error {
	u, err := url.Parse(raw)
	if err != nil {
		return err
	}
	if u.Scheme != "https" {
		return errors.New("la actualización requiere https")
	}
	return nil
}

func (s *Service) download(ctx context.Context, rawURL, dst string) error {
	if err := httpsOnly(rawURL); err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "SIGCOURSE/"+s.current)
	resp, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("descarga falló: %s", resp.Status)
	}
	f, err := os.OpenFile(dst, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600) // #nosec G304 -- ruta temporal controlada por la app.
	if err != nil {
		return err
	}
	if _, err := io.Copy(f, io.LimitReader(resp.Body, 1<<30)); err != nil {
		_ = f.Close()
		return err
	}
	return f.Close()
}

func readFileLimit(path string, limit int64) ([]byte, error) {
	f, err := os.Open(path) // #nosec G304 -- ruta derivada del AppImage.
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()
	return io.ReadAll(io.LimitReader(f, limit))
}

func fileSHA256(path string) (string, error) {
	f, err := os.Open(path) // #nosec G304 -- ruta temporal controlada por la app.
	if err != nil {
		return "", err
	}
	defer func() { _ = f.Close() }()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// Apply descarga el AppImage nuevo, verifica su SHA-256 y reemplaza el actual.
// El proceso en ejecución sigue usando el inodo viejo hasta reiniciar.
func (s *Service) Apply(ctx context.Context) (*ApplyResult, error) {
	if s.appImage == "" {
		return nil, errors.New("solo el AppImage se puede actualizar desde la app; usa tu gestor de paquetes")
	}
	rel, err := s.Check(ctx)
	if err != nil {
		return nil, err
	}
	if !s.Available(rel) {
		return &ApplyResult{Version: s.current}, nil
	}
	if rel.AppImage == nil || rel.Checksums == nil {
		return nil, errors.New("el release no incluye AppImage o SHA256SUMS")
	}
	dir := filepath.Dir(s.appImage)
	sumPath := filepath.Join(dir, ".sigcourse-SHA256SUMS")
	if err := s.download(ctx, rel.Checksums.URL, sumPath); err != nil {
		return nil, err
	}
	defer func() { _ = os.Remove(sumPath) }()
	sumData, err := readFileLimit(sumPath, 1<<20)
	if err != nil {
		return nil, err
	}
	want, err := parseChecksums(sumData, rel.AppImage.Name)
	if err != nil {
		return nil, err
	}

	tmp, err := os.CreateTemp(dir, ".sigcourse-update-*")
	if err != nil {
		return nil, err
	}
	tmpPath := tmp.Name()
	_ = tmp.Close()
	defer func() { _ = os.Remove(tmpPath) }()
	if err := s.download(ctx, rel.AppImage.URL, tmpPath); err != nil {
		return nil, err
	}
	got, err := fileSHA256(tmpPath)
	if err != nil {
		return nil, err
	}
	if got != want {
		return nil, errors.New("checksum inválido: se descartó la actualización")
	}
	if err := os.Chmod(tmpPath, 0o755); err != nil { // #nosec G302 -- el AppImage debe ser ejecutable.
		return nil, err
	}
	if err := os.Rename(tmpPath, s.appImage); err != nil {
		return nil, err
	}
	return &ApplyResult{Version: rel.Version, Restart: true}, nil
}
