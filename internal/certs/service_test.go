package certs

import (
	"bytes"
	"context"
	"encoding/json"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func newTestService(t *testing.T, handler http.HandlerFunc) *Service {
	t.Helper()
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)
	return NewService(Config{SupabaseURL: srv.URL, AnonKey: "anon"}, func() string { return "token" })
}

func TestIssueCertificate(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/rest/v1/rpc/issue_certificate" {
			t.Errorf("path = %s", r.URL.Path)
		}
		var body map[string]string
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("body: %v", err)
		}
		if body["p_course_id"] != "c1" {
			t.Errorf("p_course_id = %q", body["p_course_id"])
		}
		_, _ = w.Write([]byte(`{"serial":"SIG-ABC","hash":"deadbeef","course_title":"Curso","apodo":"tester","issued_at":"2026-12-06T15:00:00Z","already":false}`))
	})
	cert, err := svc.IssueCertificate(context.Background(), "c1")
	if err != nil {
		t.Fatal(err)
	}
	if cert.Serial != "SIG-ABC" || cert.CourseTitle != "Curso" || cert.Already {
		t.Fatalf("cert = %+v", cert)
	}
}

func TestIssueCertificateError(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"code":"P0001","message":"progreso insuficiente: 3 de 338 lecciones (mínimo 80%)"}`))
	})
	_, err := svc.IssueCertificate(context.Background(), "c1")
	if err == nil || !strings.Contains(err.Error(), "progreso insuficiente") {
		t.Fatalf("err = %v", err)
	}
}

func TestListCertificates(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/rest/v1/certificates" {
			t.Errorf("path = %s", r.URL.Path)
		}
		_, _ = w.Write([]byte(`[{"serial":"SIG-ABC","hash":"deadbeef","issued_at":"2026-12-06T15:00:00Z","course":{"title":"Curso"}}]`))
	})
	rows, err := svc.ListCertificates(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 1 || rows[0].Course.Title != "Curso" {
		t.Fatalf("rows = %+v", rows)
	}
}

func TestRenderHTMLEscaped(t *testing.T) {
	html, err := renderHTML(templateData{
		Apodo:  "tester",
		Course: `<script>alert(1)</script>`,
		Serial: "SIG-ABC",
		Hash:   "deadbeef",
		Date:   "06/12/2026",
	})
	if err != nil {
		t.Fatal(err)
	}
	out := string(html)
	if strings.Contains(out, "<script>alert(1)</script>") {
		t.Fatal("el título no se escapó")
	}
	for _, want := range []string{"&lt;script&gt;", "SIG-ABC", "deadbeef", "font.woff", "qr.png", "circuit.svg", "06/12/2026"} {
		if !strings.Contains(out, want) {
			t.Errorf("falta %q", want)
		}
	}
}

func TestFormatDate(t *testing.T) {
	if got := formatDate("2026-12-06T15:00:00+00:00"); got != "06/12/2026" {
		t.Errorf("formatDate = %q", got)
	}
	if got := formatDate("raro"); got != "raro" {
		t.Errorf("formatDate = %q", got)
	}
}

func TestRenderPDF(t *testing.T) {
	weasy, err := findWeasyPrint()
	if err != nil {
		t.Skip("weasyprint no está instalado")
	}
	out := filepath.Join(t.TempDir(), "cert.pdf")
	row := CertificateRow{
		Serial:   "SIG-TEST",
		Hash:     strings.Repeat("a", 64),
		IssuedAt: "2026-12-06T15:00:00+00:00",
		Course:   CourseRef{Title: "Curso de prueba"},
	}
	if err := renderPDF(context.Background(), weasy, row, "tester", out); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(out) // #nosec G304 -- ruta del PDF generado en t.TempDir() durante el test.
	if err != nil {
		t.Fatal(err)
	}
	if len(data) < 1000 || !strings.HasPrefix(string(data), "%PDF") {
		t.Fatalf("PDF inválido: %d bytes", len(data))
	}
}

func TestCircuitSVG(t *testing.T) {
	a := circuitSVG("SIG-ABC", 1123, 794)
	b := circuitSVG("SIG-ABC", 1123, 794)
	c := circuitSVG("SIG-XYZ", 1123, 794)
	if !bytes.Equal(a, b) {
		t.Fatal("el mismo serial debe dar el mismo fondo")
	}
	if bytes.Equal(a, c) {
		t.Fatal("seriales distintos deberían dar trazas distintas")
	}
	if !bytes.HasPrefix(a, []byte("<svg")) || !bytes.HasSuffix(a, []byte("</svg>")) {
		t.Fatalf("svg inválido: %q", a[:min(40, len(a))])
	}
}

func TestQRPNGColors(t *testing.T) {
	data, err := qrPNG("SIG-ABC|deadbeef")
	if err != nil {
		t.Fatal(err)
	}
	img, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	bounds := img.Bounds()
	r, g, b, a := img.At(bounds.Min.X, bounds.Min.Y).RGBA()
	if r>>8 != 5 || g>>8 != 8 || b>>8 != 5 || a>>8 != 255 {
		t.Fatalf("fondo = %d %d %d %d", r>>8, g>>8, b>>8, a>>8)
	}
	green := 0
	for y := bounds.Min.Y; y < bounds.Max.Y; y++ {
		for x := bounds.Min.X; x < bounds.Max.X; x++ {
			pr, pg, pb, _ := img.At(x, y).RGBA()
			if pr>>8 == 0 && pg>>8 == 255 && pb>>8 == 65 {
				green++
			}
		}
	}
	if green == 0 {
		t.Fatal("el QR no tiene módulos verdes")
	}
}
