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

func TestMyRole(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/rest/v1/rpc/my_role" || r.Method != http.MethodPost {
			t.Errorf("%s %s", r.Method, r.URL.Path)
		}
		_, _ = w.Write([]byte(`"mod"`))
	})
	role, err := svc.MyRole(context.Background())
	if err != nil || role != "mod" {
		t.Fatalf("role = %q, err = %v", role, err)
	}
}

func TestListAndMarkMentions(t *testing.T) {
	calls := 0
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		calls++
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		switch r.URL.Path {
		case "/rest/v1/rpc/list_my_mentions":
			if body["p_limit"] != float64(10) {
				t.Errorf("p_limit = %v", body["p_limit"])
			}
			_, _ = w.Write([]byte(`[{"id":"n1","message_id":"m1","channel_id":"c1","channel_slug":"general","channel_name":"general","author_apodo":"sigkill","body":"hola @stravva","created_at":"2026-12-08T00:00:00Z","read_at":""}]`))
		case "/rest/v1/rpc/mark_mentions_read":
			ids, _ := body["p_ids"].([]any)
			if len(ids) != 1 || ids[0] != "n1" {
				t.Errorf("p_ids = %v", body["p_ids"])
			}
			_, _ = w.Write([]byte(`1`))
		default:
			t.Errorf("path = %s", r.URL.Path)
		}
	})
	list, err := svc.ListMentions(context.Background(), 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 1 || list[0].ChannelSlug != "general" || list[0].AuthorApodo != "sigkill" {
		t.Fatalf("list = %+v", list)
	}
	n, err := svc.MarkMentionsRead(context.Background(), []string{"n1"})
	if err != nil || n != 1 {
		t.Fatalf("n = %d, err = %v", n, err)
	}
	if n, err := svc.MarkMentionsRead(context.Background(), nil); err != nil || n != 0 {
		t.Fatalf("sin ids: n = %d, err = %v", n, err)
	}
	if calls != 2 {
		t.Fatalf("calls = %d", calls)
	}
}

func TestAnnouncements(t *testing.T) {
	calls := 0
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		calls++
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/rest/v1/announcements":
			_, _ = w.Write([]byte(`[{"id":"a1","title":"Hackathon","body":"abierto","kind":"hackathon","url":"","author_apodo":"sigkill","created_at":"2026-12-08T00:00:00Z"}]`))
		case r.Method == http.MethodPost && r.URL.Path == "/rest/v1/announcements":
			var body map[string]string
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body["title"] != "Hackathon" || body["kind"] != "hackathon" {
				t.Errorf("body = %+v", body)
			}
			_, _ = w.Write([]byte(`[{"id":"a1","title":"Hackathon","body":"abierto","kind":"hackathon","url":"","author_apodo":"sigkill","created_at":"2026-12-08T00:00:00Z"}]`))
		case r.Method == http.MethodDelete && r.URL.Path == "/rest/v1/announcements":
			if r.URL.Query().Get("id") != "eq.a1" {
				t.Errorf("id = %q", r.URL.Query().Get("id"))
			}
			w.WriteHeader(http.StatusNoContent)
		default:
			t.Errorf("%s %s", r.Method, r.URL.Path)
		}
	})
	list, err := svc.ListAnnouncements(context.Background())
	if err != nil || len(list) != 1 || list[0].Kind != "hackathon" {
		t.Fatalf("list = %+v, err = %v", list, err)
	}
	a, err := svc.CreateAnnouncement(context.Background(), " Hackathon ", "abierto", "Hackathon", "")
	if err != nil || a.ID != "a1" {
		t.Fatalf("a = %+v, err = %v", a, err)
	}
	if _, err := svc.CreateAnnouncement(context.Background(), "x", "y", "hackathon", ""); err == nil {
		t.Fatal("título corto debería fallar")
	}
	if _, err := svc.CreateAnnouncement(context.Background(), "Hackathon", "abierto", "otro", ""); err == nil {
		t.Fatal("tipo inválido debería fallar")
	}
	if _, err := svc.CreateAnnouncement(context.Background(), "Hackathon", "abierto", "evento", "ftp://x"); err == nil {
		t.Fatal("enlace inválido debería fallar")
	}
	if err := svc.DeleteAnnouncement(context.Background(), "a1"); err != nil {
		t.Fatal(err)
	}
	if err := svc.DeleteAnnouncement(context.Background(), " "); err == nil {
		t.Fatal("id vacío debería fallar")
	}
	if calls != 3 {
		t.Fatalf("calls = %d", calls)
	}
}
