// Paquete player: servicio expuesto al frontend para reproducir lecciones a
// través del proxy local y registrar el progreso.
package player

import (
	"context"
	"errors"

	"github.com/sigkill/sigcourse/internal/catalog"
	"github.com/sigkill/sigcourse/internal/proxy"
)

type Service struct {
	proxy   *proxy.Proxy
	catalog *catalog.Service
}

func NewService(p *proxy.Proxy, c *catalog.Service) *Service {
	return &Service{proxy: p, catalog: c}
}

// StreamURL devuelve la URL local firmada del video de una lección.
func (s *Service) StreamURL(lessonID string) (string, error) {
	if s.proxy == nil {
		return "", errors.New("proxy no iniciado")
	}
	if err := s.proxy.Prepare(context.Background(), lessonID); err != nil {
		return "", errors.New("no hay video disponible para esta lección")
	}
	return s.proxy.URL(lessonID)
}

// StreamStatus devuelve el avance de la descarga local del video.
func (s *Service) StreamStatus(lessonID string) proxy.Status {
	if s.proxy == nil {
		return proxy.Status{Error: "proxy no iniciado"}
	}
	return s.proxy.Status(lessonID)
}

// RecordProgress guarda un evento de avance del player.
func (s *Service) RecordProgress(ctx context.Context, courseID, lessonID, kind string, positionS, durationS int) error {
	return s.catalog.RecordProgress(ctx, courseID, lessonID, kind, positionS, durationS)
}

// ListProgress devuelve los eventos de progreso de un curso.
func (s *Service) ListProgress(ctx context.Context, courseID string) ([]catalog.Progress, error) {
	return s.catalog.ListProgress(ctx, courseID)
}
