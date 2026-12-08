# PROYECTO: SIGCOURSE — Especificación maestra para OpenCode

## 0. ROL Y REGLAS DEL AGENTE (OBLIGATORIAS — anti-vibecode)
Actúas como ingeniero senior, no como generador de código. Reglas no negociables:
- ANTES de escribir código de producto: crea `AGENTS.md` (estas reglas), `PLAN.md`
  (arquitectura + decisiones ADR-lite) y `TODO.md` (fases de la sección 15 copiadas
  como checkboxes). No avances sin esos 3 archivos.
- Trabaja POR FASES (sección 15). Un ítem de TODO.md se marca [x] SOLO cuando:
  (a) `make check` pasa completo, y (b) se cumple su Definition of Done.
- PROHIBIDO: stubs, `TODO()` vacíos, mocks en rutas de producción, datos falsos
  "temporales", `any` en TypeScript, inventar librerías o endpoints. Si no estás
  seguro de que una API existe, verifícala en la documentación antes de usarla.
- Cada módulo Go y cada hook/componente crítico lleva tests. Sin tests = fase incompleta.
- Commits pequeños por fase, formato Conventional Commits (`feat:`, `fix:`, `test:`...).
- Si esta especificación se contradice o es ambigua: PREGUNTA, no improvises.
  Registra la decisión en PLAN.md.
- Nada de secretos en el repo. `.env.example` con placeholders; `.env` en .gitignore.
- No marques nada como "listo" sin haber ejecutado los comandos de verificación.

## 1. VISIÓN
SIGCOURSE es una app de escritorio Linux-only del equipo SIGKILL para aprender
ciberseguridad con cursos cuyo contenido proviene de elhacker.info (scraping CON
permiso; no existe API oficial). Estética de terminal sci-fi/hacker. Todo el estado
vive en Supabase (auth, catálogo, progreso, métricas, certificados). No hay servidor
web propio: la app es un binario local que habla con Supabase y con un proxy HTTP
embebido en 127.0.0.1 que oculta las URLs de origen de los videos. Labs y exámenes
corren aislados con Firejail. Un asistente llamado SIGTERM (Ollama local) guía al
usuario con un tutorial interactivo.

FUERA DE ALCANCE del MVP: pagos, Windows/macOS, móvil, multi-tenant, venta de datos.

## 2. STACK CERRADO (no sustituir sin justificar en PLAN.md)
- Shell de escritorio: Wails v3 (estable) — backend Go + webview.
- Backend local: Go >= 1.23. Todo I/O con context.Context y timeouts.
- Frontend: React 18 + TypeScript (strict: true) + Vite + TailwindCSS.
- Terminal UI: @xterm/xterm + addon-fit. Estado: zustand. Validación: zod.
- Animaciones: framer-motion. Fuentes LOCALES empaquetadas (jamás CDN):
  JetBrains Mono (principal) y Fira Code (fallback).
- DB/Auth: Supabase (Postgres + GoTrue + RLS). Cliente Go vía REST
  (GoTrue/PostgREST) o supabase-community/supabase-go. SOLO anon key en el cliente.
- IA: Ollama HTTP en localhost:11434, modelo por defecto qwen2.5:7b-instruct,
  configurable en ajustes. Streaming de tokens.
- Sandbox: Firejail (dependencia dura del sistema para labs/exámenes).
- PDF: WeasyPrint invoked como subprocess controlado (python3 + weasyprint del sistema).
- Scraping: goquery + net/http con rate limiting, en un CLI SEPARADO `cmd/ingest`.
- PTY para labs: creack/pty. Secretos locales: zalando/go-keyring (Secret Service).
- Distro objetivo: .deb y AppImage. Dependencias documentadas en README:
  firejail (obligatoria), python3-weasyprint (certificados), ollama (opcional).

## 3. ARQUITECTURA
```
SIGCOURSE (binario Wails, un proceso)
├── Go core
│   ├── internal/auth      → GoTrue: register/login/TOTP/recovery
│   ├── internal/catalog   → lee cursos/módulos/lecciones de Supabase
│   ├── internal/proxy     → HTTP 127.0.0.1:puerto-aleatorio, streams de video
│   ├── internal/lab       → PTY + Firejail + evidencia + grading vía RPC
│   ├── internal/exam      → temporizador server-authoritative + lockdown UI
│   ├── internal/assistant → cliente Ollama + motor de tour
│   ├── internal/certs     → HTML→WeasyPrint→PDF + emisión vía RPC
│   ├── internal/metrics   → heartbeats y eventos (con consentimiento)
│   ├── internal/terms     → versiones y aceptación de T&C
│   └── internal/secutil   → HMAC, redacción de logs, keyring
├── Webview (React) ←bindings tipados Wails→ Go core
cmd/ingest (CLI del equipo SIGKILL, NO se distribuye a usuarios)
└── scraper → upsert catálogo en Supabase (usa service_role SOLO aquí, en el
    equipo mantenedor, vía variable de entorno; JAMÁS en el binario cliente)
```
Reglas de frontera:
- El webview NUNCA ve: URLs de origen de video, tokens de servicio, secretos TOTP,
  rúbricas de examen. Todo eso queda en Go core o en Postgres.
- RLS es la frontera real de seguridad. El binario cliente solo usa anon key + JWT
  del usuario. Asume que el binario será ingeniería-inversa: nada sensible dentro.
- Refresh tokens locales van al keyring del OS, nunca a disco en claro.

## 4. BASE DE DATOS (migraciones SQL versionadas en /supabase/migrations)
Tablas (todas con id uuid default gen_random_uuid(), timestamps):
- profiles: id (=auth.users.id), nombre, apellido, pais char(2) ISO-3166,
  apodo citext UNIQUE, email, created_at.
- terms_versions: version int, body_md, published_at.
- terms_acceptances: user_id, version_id, accepted_at, app_version.
- consents: user_id, key text (p.ej. 'analytics'), granted bool, updated_at.
- courses: slug unique, title, category, difficulty, lang, description, updated_at.
- modules: course_id, idx, title.
- lessons: module_id, idx, title, kind enum('video','lab','exam'), duration_s.
- lesson_sources: lesson_id, origin_url, headers jsonb. SIN policy de SELECT para
  clientes. Solo accesible vía RPC get_lesson_source.
- enrollments: user_id, course_id, started_at, status.
- progress_events: user_id, lesson_id, kind, position_s, created_at.
- session_heartbeats: user_id, session_id, active bool, app_version, ts.
- lab_attempts: user_id, lesson_id, evidence jsonb, score, passed, duration_s.
- exams: lesson_id, duration_s, rubric jsonb (PRIVADA, sin policy cliente).
- exam_attempts: user_id, exam_id, started_at default now(),
  ends_at GENERATED (started_at + duration), submitted_at, score, integrity_flags.
- certificates: user_id, course_id, kind='participacion', serial unique,
  payload_hash sha256, issued_at. INSERT solo vía RPC issue_certificate.
- Vista pública certificate_registry (SELECT para rol anon): serial, apodo,
  course_title, issued_at, hash corto. SIN nombre real, apellido ni email.

RLS obligatoria en TODAS las tablas. Matriz:
- profiles/enrollments/progress/heartbeats/attempts/consents/terms_acceptances:
  SELECT/INSERT/UPDATE solo own (auth.uid() = user_id). DELETE prohibido a clientes.
- courses/modules/lessons: SELECT para authenticated. Escritura: nadie (solo ingest).
- lesson_sources/exams.rubric: NADIE por cliente.
- certificates: SELECT own + vista pública; INSERT solo por RPC.

RPCs security definer (con tests pgTAP o tests SQL con dos usuarios):
- get_lesson_source(p_lesson_id): exige enrollment activo + JWT aal2; devuelve
  origin_url. Usada solo por Go core; prohibido loguearla.
- submit_exam(p_attempt_id, p_answers jsonb): evalúa contra rubric DENTRO de
  Postgres; rechaza si now() > ends_at + 10s de gracia; guarda score; una sola
  submission por attempt.
- grade_lab(p_attempt_id, p_evidence jsonb): evalúa evidencia contra criterios
  definidos en DB, no en el cliente.
- issue_certificate(p_course_id): verifica >= 80% de lecciones completadas
  (umbral por curso), calcula hash canónico y serial, inserta. Idempotente.
- resolve_apodo(p_apodo): devuelve email para login por apodo. Rate-limited.
Tests RLS obligatorios: usuario A jamás lee/escribe filas de usuario B; anon jamás
lee tablas privadas; cliente jamás lee rubric ni lesson_sources directamente.

## 5. AUTH POR TERMINAL + TOTP (usar Supabase Auth nativo, PROHIBIDO cripto propia)
Pantalla de login: fondo negro #050805, marco verde #00ff41 estilo terminal CRT,
xterm.js embebido. Comandos: help, register, login, recover, terms, clear, exit.
Prompt: `sigcourse@sigkill:~$ `. Autocompletado con TAB. Historial con flechas.

Flujo `register` (wizard paso a paso, cada paso validado con zod antes de seguir):
1. nombre → 2. apellido → 3. país (lista ISO-3166 navegable, se guarda char(2))
→ 4. apodo (chequeo de unicidad vía RPC, sanitizado [a-z0-9_-]{3,20})
→ 5. email (explicar en pantalla: "necesario para recuperar tu cuenta si pierdes
   tu TOTP") → 6. password (input oculto, fuerza mínima zxcvbn >= 3)
→ 7. `terms`: muestra T&C scrollables con versión; requiere escribir `accept`
   (se registra en terms_acceptances) → 8. enrolamiento TOTP de Supabase MFA:
   mostrar QR como bloques ASCII en la terminal + secreto en texto para guardarlo
→ 9. verificar código de 6 dígitos (challenge+verify) para activar el factor
→ 10. éxito: mensaje de bienvenida y login automático con sesión aal2.

Flujo `login`: apodo → resolve_apodo → password (oculto) → challenge TOTP →
código 6 dígitos → sesión aal2. Backoff exponencial ante fallos (3 intentos →
espera creciente). Mensajes de error que NO revelen si el apodo existe.
`recover`: flujo de recuperación por email de Supabase; al volver con sesión aal1
solo se permite re-enrolar TOTP, nada más.
Gestión sensible (cambio de password, unenroll de factor, borrar cuenta) exige
re-verificación TOTP fresca (aal2). Sesión persistida en keyring; expiración y
refresh transparentes. Al arrancar con sesión válida: skip a dashboard.

## 6. UI/UX — TERMINAL SCI-FI (design system, no improvisar)
Tokens: bg #050805, panel #0a120a, primary #00ff41, dim #1f7a33, texto #c8ffc8,
ámbar #ffb000 (warnings), rojo #ff3131 (errores). Glow sutil (text-shadow 0 0 6px)
solo en acentos. Scanlines/CRT: overlay CSS opcional, toggle en ajustes, OFF por
defecto si prefers-reduced-motion. Todo monoespaciado. Bordes 1px verde, esquinas
rectas (radius 0-2px). Cursores parpadeantes en elementos activos.
Window manager interno: las vistas son "ventanas de terminal" con barra de título
(`┌─[ CURSO: nmap-basico ]─┐`), arrastrables dentro del workspace, z-index gestionado,
foco visible. Transiciones con framer-motion: apertura scale 0.96→1 + fade 180ms,
cierre inverso, contenido aparece con efecto typing rápido (<=300ms total).
Respeta prefers-reduced-motion (transiciones instantáneas). SIN sonidos por defecto.
Vistas: Dashboard (rutas de aprendizaje como árbol ASCII), Curso (player de video +
índice de lecciones + progreso), Lab (xterm.js split), Examen (fullscreen bloqueado),
Certificados (galería + export), Ajustes (modelo Ollama, consentimientos, CRT toggle),
Métricas propias (país, tiempo, cursos — solo los del usuario).
Player: HTML5 video apuntando SOLO a http://127.0.0.1:{puerto}/stream/{lesson_id}
con token de sesión. Controles custom con la estética. Seeking vía Range requests.

## 7. CATÁLOGO + SCRAPER (cmd/ingest — herramienta del equipo, no del usuario)
- CLI Go: `sigcourse-ingest --course-url ... --dry-run`. Selectores CSS en un archivo
  de configuración versionado (selectors.yaml), nunca hardcodeados en la lógica.
- Rate limit: máx 1 request / 2s, concurrencia 1, retries con backoff + jitter,
  User-Agent identificable "SIGCOURSE-ingest/1.0 (+contacto)". Respetar robots.txt.
- Idempotente: upsert por slug/índice; si el HTML cambió y el parseo falla →
  error ruidoso + no escribir datos parciales. Modo --dry-run imprime el diff.
- Tests con fixtures HTML guardados en testdata/ (parseo offline, sin red en CI).
- Los clientes NUNCA scrapean: leen catálogo de Supabase. Documentar en README
  que el permiso de scraping debe constar por escrito y guardarse en /docs.

## 8. PROXY DE VIDEO (ocultar URLs de origen de la interfaz)
- Servidor HTTP embebido en Go, bind EXCLUSIVO a 127.0.0.1:0 (puerto aleatorio).
- Auth por token HMAC de sesión (rotado por login, expira con la sesión).
- GET /stream/{lesson_id}: Go resuelve origin_url vía RPC get_lesson_source,
  hace fetch upstream con soporte completo de Range/Content-Range (seeking),
  stream al webview sin exponer la URL. Strip de headers delatores (Server,
  Location, X-*). Timeout upstream 15s, cancelación por context al cerrar lección.
- Cache en memoria LRU pequeña de segmentos (no escribir video a disco).
- Logs: JAMÁS la origin_url ni el token; solo lesson_id + status + bytes.
- Documentar en PLAN.md el modelo de amenazas: esto es ofuscación frente a la UI,
  NO DRM. Un usuario autenticado con sniffer local puede ver el upstream. Aceptado.

## 9. LABS CON FIREJAIL + MODO EXAMEN
- Chequeo de dependencias al arrancar: `firejail --version`. Si falta: labs y
  exámenes deshabilitados con mensaje de instalación (el resto de la app funciona).
- Perfil por curso generado en ~/.config/sigcourse/profiles/{curso}.profile:
  net none, private-tmp, read-only $HOME, whitelist del workdir del lab
  (~/.local/share/sigcourse/labs/{attempt_id}), noroot, caps.drop all, seccomp.
- Lanzamiento: firejail --profile=... /bin/bash vía PTY (creack/pty) ↔ xterm.js.
- Validación de comandos: allowlist por lección (guardada en DB) + denylist de
  patrones peligrosos. Al escribir el usuario un comando fuera de allowlist:
  bloqueo + hint educativo de SIGTERM (no ejecutar y ya).
- Evaluación por EVIDENCIA, no por string-matching ingenuo: Go captura exit codes,
  estado final del workdir (hashes/paths), salidas relevantes → RPC grade_lab.
- MODO EXAMEN: mismo sandbox + UI en fullscreen con navegación bloqueada +
  countdown calculado desde exam_attempts.ends_at (server-authoritative; jamás
  confiar en el reloj local) + heartbeat cada 30s + orden de preguntas aleatorio
  por attempt. Al enviar: RPC submit_exam. Red del sandbox: SIEMPRE net=none.
- Kill-switch "SIGKILL": handler de señales + defer que garantiza matar sandbox,
  restaurar UI y cerrar PTY aunque la app crashee. Test de integración que lo prueba.
- Modelo de amenazas documentado: un usuario root puede evadir Firejail; el
  aislamiento es para integridad honesta-comunidad + evaluación server-side,
  no anti-cheat hostil. NO tocar iptables/red del host ni otros dispositivos.

## 10. SIGTERM — ASISTENTE FLOTANTE
- Widget CUADRADO (320×320), arrastrable con pointer events (clamp al viewport,
  posición persistida por usuario), always-on-top dentro de la app, borde verde,
  avatar ASCII con cursor parpadeante. Estética consistente con la sección 6.
- 3 modos: idle / tour / chat.
- TOUR (tutorial de bienvenida): definido en un JSON de pasos versionado
  (tour.json): cada paso = {anchor: data-tour-id, texto, acción_esperada}.
  Spotlight: overlay oscurece+desenfoca (backdrop blur 4px) TODO menos el elemento
  ancla (recorte con clip-path o box-shadow gigante). SIGTERM se ANIMA hasta quedar
  junto al ancla (framer-motion layout animation, 250ms). El paso avanza cuando el
  usuario hace la acción real (no solo "siguiente"). Skippable y re-lanzable desde
  ajustes. EL TOUR FUNCIONA 100% SIN OLLAMA (es script, no LLM).
- CHAT: Ollama /api/chat con streaming. System prompt: tutor de SIGCOURSE, ético,
  responde en el idioma del usuario, explica comandos y conceptos del curso actual
  (contexto: curso/lección activos), NUNCA resuelve exámenes ni da respuestas de
  labs evaluados; ante ataques fuera del sandbox, redirige a uso ético.
- Si Ollama no está instalado/corriendo: chat muestra instrucciones
  (`ollama pull qwen2.5:7b-instruct`) y el tour sigue operativo. Timeout 30s,
  cancelación por context, manejo de errores de red sin crashear la UI.

## 11. MÉTRICAS + PRIVACIDAD
- Heartbeat cada 60s solo si usuario activo (idle > 120s = inactivo). Eventos:
  course_open, lesson_complete, lab_attempt, exam_submit. País sale del perfil
  (registro), NUNCA de geolocalización IP. Cero PII en eventos.
- Todo gateado por consents('analytics'): toggle en ajustes, revocable, y al
  revocar se detiene el envío inmediatamente. Sin consentimiento = sin envío.
- Retención: purga de heartbeats > 12 meses con pg_cron. Vista agregada
  (país, curso, horas) para el equipo vía dashboard de Supabase, NO en la app.
- Prohibido cualquier endpoint de terceros para analytics. Todo en tu Supabase.

## 12. CERTIFICADOS DE PARTICIPACIÓN (WeasyPrint)
- Emisión SOLO vía RPC issue_certificate (valida >= 80% de lecciones en DB).
- Go genera HTML desde template embebido (embed.FS): fondo #050805, texto #00ff41,
  JetBrains Mono embebida, nombre/apodo, curso, fecha, serial, hash SHA-256 del
  payload canónico, código QR (contenido: serial|hash, SIN URLs) y disclaimer
  visible: "Certificado de participación comunitaria. Sin validez legal,
  académica ni institucional. Emitido por la comunidad SIGKILL."
- Render: subprocess `weasyprint in.html out.pdf` con timeout 30s y entorno
  mínimo; verificar dependencia al arrancar y degradar con mensaje claro si falta.
- El PDF se guarda donde el usuario elija (diálogo nativo). El REGISTRO (serial+hash)
  queda en Supabase y es verificable contra la vista pública certificate_registry.

## 13. TÉRMINOS Y CONDICIONES
- Markdown versionado en terms_versions. Visibles con `terms` en el login y en
  ajustes. Aceptación obligatoria en registro (versión+timestamp en DB). Si al
  loguear hay versión nueva: re-aceptación bloqueante estilo terminal.
- Cláusulas mínimas: uso exclusivamente educativo/ético; prohibido atacar sistemas
  de terceros; el sandbox se provee "as is" y el usuario es responsable de sus
  comandos; métricas agregadas solo con consentimiento revocable, jamás venta de
  datos personales; certificados sin validez legal; contenido de terceros usado
  con permiso (referenciar el acuerdo); Linux-only; alcance y límites del
  aislamiento en exámenes; causa de suspensión por abuso. Redactar en español
  claro, marcar como "borrador para revisión legal" en /docs/TERMS.md.

## 14. CHECKLIST DURO DE CIBERSEGURIDAD (bloqueante para release)
- [ ] service_role key NO existe en el binario cliente ni en el repo (grep en CI).
- [ ] RLS activada en todas las tablas + tests de aislamiento entre usuarios.
- [ ] Secretos locales en keyring; logs con redacción (passwords, TOTP, tokens,
      origin_urls jamás aparecen); nivel de log configurable.
- [ ] Validación de TODO input externo: zod en frontend, validación en Go core,
      constraints en Postgres. Triple capa.
- [ ] CSP estricta en el webview; cero CDNs; cero eval; assets locales.
- [ ] Proxy bind solo 127.0.0.1; token HMAC; sin directory traversal en lesson_id.
- [ ] Subprocess (firejail/weasyprint/ollama): exec.CommandContext con argumentos
      como slice (jamás shell interpolation), timeouts, entorno mínimo.
- [ ] make check incluye: go vet, staticcheck, golangci-lint, go test -race,
      govulncheck, tsc --noEmit, eslint, vitest run, npm audit --audit-level=high.
- [ ] Dependencias pinneadas (go.sum + lockfile); SBOM generado en release.
- [ ] Rate limiting y backoff en auth; sin enumeración de usuarios.
- [ ] Migraciones revisables y reversibles; nada de SQL string-concatenado.

## 15. TODO POR FASES (copiar a TODO.md; marcar [x] solo con DoD cumplido)
F0 — Bootstrap: repo, Wails v3 + React strict + Tailwind, Makefile (check/build/dev),
     AGENTS.md/PLAN.md/TODO.md, CI con make check.
     DoD: app abre ventana negra con fuente mono; make check verde en CI.
F1 — DB + Auth: migraciones completas + RLS + RPCs + tests; login terminal con
     register/login/TOTP/recover/terms; keyring.
     DoD: dos usuarios de prueba aislados por tests; registro completo con QR ASCII
     y verify real contra Supabase; login exige TOTP.
F2 — Catálogo + ingest: CLI scraper con fixtures y dry-run; dashboard leyendo
     cursos/módulos/lecciones de DB; enrollment.
     DoD: ingest --dry-run sobre fixture produce upserts idempotentes; cliente
     muestra catálogo real sin tocar elhacker.info.
F3 — Player + proxy: proxy HMAC con Range; player custom; progress_events.
     DoD: seek funciona; en DevTools/network del webview NO aparece ninguna URL
     de elhacker.info (test e2e que lo asserte).
F4 — UI completa: window manager, transiciones, todas las vistas, reduced-motion.
     DoD: navegación completa sin errores de consola; tests de componentes.
F5 — SIGTERM: widget arrastrable + tour con spotlight/blur + chat Ollama streaming.
     DoD: tour completo funciona con Ollama APAGADO; chat con Ollama encendido
     streamea; widget nunca sale del viewport.
F6 — Labs Firejail: perfiles, PTY↔xterm, allowlist, evidencia, grade_lab.
     DoD: comando fuera de allowlist bloqueado; dentro del sandbox no hay red
     (test: curl falla); kill-switch limpia procesos (test de integración).
F7 — Exámenes: lockdown UI, timer server-side, submit_exam, heartbeat.
     DoD: manipular el reloj local NO extiende el examen (test); respuestas y
     rúbrica ilegibles desde el cliente (test RLS); doble submit rechazado.
F8 — Métricas + T&C + certificados: consentimientos, heartbeats, pg_cron,
     issue_certificate + WeasyPrint negro/verde + QR + registry público.
     DoD: revocar consentimiento detiene envíos (test); auto-emitirse certificado
     sin progreso es rechazado por la RPC (test); PDF generado con estética correcta.
F9 — Hardening + release: checklist sección 14 completo, SBOM, .deb + AppImage,
     README con dependencias y modelo de amenazas, TERMS.md para revisión legal.
     DoD: make check + auditorías verdes; instalación limpia probada en un
     Ubuntu/Fedora fresco (VM); grep de secretos en binario = vacío.

## 16. VERIFICACIÓN
`make check` es la puerta única de verdad. Antes de marcar CUALQUIER ítem:
ejecútalo, pega el resultado en el log de la fase y solo entonces marca [x].
Si algo de esta spec no se puede cumplir técnicamente, documenta el porqué en
PLAN.md y PROPÓN alternativa; nunca la saltes en silencio.