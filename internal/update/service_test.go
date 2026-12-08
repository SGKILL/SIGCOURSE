package update

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestCompareVersions(t *testing.T) {
	cases := []struct {
		a, b string
		want int
	}{
		{"0.1.0", "0.1.0", 0},
		{"v0.2.0", "0.1.9", 1},
		{"0.1.0", "0.2.0", -1},
		{"1.0", "1.0.0", 0},
		{"1.0.0", "1.0.0-dev", 1},
		{"1.0.0-dev", "1.0.0", -1},
	}
	for _, c := range cases {
		got := compareVersions(c.a, c.b)
		if (got < 0) != (c.want < 0) || (got > 0) != (c.want > 0) {
			t.Fatalf("compare(%q,%q) = %d, quiero %d", c.a, c.b, got, c.want)
		}
	}
}

func newTLSServer(t *testing.T, h http.Handler) *httptest.Server {
	t.Helper()
	srv := httptest.NewTLSServer(h)
	t.Cleanup(srv.Close)
	return srv
}

func TestCheckAndApply(t *testing.T) {
	dir := t.TempDir()
	appImage := filepath.Join(dir, "sigcourse.AppImage")
	if err := os.WriteFile(appImage, []byte("viejo"), 0o755); err != nil { // #nosec G306 -- AppImage de prueba ejecutable.
		t.Fatal(err)
	}
	newBinary := []byte("binario-nuevo")
	sum := sha256.Sum256(newBinary)
	checksums := fmt.Sprintf("%s  SIGCOURSE-9.9.9-x86_64.AppImage\n", hex.EncodeToString(sum[:]))

	var srv *httptest.Server
	srv = newTLSServer(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/release":
			_ = json.NewEncoder(w).Encode(githubRelease{
				TagName: "v9.9.9",
				Body:    "novedades",
				HTMLURL: "https://github.com/SGKILL/SIGCOURSE/releases/tag/v9.9.9",
				Assets: []Asset{
					{Name: "SIGCOURSE-9.9.9-x86_64.AppImage", URL: srv.URL + "/appimage"},
					{Name: "SHA256SUMS", URL: srv.URL + "/sums"},
				},
			})
		case "/appimage":
			_, _ = w.Write(newBinary)
		case "/sums":
			_, _ = w.Write([]byte(checksums))
		default:
			http.NotFound(w, r)
		}
	}))

	svc := &Service{
		client:   srv.Client(),
		apiURL:   srv.URL + "/release",
		current:  "0.1.0",
		appImage: appImage,
	}
	rel, err := svc.Check(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if rel.Version != "9.9.9" || rel.AppImage == nil || rel.Checksums == nil {
		t.Fatalf("release inesperado: %+v", rel)
	}
	if !svc.Available(rel) {
		t.Fatal("9.9.9 debería estar disponible")
	}
	res, err := svc.Apply(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if res.Version != "9.9.9" || !res.Restart {
		t.Fatalf("resultado inesperado: %+v", res)
	}
	got, err := os.ReadFile(appImage) // #nosec G304 -- ruta temporal de prueba.
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(newBinary) {
		t.Fatalf("contenido = %q", got)
	}
	if info, err := os.Stat(appImage); err != nil || info.Mode().Perm() != 0o755 {
		t.Fatalf("permisos = %v, err = %v", info.Mode().Perm(), err)
	}
}

func TestApplyRejectsBadChecksum(t *testing.T) {
	dir := t.TempDir()
	appImage := filepath.Join(dir, "sigcourse.AppImage")
	if err := os.WriteFile(appImage, []byte("original"), 0o755); err != nil { // #nosec G306 -- AppImage de prueba ejecutable.
		t.Fatal(err)
	}
	var srv *httptest.Server
	srv = newTLSServer(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/release":
			_ = json.NewEncoder(w).Encode(githubRelease{
				TagName: "v9.9.9",
				Assets: []Asset{
					{Name: "SIGCOURSE-9.9.9-x86_64.AppImage", URL: srv.URL + "/appimage"},
					{Name: "SHA256SUMS", URL: srv.URL + "/sums"},
				},
			})
		case "/appimage":
			_, _ = w.Write([]byte("malicioso"))
		case "/sums":
			_, _ = w.Write([]byte("0000000000000000000000000000000000000000000000000000000000000000  SIGCOURSE-9.9.9-x86_64.AppImage\n"))
		default:
			http.NotFound(w, r)
		}
	}))
	svc := &Service{client: srv.Client(), apiURL: srv.URL + "/release", current: "0.1.0", appImage: appImage}
	if _, err := svc.Apply(context.Background()); err == nil {
		t.Fatal("quiero error por checksum inválido")
	}
	got, err := os.ReadFile(appImage) // #nosec G304 -- ruta temporal de prueba.
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "original" {
		t.Fatalf("el AppImage original cambió: %q", got)
	}
}

func TestApplyWithoutAppImage(t *testing.T) {
	svc := &Service{current: "0.1.0"}
	if _, err := svc.Apply(context.Background()); err == nil {
		t.Fatal("sin AppImage debe fallar")
	}
}

func TestHTTPSOnly(t *testing.T) {
	if err := httpsOnly("http://example.com/x"); err == nil {
		t.Fatal("http debe rechazarse")
	}
	if err := httpsOnly("https://example.com/x"); err != nil {
		t.Fatal(err)
	}
}

func TestCheckRejectsNonHTTPS(t *testing.T) {
	svc := &Service{client: &http.Client{}, apiURL: "http://example.com/latest.json", current: "0.1.0"}
	if _, err := svc.Check(context.Background()); err == nil {
		t.Fatal("quiero error con API http")
	}
}

func TestParseChecksumsBinaryPrefix(t *testing.T) {
	data := []byte("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  *SIGCOURSE.AppImage\n")
	got, err := parseChecksums(data, "SIGCOURSE.AppImage")
	if err != nil {
		t.Fatal(err)
	}
	if got != "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" {
		t.Fatalf("checksum = %q", got)
	}
}
