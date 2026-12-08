package auth

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestSanitizeInterests(t *testing.T) {
	got := sanitizeInterests([]string{" Red Team ", "red team", "", "Web Security", "  ", "Cloud"})
	want := []string{"Red Team", "Web Security", "Cloud"}
	if len(got) != len(want) {
		t.Fatalf("got %v want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("got %v want %v", got, want)
		}
	}
}

func TestSanitizeInterestsCaps(t *testing.T) {
	in := make([]string, 20)
	for i := range in {
		in[i] = string(rune('a'+i)) + "x"
	}
	if got := sanitizeInterests(in); len(got) != 8 {
		t.Fatalf("len = %d, quiero 8", len(got))
	}
}

func TestSanitizeInterestsDropsLong(t *testing.T) {
	long := make([]byte, 61)
	for i := range long {
		long[i] = 'a'
	}
	if got := sanitizeInterests([]string{string(long)}); len(got) != 0 {
		t.Fatalf("got %v, quiero vacío", got)
	}
}

func TestNormalizeLang(t *testing.T) {
	cases := map[string]string{
		"es": "ES", "ES": "ES", "español": "ES", "spanish": "ES",
		"en": "EN", "English": "EN", "ingles": "EN",
		"": "", "fr": "",
	}
	for in, want := range cases {
		if got := normalizeLang(in); got != want {
			t.Errorf("normalizeLang(%q) = %q, quiero %q", in, got, want)
		}
	}
}

func TestDoJSONRetries429(t *testing.T) {
	attempts := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		attempts++
		if attempts < 3 {
			w.Header().Set("Retry-After", "0")
			w.WriteHeader(http.StatusTooManyRequests)
			_, _ = w.Write([]byte(`{"message":"rate limited"}`))
			return
		}
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer srv.Close()

	svc := NewService(Config{SupabaseURL: srv.URL, AnonKey: "anon"})
	svc.sleep = func(context.Context, time.Duration) error { return nil }
	var out struct {
		OK bool `json:"ok"`
	}
	if err := svc.doJSON(context.Background(), http.MethodGet, "/x", "", nil, &out); err != nil {
		t.Fatal(err)
	}
	if attempts != 3 || !out.OK {
		t.Fatalf("attempts = %d, ok = %v", attempts, out.OK)
	}
}

func TestDoJSONRetryGivesUp(t *testing.T) {
	attempts := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		attempts++
		w.Header().Set("Retry-After", "0")
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`{"message":"saturado"}`))
	}))
	defer srv.Close()

	svc := NewService(Config{SupabaseURL: srv.URL, AnonKey: "anon"})
	svc.sleep = func(context.Context, time.Duration) error { return nil }
	if err := svc.doJSON(context.Background(), http.MethodGet, "/x", "", nil, nil); err == nil {
		t.Fatal("quiero error tras agotar los intentos")
	}
	if attempts != 3 {
		t.Fatalf("attempts = %d, quiero 3", attempts)
	}
}

func TestRetryDelay(t *testing.T) {
	if got := retryDelay("2", 1); got != 2*time.Second {
		t.Fatalf("Retry-After = %v", got)
	}
	if got := retryDelay("", 1); got != 500*time.Millisecond {
		t.Fatalf("primer backoff = %v", got)
	}
	if got := retryDelay("", 9); got != 8*time.Second {
		t.Fatalf("backoff sin tope = %v", got)
	}
	if got := retryDelay("999", 1); got != 30*time.Second {
		t.Fatalf("Retry-After sin tope = %v", got)
	}
}

func TestResendConfirmation(t *testing.T) {
	var gotPath, gotEmail, gotType string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		var body map[string]string
		_ = json.NewDecoder(r.Body).Decode(&body)
		gotEmail, gotType = body["email"], body["type"]
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	svc := NewService(Config{SupabaseURL: srv.URL, AnonKey: "anon"})
	svc.client = srv.Client()
	svc.sleep = func(context.Context, time.Duration) error { return nil }
	if err := svc.ResendConfirmation(context.Background(), " Arcadyan@AtomicMail.io "); err != nil {
		t.Fatal(err)
	}
	if gotPath != "/auth/v1/resend" || gotEmail != "arcadyan@atomicmail.io" || gotType != "signup" {
		t.Fatalf("path=%q email=%q type=%q", gotPath, gotEmail, gotType)
	}
	if err := svc.ResendConfirmation(context.Background(), "no-es-email"); err == nil {
		t.Fatal("email inválido debe fallar")
	}
}

func TestLoginEmail(t *testing.T) {
	if got, ok := loginEmail("  User@Example.COM "); !ok || got != "user@example.com" {
		t.Fatalf("loginEmail = %q, %v", got, ok)
	}
	if _, ok := loginEmail("stravva"); ok {
		t.Fatal("un apodo no es email")
	}
}

func TestEnsureProfileFromSession(t *testing.T) {
	for _, exists := range []bool{false, true} {
		t.Run(fmt.Sprintf("existe=%v", exists), func(t *testing.T) {
			created := false
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/rest/v1/profiles" {
					t.Errorf("ruta inesperada: %s", r.URL.Path)
					w.WriteHeader(http.StatusNotFound)
					return
				}
				if r.Method == http.MethodGet {
					if exists {
						_, _ = w.Write([]byte(`[{"id":"u1"}]`))
					} else {
						_, _ = w.Write([]byte(`[]`))
					}
					return
				}
				if r.Method == http.MethodPost {
					created = true
					w.WriteHeader(http.StatusNoContent)
					return
				}
				t.Errorf("método inesperado: %s", r.Method)
			}))
			defer srv.Close()

			svc := NewService(Config{SupabaseURL: srv.URL, AnonKey: "anon"})
			svc.client = srv.Client()
			svc.setSession(&Session{
				AccessToken: "token",
				User: User{
					ID:    "u1",
					Email: "stravva@example.com",
					UserMetadata: UserMetadata{
						Apodo: "stravva", Nombre: "Luciano", Apellido: "Stravva", Pais: "IT",
					},
				},
			})
			if err := svc.ensureProfileFromSession(context.Background()); err != nil {
				t.Fatal(err)
			}
			if created == exists {
				t.Fatalf("created = %v con exists = %v", created, exists)
			}
		})
	}
}
