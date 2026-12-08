package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func fixedNow() time.Time {
	return time.Date(2026, 12, 17, 12, 0, 0, 0, time.UTC)
}

func TestConfigFromEnv(t *testing.T) {
	env := map[string]string{}
	getenv := func(k string) string { return env[k] }

	if _, err := configFromEnv(getenv); err == nil || !strings.Contains(err.Error(), "SUPABASE_URL") {
		t.Fatalf("sin URL err = %v", err)
	}
	env["SUPABASE_URL"] = "http://localhost:54321/"
	if _, err := configFromEnv(getenv); err == nil || !strings.Contains(err.Error(), "SERVICE_ROLE") {
		t.Fatalf("sin key err = %v", err)
	}
	env["SUPABASE_SERVICE_ROLE_KEY"] = "srk"
	cfg, err := configFromEnv(getenv)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.supabaseURL != "http://localhost:54321" {
		t.Fatalf("url = %q", cfg.supabaseURL)
	}
	if cfg.serviceRoleKey != "srk" {
		t.Fatalf("key = %q", cfg.serviceRoleKey)
	}
}

func TestParseViews(t *testing.T) {
	views, err := parseViews("analytics_daily, analytics_plan,analytics_daily")
	if err != nil {
		t.Fatal(err)
	}
	if len(views) != 2 || views[0] != "analytics_daily" || views[1] != "analytics_plan" {
		t.Fatalf("views = %v", views)
	}
	if _, err := parseViews("analytics_daily,pg_catalog"); err == nil {
		t.Fatal("vista desconocida debería fallar")
	}
	if _, err := parseViews(" , "); err == nil {
		t.Fatal("lista vacía debería fallar")
	}
}

func TestMinUsersFloor(t *testing.T) {
	env := map[string]string{"SUPABASE_URL": "http://x", "SUPABASE_SERVICE_ROLE_KEY": "k"}
	err := run([]string{"-min-users", "5"}, func(k string) string { return env[k] }, http.DefaultClient, fixedNow)
	if err == nil || !strings.Contains(err.Error(), "min-users") {
		t.Fatalf("err = %v", err)
	}
}

func TestExportOnlyRequestedViews(t *testing.T) {
	var mu sync.Mutex
	var paths []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		paths = append(paths, r.URL.Path)
		mu.Unlock()
		if r.Header.Get("apikey") != "srk" || r.Header.Get("Authorization") != "Bearer srk" {
			http.Error(w, `{"message":"sin auth"}`, http.StatusUnauthorized)
			return
		}
		switch r.URL.Path {
		case "/rest/v1/analytics_daily":
			_, _ = w.Write([]byte(`[{"day":"2026-12-01","usuarios_activos":20,"certificados":10}]`))
		case "/rest/v1/analytics_plan":
			_, _ = w.Write([]byte(`[{"plan_slug":"pro","status":"active","usuarios":30}]`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	out := t.TempDir()
	err := run(
		[]string{"-out", out, "-views", "analytics_daily,analytics_plan"},
		func(k string) string {
			return map[string]string{"SUPABASE_URL": srv.URL, "SUPABASE_SERVICE_ROLE_KEY": "srk"}[k]
		},
		srv.Client(),
		fixedNow,
	)
	if err != nil {
		t.Fatal(err)
	}

	mu.Lock()
	gotPaths := append([]string(nil), paths...)
	mu.Unlock()
	want := []string{"/rest/v1/analytics_daily", "/rest/v1/analytics_plan"}
	if len(gotPaths) != len(want) || gotPaths[0] != want[0] || gotPaths[1] != want[1] {
		t.Fatalf("paths = %v, quiero %v", gotPaths, want)
	}

	for _, name := range []string{"analytics_daily.csv", "analytics_daily.json", "analytics_plan.csv", "analytics_plan.json", "summary.json"} {
		if _, err := os.Stat(filepath.Join(out, name)); err != nil {
			t.Fatalf("falta %s: %v", name, err)
		}
	}

	var sum summary
	data, err := os.ReadFile(filepath.Join(out, "summary.json")) // #nosec G304 -- ruta temporal del test.
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, &sum); err != nil {
		t.Fatal(err)
	}
	if sum.MinUsers != 20 || sum.Rows["analytics_daily"] != 1 || sum.Rows["analytics_plan"] != 1 {
		t.Fatalf("summary = %+v", sum)
	}
	if sum.GeneratedAt != "2026-12-17T12:00:00Z" {
		t.Fatalf("generado_en = %q", sum.GeneratedAt)
	}

	csvData, err := os.ReadFile(filepath.Join(out, "analytics_daily.csv")) // #nosec G304 -- ruta temporal del test.
	if err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSpace(string(csvData)), "\n")
	if len(lines) != 2 {
		t.Fatalf("csv = %q", csvData)
	}
	// Encabezados ordenados alfabéticamente y deterministas.
	if lines[0] != "certificados,day,usuarios_activos" {
		t.Fatalf("encabezado = %q", lines[0])
	}
}

func TestSuppressionByK(t *testing.T) {
	rows := []map[string]any{
		{"usuarios": json.Number("19"), "kind": "course_open"},
		{"usuarios": json.Number("20"), "kind": "course_open"},
		{"kind": "sin-campo"},
		{"usuarios": json.Number("35"), "kind": "lesson_complete"},
	}
	got, err := sanitizeRows("analytics_feature", rows, 20)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 {
		t.Fatalf("filas = %d, quiero 2: %+v", len(got), got)
	}
	if got[0]["usuarios"] != json.Number("20") || got[1]["usuarios"] != json.Number("35") {
		t.Fatalf("filas = %+v", got)
	}

	daily, err := sanitizeRows("analytics_daily", []map[string]any{
		{"usuarios_activos": json.Number("19")},
		{"usuarios_activos": json.Number("20")},
	}, 20)
	if err != nil {
		t.Fatal(err)
	}
	if len(daily) != 1 || daily[0]["usuarios_activos"] != json.Number("20") {
		t.Fatalf("daily = %+v", daily)
	}
}

func TestRejectsForbiddenKeys(t *testing.T) {
	for _, key := range []string{"user_id", "email", "apodo", "nombre", "apellido", "ip", "EMAIL"} {
		_, err := sanitizeRows("analytics_plan", []map[string]any{{"usuarios": 20, key: "valor"}}, 20)
		if err == nil || !strings.Contains(err.Error(), "prohibida") {
			t.Fatalf("clave %q: err = %v", key, err)
		}
	}
}

func TestFetchErrorStatus(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusForbidden)
		_, _ = w.Write([]byte(`{"message":"permission denied"}`))
	}))
	defer srv.Close()

	cfg := config{supabaseURL: srv.URL, serviceRoleKey: "srk"}
	_, err := fetchView(context.Background(), srv.Client(), cfg, "analytics_daily")
	if err == nil || !strings.Contains(err.Error(), "permission denied") {
		t.Fatalf("err = %v", err)
	}
	if strings.Contains(err.Error(), "srk") {
		t.Fatalf("el error no debe exponer la key: %v", err)
	}
}

func TestCSVDeterministicAcrossRows(t *testing.T) {
	rows := []map[string]any{
		{"b": 2, "a": 1},
		{"c": 3, "a": 4},
	}
	keys := columnKeys(rows)
	if strings.Join(keys, ",") != "a,b,c" {
		t.Fatalf("keys = %v", keys)
	}
}
