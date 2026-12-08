package community

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func testToken() string {
	payload := base64.RawURLEncoding.EncodeToString([]byte(`{"sub":"u1"}`))
	return "h." + payload + ".s"
}

func newTestService(t *testing.T, handler http.HandlerFunc) *Service {
	t.Helper()
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)
	return NewService(Config{SupabaseURL: srv.URL, AnonKey: "anon"}, testToken)
}

func TestSendReport(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/rest/v1/reports" || r.Method != http.MethodPost {
			t.Errorf("%s %s", r.Method, r.URL.Path)
		}
		var body map[string]string
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("body: %v", err)
		}
		if body["user_id"] != "u1" || body["subject"] != "hola" || body["body"] != "mensaje" {
			t.Errorf("body = %+v", body)
		}
		_, _ = w.Write([]byte(`[{"id":"r1","subject":"hola","body":"mensaje","status":"open","created_at":"2026-12-07T00:00:00Z"}]`))
	})
	rep, err := svc.SendReport(context.Background(), "  hola ", "mensaje")
	if err != nil {
		t.Fatal(err)
	}
	if rep.ID != "r1" || rep.Status != "open" {
		t.Fatalf("rep = %+v", rep)
	}
}

func TestSendReportValidation(t *testing.T) {
	svc := NewService(Config{SupabaseURL: "http://127.0.0.1:1", AnonKey: "a"}, testToken)
	if _, err := svc.SendReport(context.Background(), "x", "y"); err == nil {
		t.Fatal("asunto corto debería fallar")
	}
	if _, err := svc.SendReport(context.Background(), "asunto", strings.Repeat("x", 4001)); err == nil {
		t.Fatal("mensaje largo debería fallar")
	}
}

func TestListMessagesReverses(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if !strings.Contains(q.Get("select"), "author_apodo") {
			t.Errorf("select = %q", q.Get("select"))
		}
		if q.Get("channel_id") != "eq.c1" || q.Get("limit") != "50" {
			t.Errorf("query = %v", q)
		}
		_, _ = w.Write([]byte(`[{"id":"2","body":"b","created_at":"2","author_apodo":"t","author_badge":"admin"},{"id":"1","body":"a","created_at":"1","author_apodo":"t","author_badge":""}]`))
	})
	msgs, err := svc.ListMessages(context.Background(), "c1", 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(msgs) != 2 || msgs[0].ID != "1" || msgs[1].ID != "2" {
		t.Fatalf("msgs = %+v", msgs)
	}
}

func TestSendMessage(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		var body map[string]string
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("body: %v", err)
		}
		if body["user_id"] != "u1" || body["channel_id"] != "c1" || body["body"] != "hola" {
			t.Errorf("body = %+v", body)
		}
		w.WriteHeader(http.StatusCreated)
	})
	if err := svc.SendMessage(context.Background(), "c1", " hola "); err != nil {
		t.Fatal(err)
	}
	if err := svc.SendMessage(context.Background(), "c1", "  "); err == nil {
		t.Fatal("mensaje vacío debería fallar")
	}
}

func TestDeleteMessage(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodDelete || r.URL.Path != "/rest/v1/chat_messages" {
			t.Errorf("%s %s", r.Method, r.URL.Path)
		}
		if r.URL.Query().Get("id") != "eq.m1" {
			t.Errorf("id = %q", r.URL.Query().Get("id"))
		}
		w.WriteHeader(http.StatusNoContent)
	})
	if err := svc.DeleteMessage(context.Background(), "m1"); err != nil {
		t.Fatal(err)
	}
	if err := svc.DeleteMessage(context.Background(), " "); err == nil {
		t.Fatal("id vacío debería fallar")
	}
}

func TestLeaderboard(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/rest/v1/leaderboard" {
			t.Errorf("path = %s", r.URL.Path)
		}
		_, _ = w.Write([]byte(`[{"apodo":"sigkill","completed":12,"lessons":20,"last_activity":"2026-12-07T00:00:00Z"}]`))
	})
	rows, err := svc.Leaderboard(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 1 || rows[0].Apodo != "sigkill" || rows[0].Completed != 12 {
		t.Fatalf("rows = %+v", rows)
	}
}

func TestRequiresSession(t *testing.T) {
	svc := NewService(Config{SupabaseURL: "http://127.0.0.1:1", AnonKey: "a"}, func() string { return "" })
	if _, err := svc.ListChannels(context.Background()); err == nil {
		t.Fatal("esperaba error sin sesión")
	}
}
