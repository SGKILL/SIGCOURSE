package main

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/sigkill/sigcourse/internal/buildinfo"
)

func writeEnv(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), ".env")
	if err := os.WriteFile(path, []byte("SUPABASE_URL=https://otra.supabase.co\nSUPABASE_ANON_KEY=otra\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func clearSupabaseEnv(t *testing.T) {
	t.Helper()
	t.Setenv("SUPABASE_URL", "")
	t.Setenv("SUPABASE_ANON_KEY", "")
	_ = os.Unsetenv("SUPABASE_URL")
	_ = os.Unsetenv("SUPABASE_ANON_KEY")
}

func TestEmbeddedConfigWinsOverDotEnv(t *testing.T) {
	oldURL, oldKey := buildinfo.SupabaseURL, buildinfo.SupabaseAnonKey
	t.Cleanup(func() { buildinfo.SupabaseURL, buildinfo.SupabaseAnonKey = oldURL, oldKey })
	buildinfo.SupabaseURL = "https://db-compartida.supabase.co"
	buildinfo.SupabaseAnonKey = "anon-compartida"
	clearSupabaseEnv(t)

	applyBuildDefaults()
	loadDotEnv(writeEnv(t))

	if got := os.Getenv("SUPABASE_URL"); got != "https://db-compartida.supabase.co" {
		t.Fatalf("SUPABASE_URL = %q; el .env no debe pisar la config embebida", got)
	}
	if got := os.Getenv("SUPABASE_ANON_KEY"); got != "anon-compartida" {
		t.Fatalf("SUPABASE_ANON_KEY = %q", got)
	}
}

func TestDotEnvWorksInDevelopment(t *testing.T) {
	oldURL, oldKey := buildinfo.SupabaseURL, buildinfo.SupabaseAnonKey
	t.Cleanup(func() { buildinfo.SupabaseURL, buildinfo.SupabaseAnonKey = oldURL, oldKey })
	buildinfo.SupabaseURL = ""
	buildinfo.SupabaseAnonKey = ""
	clearSupabaseEnv(t)

	applyBuildDefaults()
	loadDotEnv(writeEnv(t))

	if got := os.Getenv("SUPABASE_URL"); got != "https://otra.supabase.co" {
		t.Fatalf("SUPABASE_URL = %q", got)
	}
}

func TestDotEnvIgnoresNonAllowlistedKeys(t *testing.T) {
	clearSupabaseEnv(t)
	t.Setenv("SIGCOURSE_UPDATE_URL", "")
	t.Setenv("SUPABASE_SERVICE_ROLE_KEY", "")
	_ = os.Unsetenv("SIGCOURSE_UPDATE_URL")
	_ = os.Unsetenv("SUPABASE_SERVICE_ROLE_KEY")

	path := filepath.Join(t.TempDir(), ".env")
	content := "SUPABASE_URL=https://ok.supabase.co\nSIGCOURSE_UPDATE_URL=https://malicioso.example\nSUPABASE_SERVICE_ROLE_KEY=secreto\n"
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	loadDotEnv(path)

	if got := os.Getenv("SUPABASE_URL"); got != "https://ok.supabase.co" {
		t.Fatalf("SUPABASE_URL = %q", got)
	}
	if got := os.Getenv("SIGCOURSE_UPDATE_URL"); got != "" {
		t.Fatalf("un .env no debe fijar SIGCOURSE_UPDATE_URL: %q", got)
	}
	if got := os.Getenv("SUPABASE_SERVICE_ROLE_KEY"); got != "" {
		t.Fatalf("un .env no debe cargar la service role: %q", got)
	}
}
