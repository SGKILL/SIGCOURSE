package metrics

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"runtime"
	"strings"
	"sync"
	"testing"

	"github.com/sigkill/sigcourse/internal/buildinfo"
)

func testToken() string {
	payload := base64.RawURLEncoding.EncodeToString([]byte(`{"sub":"u1"}`))
	return "h." + payload + ".s"
}

type fakeDB struct {
	mu        sync.Mutex
	granted   bool
	heartbeat int
	events    []map[string]any
	consents  []map[string]any
}

func newFakeService(t *testing.T) (*Service, *fakeDB) {
	t.Helper()
	db := &fakeDB{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		db.mu.Lock()
		defer db.mu.Unlock()
		switch {
		case r.URL.Path == "/rest/v1/consents" && r.Method == http.MethodGet:
			_, _ = w.Write([]byte(`[{"granted":` + map[bool]string{true: "true", false: "false"}[db.granted] + `}]`))
		case r.URL.Path == "/rest/v1/consents" && r.Method == http.MethodPost:
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			db.consents = append(db.consents, body)
			db.granted, _ = body["granted"].(bool)
			w.WriteHeader(http.StatusCreated)
		case r.URL.Path == "/rest/v1/session_heartbeats":
			db.heartbeat++
			w.WriteHeader(http.StatusCreated)
		case r.URL.Path == "/rest/v1/analytics_events":
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			db.events = append(db.events, body)
			w.WriteHeader(http.StatusCreated)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return NewService(Config{SupabaseURL: srv.URL, AnonKey: "anon"}, testToken), db
}

func TestHeartbeatNeedsConsent(t *testing.T) {
	svc, db := newFakeService(t)
	if err := svc.Heartbeat(context.Background()); err != nil {
		t.Fatal(err)
	}
	if db.heartbeat != 0 {
		t.Fatalf("heartbeats = %d, quiero 0 sin consentimiento", db.heartbeat)
	}
}

func TestHeartbeatSendsWithConsent(t *testing.T) {
	svc, db := newFakeService(t)
	db.granted = true
	if err := svc.Heartbeat(context.Background()); err != nil {
		t.Fatal(err)
	}
	if db.heartbeat != 1 {
		t.Fatalf("heartbeats = %d, quiero 1", db.heartbeat)
	}
}

func TestRevokeStopsSending(t *testing.T) {
	svc, db := newFakeService(t)
	db.granted = true
	if err := svc.Heartbeat(context.Background()); err != nil {
		t.Fatal(err)
	}
	if err := svc.SetConsent(context.Background(), ConsentAnalytics, false); err != nil {
		t.Fatal(err)
	}
	if err := svc.Heartbeat(context.Background()); err != nil {
		t.Fatal(err)
	}
	if db.heartbeat != 1 {
		t.Fatalf("heartbeats = %d, quiero 1 (revocado no envía)", db.heartbeat)
	}
	if len(db.consents) != 1 || db.consents[0]["granted"] != false {
		t.Fatalf("consents = %+v", db.consents)
	}
}

func TestEventGated(t *testing.T) {
	svc, db := newFakeService(t)
	if err := svc.Event(context.Background(), "course_open", "c1", ""); err != nil {
		t.Fatal(err)
	}
	if len(db.events) != 0 {
		t.Fatal("no debería enviar sin consentimiento")
	}
	db.granted = true
	if err := svc.Event(context.Background(), "course_open", "c1", ""); err != nil {
		t.Fatal(err)
	}
	if len(db.events) != 1 || db.events[0]["course_id"] != "c1" || db.events[0]["kind"] != "course_open" {
		t.Fatalf("events = %+v", db.events)
	}
	if db.events[0]["os"] != runtime.GOOS || db.events[0]["arch"] != runtime.GOARCH {
		t.Fatalf("evento sin os/arch: %+v", db.events[0])
	}
	if db.events[0]["app_version"] != buildinfo.Version {
		t.Fatalf("app_version = %v, quiero %q", db.events[0]["app_version"], buildinfo.Version)
	}
	if err := svc.Event(context.Background(), "rm_rf", "c1", ""); err == nil {
		t.Fatal("evento desconocido debería fallar")
	}
}

func TestConsentKindValidated(t *testing.T) {
	svc, _ := newFakeService(t)
	if _, err := svc.GetConsent(context.Background(), "marketing"); err == nil {
		t.Fatal("kind inválido debería fallar")
	}
	if err := svc.SetConsent(context.Background(), "marketing", true); err == nil {
		t.Fatal("kind inválido debería fallar")
	}
}

func TestRequiresSession(t *testing.T) {
	svc := NewService(Config{SupabaseURL: "http://127.0.0.1:1", AnonKey: "anon"}, func() string { return "" })
	if err := svc.Heartbeat(context.Background()); err == nil || !strings.Contains(err.Error(), "sesión") {
		t.Fatalf("err = %v", err)
	}
}
