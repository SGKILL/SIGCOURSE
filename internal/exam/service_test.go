package exam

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

func TestStartExam(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/rest/v1/rpc/start_exam" {
			t.Errorf("path = %s", r.URL.Path)
		}
		var body map[string]string
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("body: %v", err)
		}
		if body["p_exam_id"] != "e1" {
			t.Errorf("p_exam_id = %q", body["p_exam_id"])
		}
		_, _ = w.Write([]byte(`{"attempt_id":"a1","title":"Examen","ends_at":"2026-12-06T20:00:00Z","remaining_s":1800,"questions":[{"id":"q1","prompt":"2+2","options":["3","4"]}]}`))
	})
	att, err := svc.StartExam(context.Background(), "e1")
	if err != nil {
		t.Fatal(err)
	}
	if att.AttemptID != "a1" || att.RemainingS != 1800 || len(att.Questions) != 1 || att.Questions[0].Options[1] != "4" {
		t.Fatalf("attempt = %+v", att)
	}
}

func TestSubmitExam(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Attempt string         `json:"p_attempt_id"`
			Answers map[string]int `json:"p_answers"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("body: %v", err)
		}
		if body.Attempt != "a1" || body.Answers["q1"] != 1 {
			t.Errorf("body = %+v", body)
		}
		_, _ = w.Write([]byte(`{"score":100,"passed":true,"pass_score":70}`))
	})
	res, err := svc.SubmitExam(context.Background(), "a1", map[string]int{"q1": 1})
	if err != nil {
		t.Fatal(err)
	}
	if res.Score != 100 || !res.Passed {
		t.Fatalf("result = %+v", res)
	}
}

func TestRPCSurfacesServerError(t *testing.T) {
	svc := newTestService(t, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"code":"P0001","message":"este examen ya fue enviado"}`))
	})
	_, err := svc.SubmitExam(context.Background(), "a1", nil)
	if err == nil || !strings.Contains(err.Error(), "ya fue enviado") {
		t.Fatalf("err = %v", err)
	}
}

func TestRequiresSession(t *testing.T) {
	svc := NewService(Config{SupabaseURL: "http://127.0.0.1:1", AnonKey: "anon"}, func() string { return "" })
	if _, err := svc.StartExam(context.Background(), "e1"); err == nil {
		t.Fatal("esperaba error sin sesión")
	}
	if _, err := svc.StartExam(context.Background(), ""); err == nil {
		t.Fatal("esperaba error sin examen")
	}
}
