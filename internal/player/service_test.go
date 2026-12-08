package player

import (
	"context"
	"strings"
	"testing"

	"github.com/sigkill/sigcourse/internal/proxy"
)

func TestStreamURLIsLocal(t *testing.T) {
	p, err := proxy.New(func(context.Context, string) (string, error) {
		return "https://origen.example/video.mp4", nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := p.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = p.Close() }()

	svc := NewService(p, nil)
	u, err := svc.StreamURL("74cfed0e-8dd5-4aea-a95f-ba0c709fe4ab")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(u, "http://127.0.0.1:") {
		t.Fatalf("URL no local: %q", u)
	}
	if strings.Contains(u, "origen.example") {
		t.Fatalf("la URL filtra el origen: %q", u)
	}
}

func TestStreamURLWithoutProxy(t *testing.T) {
	if _, err := NewService(nil, nil).StreamURL("lesson"); err == nil {
		t.Fatal("esperaba error sin proxy")
	}
}

func TestStreamURLBadLesson(t *testing.T) {
	p, err := proxy.New(func(context.Context, string) (string, error) {
		return "", context.Canceled
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := p.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = p.Close() }()

	if _, err := NewService(p, nil).StreamURL("lesson"); err == nil {
		t.Fatal("esperaba error si la fuente no está disponible")
	}
}
