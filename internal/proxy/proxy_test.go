package proxy

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func testData() []byte {
	return bytes.Repeat([]byte("abcdefghij"), 100) // 1000 bytes
}

func startProxy(t *testing.T, resolver Resolver) *Proxy {
	t.Helper()
	p, err := New(resolver)
	if err != nil {
		t.Fatal(err)
	}
	if err := p.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = p.Close() })
	return p
}

func get(t *testing.T, url string, rangeHeader string) *http.Response {
	t.Helper()
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	if rangeHeader != "" {
		req.Header.Set("Range", rangeHeader)
	}
	resp, err := http.DefaultClient.Do(req) // #nosec G107 -- URL local del proxy de prueba
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = resp.Body.Close() })
	return resp
}

func TestProxyForwardsRange(t *testing.T) {
	data := testData()
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeContent(w, r, "video.mp4", time.Unix(0, 0), bytes.NewReader(data))
	}))
	defer origin.Close()

	p := startProxy(t, func(context.Context, string) (string, error) { return origin.URL + "/video.mp4", nil })
	u, err := p.URL("74cfed0e-8dd5-4aea-a95f-ba0c709fe4ab")
	if err != nil {
		t.Fatal(err)
	}
	resp := get(t, u, "bytes=10-19")
	if resp.StatusCode != http.StatusPartialContent {
		t.Fatalf("status = %d, quiero 206", resp.StatusCode)
	}
	body, _ := io.ReadAll(resp.Body)
	if string(body) != string(data[10:20]) {
		t.Fatalf("body = %q, quiero %q", body, data[10:20])
	}
	if got := resp.Header.Get("Content-Range"); got != "bytes 10-19/1000" {
		t.Fatalf("Content-Range = %q", got)
	}
	if got := resp.Header.Get("Accept-Ranges"); got != "bytes" {
		t.Fatalf("Accept-Ranges = %q", got)
	}
	if got := resp.Header.Get("Content-Type"); !strings.HasPrefix(got, "video/mp4") {
		t.Fatalf("Content-Type = %q", got)
	}
}

func TestProxyFullGet(t *testing.T) {
	data := testData()
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeContent(w, r, "video.mp4", time.Unix(0, 0), bytes.NewReader(data))
	}))
	defer origin.Close()

	p := startProxy(t, func(context.Context, string) (string, error) { return origin.URL, nil })
	u, _ := p.URL("lesson")
	resp := get(t, u, "")
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK || !bytes.Equal(body, data) {
		t.Fatalf("status=%d len=%d", resp.StatusCode, len(body))
	}
}

func TestProxyHead(t *testing.T) {
	data := testData()
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeContent(w, r, "video.mp4", time.Unix(0, 0), bytes.NewReader(data))
	}))
	defer origin.Close()

	p := startProxy(t, func(context.Context, string) (string, error) { return origin.URL, nil })
	u, _ := p.URL("lesson")
	resp, err := http.Head(u) // #nosec G107 -- URL local del proxy de prueba
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d", resp.StatusCode)
	}
	if resp.ContentLength != int64(len(data)) {
		t.Fatalf("Content-Length = %d", resp.ContentLength)
	}
}

func TestProxyRejectsBadToken(t *testing.T) {
	p := startProxy(t, func(context.Context, string) (string, error) {
		t.Fatal("no debería resolver")
		return "", nil
	})
	u, _ := p.URL("lesson")
	resp := get(t, strings.Replace(u, "?t=", "?t=malo", 1), "")
	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("status = %d, quiero 403", resp.StatusCode)
	}
}

func TestProxyResolverError(t *testing.T) {
	p := startProxy(t, func(context.Context, string) (string, error) {
		return "", errors.New("sin inscripción")
	})
	u, _ := p.URL("lesson")
	resp := get(t, u, "")
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("status = %d, quiero 404", resp.StatusCode)
	}
}

func TestProxyNeverLeaksOriginURL(t *testing.T) {
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeContent(w, r, "video.mp4", time.Unix(0, 0), bytes.NewReader(testData()))
	}))
	defer origin.Close()

	p := startProxy(t, func(context.Context, string) (string, error) { return origin.URL + "/secreto/video.mp4", nil })
	u, _ := p.URL("lesson")
	resp := get(t, u, "bytes=0-9")
	for name, values := range resp.Header {
		for _, v := range values {
			if strings.Contains(v, origin.URL) || strings.Contains(v, "secreto") {
				t.Fatalf("header %s filtra el origen: %q", name, v)
			}
		}
	}
}

func TestProxyCachesSource(t *testing.T) {
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeContent(w, r, "video.mp4", time.Unix(0, 0), bytes.NewReader(testData()))
	}))
	defer origin.Close()
	calls := 0
	p := startProxy(t, func(context.Context, string) (string, error) {
		calls++
		return origin.URL, nil
	})
	if err := p.Prepare(context.Background(), "lesson"); err != nil {
		t.Fatal(err)
	}
	u, _ := p.URL("lesson")
	resp := get(t, u, "bytes=0-9")
	_, _ = io.ReadAll(resp.Body)
	if calls != 1 {
		t.Fatalf("resolver llamado %d veces, quiero 1", calls)
	}
}

func TestProxySeekWhenOriginIgnoresRange(t *testing.T) {
	data := testData()
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// como elhacker.info: ignora Range y manda todo
		w.Header().Set("Content-Type", "video/mp4")
		w.Header().Set("Content-Length", strconv.Itoa(len(data)))
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(data)
	}))
	defer origin.Close()

	p := startProxy(t, func(context.Context, string) (string, error) { return origin.URL, nil })
	u, _ := p.URL("lesson")

	resp := get(t, u, "bytes=500-599")
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusPartialContent || !bytes.Equal(body, data[500:600]) {
		t.Fatalf("status=%d len=%d", resp.StatusCode, len(body))
	}
	if got := resp.Header.Get("Content-Range"); got != "bytes 500-599/1000" {
		t.Fatalf("Content-Range = %q", got)
	}

	resp2 := get(t, u, "bytes=900-999")
	body2, _ := io.ReadAll(resp2.Body)
	if !bytes.Equal(body2, data[900:1000]) {
		t.Fatalf("segundo rango incorrecto: %d bytes", len(body2))
	}
}

func TestProxyRangeNotSatisfiable(t *testing.T) {
	data := testData()
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.ServeContent(w, r, "video.mp4", time.Unix(0, 0), bytes.NewReader(data))
	}))
	defer origin.Close()

	p := startProxy(t, func(context.Context, string) (string, error) { return origin.URL, nil })
	u, _ := p.URL("lesson")
	resp := get(t, u, "bytes=5000-6000")
	if resp.StatusCode != http.StatusRequestedRangeNotSatisfiable {
		t.Fatalf("status = %d, quiero 416", resp.StatusCode)
	}
}

func TestParseRange(t *testing.T) {
	cases := []struct {
		in         string
		total      int64
		start, end int64
		ok         bool
	}{
		{"bytes=0-99", 1000, 0, 99, true},
		{"bytes=500-", 1000, 500, 999, true},
		{"bytes=-100", 1000, 900, 999, true},
		{"bytes=900-2000", 1000, 900, 999, true},
		{"bytes=1000-", 1000, 0, 0, false},
		{"bytes=0-1,2-3", 1000, 0, 0, false},
		{"items=0-1", 1000, 0, 0, false},
	}
	for _, c := range cases {
		start, end, ok := parseRange(c.in, c.total)
		if ok != c.ok || (ok && (start != c.start || end != c.end)) {
			t.Errorf("parseRange(%q) = %d,%d,%v; quiero %d,%d,%v", c.in, start, end, ok, c.start, c.end, c.ok)
		}
	}
}

func TestURLBeforeStart(t *testing.T) {
	p, err := New(func(context.Context, string) (string, error) { return "", nil })
	if err != nil {
		t.Fatal(err)
	}
	if _, err := p.URL("lesson"); err == nil {
		t.Fatal("esperaba error sin Start")
	}
}
