# SIGCOURSE

Aplicación de escritorio Linux (Wails v3 + Go + React/TS) para aprender ciberseguridad con catálogo remoto en Supabase, proxy local de video, labs aislados con Firejail, exámenes, certificados y SIGTERM (asistente local).

> Estado: fases F0-F8 implementadas; F9 (endurecimiento y release) en curso. El detalle vive en `TODO.md` y las decisiones de arquitectura en `PLAN.md`.

## Requisitos

### Ejecutar la app
- Linux con GTK3 y WebKit2GTK 4.1 (la pila que enlaza el binario por defecto de Wails v3; también existe soporte GTK4 con `-tags gtk4`).
- GStreamer (`gst-plugins-base`, `gst-plugins-good`, `gst-libav`) para reproducir video y audio.
- `firejail` para labs y exámenes (si falta, esas funciones quedan deshabilitadas con un mensaje claro).
- `python3` + `weasyprint` para exportar certificados en PDF (opcional).

La app se distribuye como `.deb` o `.AppImage` en la sección de releases.

### Compilar
- Go (la versión que exige Wails v3; ver `go.mod`).
- Node.js + npm.
- Wails v3 CLI (`wails3`).
- Headers de desarrollo de GTK3 y WebKit2GTK 4.1.
- `make`.

## Desarrollo

```bash
make deps-frontend
make dev
```

## Verificación

La puerta única de calidad es:

```bash
make check
```

Incluye `gofmt`, `go vet`, `staticcheck`, `golangci-lint`, `tsc --noEmit`, ESLint, `go test -race`, Vitest, `govulncheck`, `npm audit`, la auditoría de RLS de las migraciones y la de secretos del repositorio.

## Empaquetado

```bash
make sbom                                  # dist/sbom.json
wails3 task linux:create:deb               # bin/sigcourse.deb
wails3 task linux:create:appimage          # bin/sigcourse-x86_64.AppImage
```

La versión sale de `VERSION`. El workflow `.github/workflows/release.yml` compila ambos artefactos al publicar un tag `v*` y los sube a GitHub Releases junto con `SHA256SUMS` y el SBOM.

## Seguridad

- El cliente usa solo la llave `anon` de Supabase y el JWT del usuario.
- RLS está activa en todas las tablas; las tablas sin políticas son de acceso exclusivo del backend (ver `scripts/check_rls.py`).
- El webview no carga código remoto: CSP estricta, sin CDNs y sin `eval`.
- El proxy de video escucha en `127.0.0.1`, firma cada lección con HMAC y nunca expone la URL de origen a la interfaz.
- Labs y exámenes se ejecutan en Firejail con perfiles y allowlist.
- Los datos de uso son opcionales (consentimiento revocable en Ajustes), agregados y sin PII.

El modelo de amenazas y los riesgos aceptados están en `docs/THREAT_MODEL.md`. Los términos de uso están en `docs/TERMS.md`.

## Estructura

- `main.go` / `internal/` — backend Go (Wails).
- `frontend/` — interfaz React + TS + Tailwind.
- `cmd/ingest/` — ingesta interna del catálogo.
- `supabase/migrations/` — SQL versionado.
- `docs/` — términos, modelo de amenazas y permisos de contenido.

## Licencia

Pendiente de revisión legal. El código es propiedad de SIGKILL; el contenido de terceros se usa con permiso documentado en `docs/`.
