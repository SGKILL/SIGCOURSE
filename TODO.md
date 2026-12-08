# TODO.md — SIGCOURSE

Regla: marcar `[x]` SOLO cuando (a) `make check` pasa completo y (b) se cumple el DoD del ítem/fase. Sin stubs/mocks en rutas de producción.

## F0 — Bootstrap
- [ ] Repo inicializado, estructura base Wails v3 + React TS strict + Tailwind
- [ ] `AGENTS.md`, `PLAN.md`, `TODO.md` creados y actualizados
- [ ] Makefile con `check/build/dev`
- [ ] CI con `make check`
- [ ] DoD: app abre ventana negra con fuente mono; `make check` verde en CI

## F1 — DB + Auth
- [ ] Migraciones SQL completas + RLS + RPCs + tests
- [ ] Login terminal con register/login/TOTP/recover/terms
- [ ] Keyring para refresh tokens locales
- [ ] DoD: dos usuarios de prueba aislados por tests; registro completo con QR ASCII y verify real contra Supabase; login exige TOTP

## F2 — Catálogo + ingest
- [ ] CLI scraper `cmd/ingest` con fixtures y dry-run
  - nota: incluye modo `--fix-lang` para recalcular el idioma de cursos ya cargados.
- [ ] Dashboard leyendo cursos/módulos/lecciones de DB
- [ ] Enrollment
- [ ] DoD: ingest --dry-run sobre fixture produce upserts idempotentes; cliente muestra catálogo real sin tocar elhacker.info

## F3 — Player + proxy
- [x] Proxy HMAC con Range en 127.0.0.1
- [x] Player custom
- [x] progress_events
- [ ] DoD: seek funciona; en DevTools/network del webview NO aparece ninguna URL de elhacker.info (test e2e que lo asserte)
  - nota: seek cubierto por tests Go con origen sin Range; el e2e del webview no es automatizable en este entorno, se sustituye por test de componente (DOM) + tests Go (ver PLAN.md D-011, pendiente de aceptación).

## F4 — UI completa
- [x] ~~Window manager interno~~ → reemplazado por secciones separadas con transición (pedido del usuario, PLAN.md D-012)
- [x] Transiciones (framer-motion) + reduced-motion
- [ ] Todas las vistas (Dashboard, Curso, Lab, Examen, Certificados, Ajustes, Métricas)
  - nota: hechas Dashboard, Curso/player, Catálogo, Mis cursos, Ajustes (con acento y fondo personalizados) y Métricas. Lab/Examen/Certificados se difieren a F6-F8 por decisión del usuario (PLAN.md D-012).
- [ ] DoD: navegación completa sin errores de consola; tests de componentes
  - nota: tests de componente hechos (Workspace, Metrics, CourseDetail, VideoPlayer). Falta la verificación manual de consola en el webview real.

## F5 — SIGTERM
- [x] Widget arrastrable 320x320 + modos idle/tour/chat
  - nota: además redimensionable desde las cuatro esquinas (pedido del usuario).
- [x] Tour con spotlight/blur (tour.json), funciona sin Ollama
  - nota: el blur se reemplazó por dim por rendimiento (pedido del usuario, PLAN.md D-015).
- [x] Chat Ollama streaming
  - nota: incluye respuestas rápidas sin modelo, selector de modelo en Ajustes y reintento ante timeout.
- [ ] DoD: tour completo funciona con Ollama APAGADO; chat con Ollama encendido streamea; widget nunca sale del viewport
  - nota: chat streaming verificado contra el Ollama real (test de integración con tag `integration`, modelo qwen2.5:3b, 14 chunks). Tour sin Ollama y widget dentro del viewport cubiertos por tests de componente; falta la confirmación visual manual.

## F6 — Labs Firejail
- [x] Perfiles Firejail por curso
- [x] PTY↔xterm
- [x] Allowlist + bloqueo + hint SIGTERM
- [x] Evidencia + grade_lab RPC
- [x] DoD: comando fuera de allowlist bloqueado; dentro del sandbox no hay red (test: curl falla); kill-switch limpia procesos (test de integración)
  - nota: los tres puntos están cubiertos por tests Go que corren en `make check` (Firejail instalado). La UI del lab usa xterm.js y el PTY por eventos. La validación intercepta Enter: comandos encadenados, pipes y sustitución se validan por segmento.

## F7 — Exámenes
- [x] Lockdown UI + timer server-side
- [x] submit_exam + heartbeat
- [ ] DoD: manipular reloj local NO extiende el examen (test); respuestas y rúbrica ilegibles desde el cliente (test RLS); doble submit rechazado
  - nota: doble submit verificado end-to-end contra Supabase; el countdown usa `remaining_s`/heartbeat del servidor (el reloj local solo decrece). Falta un test automatizado de RLS y del reloj manipulado.

## F8 — Métricas + T&C + certificados
- [x] Consentimientos + heartbeats + pg_cron
  - nota: toggle en Ajustes, heartbeat cada 60s con actividad y retención de 12 meses por pg_cron. T&C visibles y aceptables desde Ajustes.
- [x] issue_certificate + WeasyPrint negro/verde + QR + registry público
- [x] DoD: revocar consentimiento detiene envíos (test); auto-emitirse certificado sin progreso es rechazado por la RPC (test); PDF generado con estética correcta
  - nota: revocación cubierta por test Go (sin POST tras revocar) + gate server-side; emisión sin progreso rechazada contra Supabase ("progreso insuficiente: 0 de 18"); PDF negro/verde con QR generado y testeado con WeasyPrint.

## F9 — Hardening + release
- [ ] Checklist sección 14 completo
  - nota: CSP estricta del webview, auditoría de RLS y de secretos dentro de `make check`, backoff/rate-limit de auth y subprocesos con entorno mínimo ya cubiertos. Pendiente: keyring de sesión (F1) y la prueba de instalación en VM.
- [x] SBOM, .deb + AppImage
  - nota: `make sbom`; `wails3 task linux:create:deb` (6.2 MB) y `linux:create:appimage` (154 MB) verificados; workflow de release en `.github/workflows/release.yml`.
- [x] README con dependencias y modelo de amenazas, TERMS.md para revisión legal
  - nota: README reescrito; `docs/THREAT_MODEL.md` actualizado; `docs/TERMS.md` v5 listo para la revisión legal externa.
- [ ] DoD: make check + auditorías verdes; instalación limpia probada en Ubuntu/Fedora fresco (VM); grep de secretos en binario = vacío
  - nota: `make check` verde y `make secrets-check` sin referencias a service_role en el binario. La instalación limpia en VM Ubuntu/Fedora no se puede ejecutar en esta máquina (sin VM); queda pendiente.

## Notas de avance (no marcan fase cumplida)
- 2026-12-08: AppImage: se corrigió el cuelgue al iniciar sesión. El paquete traía las librerías de GStreamer sin sus plugins, WebKit no encontraba `appsink`/`appsrc`/`autoaudiosink` y el proceso web se congelaba al inicializar audio. `internal/mediaenv` apunta GStreamer a los plugins del sistema. Verificado en Xvfb: el login llega al catálogo.
- 2026-12-08: auditoría F9 (subagente): pendientes clave = firma de artefactos del actualizador, tests de aislamiento RLS, keyring de sesión, timeout efectivo del sandbox de labs, enumeración por `resolve_apodo` y validación de IDs en filtros PostgREST. Se aplicaron el timeout del lab, la allowlist del `.env` y la validación HTTPS del actualizador.
- 2026-12-07: analítica: `analytics_events` (RLS propia, retención 12 meses con pg_cron), vistas agregadas con k>=20 para `service_role` y CLI interno `cmd/analytics` que exporta CSV/JSON con supresión y rechazo de PII. No cierra F9.
- 2026-12-07: F9 en curso: CSP estricta, auditorías de RLS/secretos en `make check`, backoff de auth, `.deb` + AppImage empaquetados, workflow de release, actualizador in-app (aviso, changelog una vez y reemplazo verificado del AppImage) y README/modelo de amenazas actualizados. Pendiente: firma de artefactos, keyring de sesión (F1), tests de aislamiento RLS y prueba en VM limpia.
- 2026-12-07: F8 completa (consentimiento revocable, heartbeats con pg_cron, T&C en Ajustes). F6 labs con Firejail (PTY/xterm, allowlist, grade_lab por evidencia, kill-switch). F7 exámenes (RPC server-side, lockdown, doble submit verificado) y F8 certificados (RPC 80%, registry público, PDF con QR).
- 2026-12-06: idioma de preferencia en el registro + filtro de ruta; bloqueo de click derecho/atajos de devtools; SIGTERM redimensionable. F5 con modos idle/tour/chat, tour optimizado y chat con Ollama en streaming; F4 con window manager, transiciones y métricas reales; baja/alta de curso en MIS CURSOS (status `dropped`), contraseñas enmascaradas en el scrollback, y F3 (proxy local con caché de video, player y `progress_events`).
- 2026-12-05: login terminal con email real, TOTP obligatorio, autofocus e intereses; ruta de estudio curada (`catalog.Recommend`); `cmd/totp` para pruebas; ingest recursivo en curso sobre 1.087 cursos; widget SIGTERM 320x320 arrastrable.

## Extras de producto (no forman parte de F0-F9)
- [x] Chat por canales (general + categorías) con avatares locales
- [x] Leaderboard
- [x] Reportes de usuarios
- [x] Pagos / contacto (email y wallet de ejemplo)
- [x] Fuentes personalizables (9 fuentes) + sonidos de UI + radio por género opt-in
- [x] Cambio de idioma de la interfaz (es/en) desde el selector de la ruta: shell y dashboard traducidos
- [x] Planes (free/pro/elite/tutoria), suscripciones y sección propia de personalización
- [x] Chat exclusivo PRO (canal con min_plan) y "próximamente" en planes no disponibles
- [x] Términos y condiciones v2 (consentimiento, datos, planes, labs, certificados)
- [x] Bienvenida configurable en el registro (acento + fuente antes de entrar)
- [x] Vista agregada de métricas para reportes (solo agregados, sin PII)
- [x] Menciones @usuario en el chat con sonido y notificación in-app (indica el canal)
- [x] Sección Anuncios (hackathons, eventos, noticias) publicada por el admin
- [x] Roles mod/admin: moderación del chat, borrado de mensajes ajenos y comandos `/help`, `/del`, `/anuncio`
- [x] Nombre neon para PRO y etiqueta pro en acento, fondo y efectos (los temas gratuitos siguen disponibles)
- [x] Más efectos de fondo: scanlines CRT, aurora, circuito y brasas
- [x] Instrucciones de pago PRO: asunto, usuario, captura con referencia e ID de Binance en el correo
- [x] Términos v5 sin la mención a un tercero específico
- [x] Certificados con fondo de circuitos, QR verde sobre negro y títulos de curso normalizados
