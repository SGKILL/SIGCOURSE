package plans

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func newTestService(t *testing.T, handler http.HandlerFunc) *Service {
	t.Helper()
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)
	return NewService(Config{SupabaseURL: srv.URL, AnonKey: "anon"}, func() string { return "token" })
}

func TestListPlans(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/rest/v1/plans" {
			t.Errorf("path = %s", r.URL.Path)
		}
		_, _ = w.Write([]byte(`[{"slug":"free","name":"gratis","price_cents":0,"currency":"USD","features":["catalogo"],"highlight":false,"position":0},{"slug":"pro","name":"pro","price_cents":900,"currency":"USD","features":["fuentes"],"highlight":true,"position":1}]`))
	})
	list, err := svc.ListPlans(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 2 || list[1].Slug != "pro" || list[1].PriceCents != 900 || len(list[1].Features) != 1 {
		t.Fatalf("list = %+v", list)
	}
}

func TestMyPlan(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/rest/v1/rpc/my_plan" {
			t.Errorf("path = %s", r.URL.Path)
		}
		_, _ = w.Write([]byte(`{"slug":"pro","name":"pro","status":"active","price_cents":900,"features":["fuentes"],"expires_at":null}`))
	})
	plan, err := svc.MyPlan(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if plan.Slug != "pro" || plan.Status != "active" || plan.ExpiresAt != "" {
		t.Fatalf("plan = %+v", plan)
	}
}

func TestMySubscriptions(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/rest/v1/subscriptions" {
			t.Errorf("path = %s", r.URL.Path)
		}
		_, _ = w.Write([]byte(`[{"plan_slug":"pro","status":"pending","requested_at":"2026-12-07T00:00:00Z","expires_at":null,"plan":{"name":"pro"}}]`))
	})
	subs, err := svc.MySubscriptions(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(subs) != 1 || subs[0].PlanSlug != "pro" || subs[0].Plan.Name != "pro" {
		t.Fatalf("subs = %+v", subs)
	}
}

func TestRequestPlan(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/rest/v1/rpc/request_plan" {
			t.Errorf("path = %s", r.URL.Path)
		}
		var body map[string]string
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("body: %v", err)
		}
		if body["p_slug"] != "pro" {
			t.Errorf("p_slug = %q", body["p_slug"])
		}
		_, _ = w.Write([]byte(`{"slug":"pro","status":"pending"}`))
	})
	if err := svc.RequestPlan(context.Background(), " pro "); err != nil {
		t.Fatal(err)
	}
	if err := svc.RequestPlan(context.Background(), ""); err == nil {
		t.Fatal("slug vacío debería fallar")
	}
}

func TestRequestPlanError(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"code":"P0001","message":"ya tienes ese plan activo"}`))
	})
	err := svc.RequestPlan(context.Background(), "pro")
	if err == nil || !strings.Contains(err.Error(), "ya tienes") {
		t.Fatalf("err = %v", err)
	}
}

func TestRequiresSession(t *testing.T) {
	svc := NewService(Config{SupabaseURL: "http://127.0.0.1:1", AnonKey: "anon"}, func() string { return "" })
	if _, err := svc.MyPlan(context.Background()); err == nil {
		t.Fatal("esperaba error sin sesión")
	}
}

func TestNameEffect(t *testing.T) {
	calls := 0
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		calls++
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		switch r.URL.Path {
		case "/rest/v1/rpc/my_name_effect":
			_, _ = w.Write([]byte(`"neon"`))
		case "/rest/v1/rpc/set_name_effect":
			if body["p_effect"] != "neon" {
				t.Errorf("p_effect = %v", body["p_effect"])
			}
			_, _ = w.Write([]byte(`{"name_effect":"neon"}`))
		case "/rest/v1/rpc/my_name_glow":
			_, _ = w.Write([]byte(`3`))
		case "/rest/v1/rpc/set_name_glow":
			if body["p_glow"] != float64(2) {
				t.Errorf("p_glow = %v", body["p_glow"])
			}
			_, _ = w.Write([]byte(`{"name_glow":2}`))
		default:
			t.Errorf("path = %s", r.URL.Path)
		}
	})
	effect, err := svc.MyNameEffect(context.Background())
	if err != nil || effect != "neon" {
		t.Fatalf("effect = %q, err = %v", effect, err)
	}
	if err := svc.SetNameEffect(context.Background(), " NEON "); err != nil {
		t.Fatal(err)
	}
	if err := svc.SetNameEffect(context.Background(), "glitch"); err == nil {
		t.Fatal("efecto inválido debería fallar")
	}
	glow, err := svc.MyNameGlow(context.Background())
	if err != nil || glow != 3 {
		t.Fatalf("glow = %d, err = %v", glow, err)
	}
	if err := svc.SetNameGlow(context.Background(), 2); err != nil {
		t.Fatal(err)
	}
	if err := svc.SetNameGlow(context.Background(), 9); err == nil {
		t.Fatal("intensidad inválida debería fallar")
	}
	if calls != 4 {
		t.Fatalf("calls = %d", calls)
	}
}
