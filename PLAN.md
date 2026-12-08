# PLAN.md — SIGCOURSE (arquitectura + decisiones)

## 1. Resumen
SIGCOURSE es una app de escritorio Linux-only (Wails v3 + Go + React/TS) para cursos de ciberseguridad con contenido ingerido desde elhacker.info (con permiso). Estado en Supabase (auth, catálogo, progreso, métricas, certs). Binario local con proxy HTTP embebido en `127.0.0.1` para ocultar URLs de origen de video en la UI. Labs/exámenes aislados con Firejail. Asistente SIGTERM (Ollama local) con tour scriptado + chat.

Fuera de alcance MVP: pagos, Windows/macOS, móvil, multi-tenant, venta de datos.

## 2. Decisiones (ADR-lite)

### D-001 — Fases y puerta de calidad
- **Decisión:** Trabajo por fases F0-F9; solo se marca `[x]` con `make check` verde y DoD cumplido.
- **Motivo:** evitar vibecode / avances falsos.
- **Estado:** aceptada.

### D-002 — Stack cerrado
- **Decisión:** Wails v3, Go >=1.23, React 18 + TS strict + Vite + Tailwind, zustand, zod, framer-motion, xterm.js, Supabase, Ollama, Firejail, WeasyPrint, goquery.
- **Motivo:** especificación maestra.
- **Estado:** aceptada.

### D-003 — Wails v3 en este entorno (BLOQUEANTE F0)
- **Contexto:** `wails` CLI no está instalado en el sistema (`wails: command not found`), pero Go 1.27.4 y Node 24 están presentes. La spec exige Wails v3 (estable).
- **Opciones:**
  1. Instalar CLI Wails v3 oficial y hacer scaffold real.
  2. Montar estructura Wails v3 compatible manualmente (go module + frontend) sin CLI.
  3. Sustituir por otro framework (Tauri/Electron) — **prohibido por spec**.
- **Decisión provisional:** intentar (1) instalando `@wailsio/cli`/binario oficial según docs Wails v3; si no es viable, (2) con estructura mínima verificada contra API v3 y `go mod` resolviendo dependencias. Se registrará resultado real en este archivo.
- **Riesgo:** API v3 puede diferir de assumptions; se verificará con docs oficiales antes de codificar bindings.
- **Estado:** pendiente de verificación (se resuelve en F0).

### D-004 — Dependencias del sistema
- **Detectadas:** go1.27.4, node v24.23.0, npm 11.21.3, python 3.14.10, docker 29.10.1, supabase CLI 2.114.0, firejail 0.9.82.2, ollama 0.40.19 (warning client version), make/git presentes.
- **Faltan:** wails CLI, weasyprint.
- **Decisión:** labs/exámenes/certs degradan con mensaje claro cuando falte dependencia; no bloquean F0-F4. `weasyprint` y `wails` se gestionan en fases correspondientes.
- **Estado:** aceptada.

### D-005 — Seguridad de fronteras
- **Decisión:** solo anon key en cliente; `service_role` SOLO en `cmd/ingest` (herramienta interna). RLS en todas las tablas. Webview nunca ve origin URLs, tokens de servicio, secretos TOTP, rúbricas.
- **Estado:** aceptada.

### D-006 — Proxy de video = ofuscación, no DRM
- **Decisión:** proxy local 127.0.0.1 con HMAC de sesión, stream por Range, sin exponer origin URL al webview. Se documenta amenaza: usuario autenticado con sniffer local puede ver upstream. Aceptado por spec.
- **Estado:** aceptada.

### D-007 — Ruta de estudio según intereses
- **Decisión:** el registro pide hasta 5 áreas del catálogo y las guarda en `user_metadata.intereses`. `catalog.Recommend` consulta cursos de esas categorías y `curatePath` arma una ruta corta (4 fundamentos, 2 intermedios y 1 avanzado por interés, completando con lo disponible). La UI ofrece el próximo curso, permite inscribirse de a uno o a toda la ruta y se puede editar en Ajustes (`auth.UpdateInterests`).
- **Motivo:** pedido del usuario: la ruta debe armarse según intereses y ofertarse durante el registro.
- **Estado:** aceptada.

### D-008 — Herramienta TOTP de desarrollo
- **Decisión:** `cmd/totp` genera el código de 6 dígitos desde un secreto base32 (`-secret` o `SIGCOURSE_TOTP_SECRET`). Es una herramienta interna: el secreto TOTP nunca llega al webview.
- **Motivo:** poder iniciar sesión sin la app autenticadora a mano durante pruebas.
- **Estado:** aceptada.

### D-009 — Ingesta recursiva del árbol de cursos
- **Decisión:** el ingest recorre cada curso del árbol nginx de elhacker.info de forma recursiva, colapsa carpetas contenedoras y segmentos genéricos ("Video Clase", "Documentos"), usa caché en disco y reemplaza el contenido de un curso en una sola transacción (`replace_course_content`). En el bootstrap inicial se usa `--delay 150ms` en lugar de los 2s de la especificación para que la ingesta completa termine en un tiempo razonable; el límite por defecto del CLI sigue siendo 2s.
- **Motivo:** 1.087 cursos × cientos de páginas; con 2s por request la primera pasada tardaría días.
- **Estado:** aceptada.

### D-010 — Player F3 y proxy local
- **Decisión:** el proxy escucha en `127.0.0.1:puerto-aleatorio`, firma cada lección con HMAC-SHA256 (secreto por proceso) y sirve `Range` desde un archivo temporal que descarga del origen. La URL de origen se obtiene con la RPC `get_lesson_source` (valida inscripción) y nunca llega al webview ni a los logs. El player es propio (`<video>` + controles de terminal) y registra `progress_events` (inicio, avance cada 15s, pausa, seek, fin).
- **Motivo:** el origen de elhacker.info no soporta Range (responde 200 completo), así que sin caché local el seek no funcionaría.
- **Estado:** aceptada.

### D-011 — Verificación del DoD de F3
- **Contexto:** el DoD pide un test e2e que inspeccione DevTools/network del webview. En este entorno no hay herramienta de automatización del webview Wails, y agregar una sería un cambio de infraestructura mayor.
- **Decisión:** se cubre con (1) tests Go del proxy que afirman rangos correctos aun con origen sin Range, 416, HMAC inválido y que el origen nunca aparece en headers; y (2) test de componente que renderiza el curso y afirma que el DOM solo contiene la URL `127.0.0.1` del proxy y nunca `elhacker.info`. Queda como alternativa pendiente de aceptación del usuario.
- **Estado:** propuesta.


### D-012 — Alcance de F4
- **Decisión:** F4 se hace con las vistas como secciones separadas dentro del workspace (una visible por vez, con transición), y las vistas con backend real (Dashboard, Curso/player, Catálogo, Mis cursos, Ajustes y Métricas). Lab, Examen y Certificados se construyen en F6-F8 con su backend real, para no crear stubs (el usuario eligió esta opción).
- **Motivo:** la spec pide "todas las vistas" en F4 pero sus backends recién existen en F6-F8; las reglas del repo prohíben stubs. El usuario descartó el window manager arrastrable porque generaba lag y no le gustaba el resultado; se mantienen las transiciones.
- **Estado:** aceptada.

### D-013 — Tema configurable (acento + fondo)
- **Decisión:** los colores de la UI son variables CSS (`--bg`, `--primary`, `--dim`, `--text`, `--panel`). El usuario elige acento y fondo (11 presets o color picker) en Ajustes; `deriveTheme` calcula los tonos intermedios y garantiza contraste WCAG: el acento se aclara/oscurece si no llega a 4.5:1 sobre el fondo y `dim` a 3:1 (avisando en Ajustes cuando se ajusta). El texto se aclara u oscurece según la luminancia del fondo. Texto, bordes y panel se pueden fijar a mano (con reset a "auto"). Se persiste en localStorage por equipo.
- **Motivo:** pedido del usuario de poder ir más allá de los presets. El default sigue siendo negro `#050805` con verde `#00ff41`.
- **Estado:** aceptada.

### D-014 — Descarga local del video
- **Decisión:** al seleccionar una lección el proxy arranca la descarga en segundo plano; el player muestra porcentaje y MB descargados. El seek se sirve desde el archivo local en crecimiento. Si el webview rechaza `play()` antes de tener datos, se reintenta en `canplay` en vez de mostrar error.
- **Motivo:** el origen no soporta Range y los MP4 tienen el índice (`moov`) al final; hasta tener suficiente archivo, WebKit no puede reproducir.
- **Estado:** aceptada.

### D-015 — Tour optimizado
- **Decisión:** el tour usa un overlay con dim (sin `backdrop-filter`, que era la causa del lag), actualiza el rectángulo del ancla con rAF y solo si cambió al menos 1px, y reposiciona el widget una vez por paso (no en cada scroll). Suma navegación manual `atrás / siguiente / saltar` además de avanzar con la acción real; el texto usa español neutro (sin voseo); la UI completa se normalizó a español neutro sin diacríticos.
- **Motivo:** pedido del usuario: menos lag, sin acento argentino y poder recorrerlo paso a paso sin tocar la interfaz.
- **Estado:** aceptada.


### D-016 — Idioma de preferencia
- **Decisión:** el registro pide idioma (ES/EN) y lo guarda en `user_metadata.idioma`. `catalog.Recommend` filtra los cursos por ese idioma al armar la ruta (sin preferencia cae a ES, que es el idioma de la app y del origen). Se puede cambiar desde Ajustes (`auth.UpdateLanguage`). El idioma también filtra el catálogo desde sus filtros.
- **Motivo:** pedido del usuario: la ruta de estudio debe respetar el idioma elegido al registrarse.
- **Estado:** aceptada.

### D-017 — Endurecimiento del webview
- **Decisión:** se desactiva el menú contextual y los atajos de devtools/ver fuente (F12, Ctrl+Shift+I/J/C/K, Ctrl+U/S/P). SIGTERM se puede redimensionar arrastrando las cuatro esquinas (tamaño persistido en localStorage).
- **Motivo:** pedido del usuario; evita inspección accidental y da un chat más cómodo.
- **Estado:** aceptada.

### D-018 — Detección de idioma del catálogo
- **Decisión:** `ingest.InferCourseLang` decide con pistas léxicas del título (ES/EN) y, si no hay señal, con Lingua (`lingua-go`, modelos ES/EN) sobre el título y las lecciones; `cmd/ingest --fix-lang [--dry-run]` recalcula los cursos ya cargados y actualiza `courses.lang`. Se aplicó al catálogo remoto (distribución final: 728 EN / 359 ES).
- **Motivo:** el idioma se infería solo del título del índice y caía a ES por defecto; cursos en inglés quedaban marcados ES y no aparecían al filtrar.
- **Estado:** aceptada.


### D-019 — Timeout de Ollama
- **Decisión:** el chat usa 120s de timeout total y 2 minutos para esperar headers (la spec pedía 30s). La UI muestra un mensaje específico y un botón `[ reintentar ]` cuando Ollama no responde.
- **Motivo:** el primer token puede tardar mientras Ollama carga el modelo; con 10s de header timeout el chat fallaba con "timeout awaiting response headers" aunque Ollama estuviera corriendo.
- **Estado:** aceptada.


### D-020 — Exámenes server-authoritative (F7)
- **Decisión:** el examen vive en Postgres (`exams`, `exam_questions`, `exam_attempts`, `exam_answers`). El cliente no tiene acceso directo a preguntas ni respuestas: `start_exam` devuelve preguntas y opciones sin el índice correcto, ordenadas de forma estable y aleatoria por intento; `submit_exam` califica en el servidor, acepta un único envío y rechaza fuera de tiempo (15s de gracia); `exam_heartbeat` resincroniza el reloj desde `ends_at`. La UI es un overlay fullscreen con countdown del servidor y autoenvío al llegar a cero.
- **Motivo:** spec F7 y DoD (reloj local no extiende, doble submit rechazado, respuestas ilegibles).
- **Estado:** aceptada. Verificado end-to-end contra Supabase (start, nota 100, doble submit rechazado).

### D-021 — Certificados (F8)
- **Decisión:** `issue_certificate` valida inscripción y >= 80% de lecciones completadas (por `video_completed` o posición al final), genera serial `SIG-XXXXXXXXXXXX` y hash SHA-256 canónico. La vista pública `certificate_registry` expone serial/hash/curso/fecha/vigencia. El PDF lo arma Go (HTML embebido, JetBrains Mono woff embebida, QR con serial|hash) y lo renderiza WeasyPrint en un subproceso con timeout y entorno mínimo; se guarda en `~/Documentos` (o el home). WeasyPrint quedó instalado en un venv local (`~/.local/share/sigcourse/venv`) con symlink en `~/.local/bin`.
- **Motivo:** spec F8.
- **Estado:** aceptada. Métricas/consentimientos de F8 quedan pendientes.


### D-022 — Labs con Firejail (F6)
- **Decisión:** la shell del lab corre en un PTY (`creack/pty`) renderizado con xterm.js, dentro de Firejail con perfil generado por la app: `net none`, `private-tmp`, `$HOME` solo lectura, workdir del intento read-write, `noroot`, `caps.drop all`, `seccomp`. La allowlist/denylist se valida interceptando las teclas en Go: todo se reenvía al PTY, pero el Enter se bloquea si el comando no está permitido (con hint de SIGTERM). `start_lab` y `grade_lab` son RPC; la calificación compara la evidencia (archivos + SHA-256) contra la rúbrica server-side. El kill-switch cierra el PTY y mata el grupo de procesos, y corre en un defer al cerrar la app.
- **Motivo:** spec F6.
- **Estado:** aceptada. DoD verificado con tests: comando fuera de allowlist bloqueado, sin red dentro del sandbox (curl falla), kill-switch mata el proceso.


### D-023 — Métricas, consentimiento y T&C (F8)
- **Decisión:** todo envío de métricas pasa por `consents('analytics')`: el toggle está en Ajustes y al revocar se corta el heartbeat en el acto (el timer de la UI depende del estado y el servicio Go vuelve a chequear el consentimiento antes de insertar). Heartbeat cada 60s solo si hubo actividad en los últimos 120s. Eventos permitidos: course_open, lesson_complete, lab_attempt, exam_submit. Retención: pg_cron borra heartbeats de más de 12 meses. T&C: la última versión se muestra en Ajustes con su estado de aceptación y botón para aceptar.
- **Motivo:** spec F8/11/13.
- **Estado:** aceptada.


### D-024 — Comunidad y personalización
- **Decisión:** chat por canales (`general` + uno por categoría) con RLS y polling cada 5s; avatares locales (iniciales + color estable por apodo) en vez de Gravatar, para no filtrar el email ni la IP a un tercero; leaderboard agregado por lecciones completadas; reportes de usuarios; sección de pagos con email y wallet de ejemplo; fuentes configurables (JetBrains Mono, VT323 pixel, Fira Code, IBM Plex Mono) y sonidos sintetizados opt-in (clicks/teclas + pad ambiental generado).
- **Datos:** la vista `metrics_course_country` agrega país/categoría/usuarios/eventos y solo la puede leer `service_role` (sin PII). La venta de datos personales queda prohibida por los T&C; solo se pueden compartir agregados anónimos.
- **Motivo:** pedido del usuario.
- **Estado:** aceptada.


### D-025 — Planes, personalización paga y bienvenida
- **Decisión:** los planes viven en la DB (`free`, `pro`, `elite`, `tutoria`) con `subscriptions` y las RPC `my_plan` / `request_plan`. El pago se coordina por email o cripto y el equipo activa el plan a mano hasta integrar un procesador. La personalización avanzada (fuentes, color de nombre, bordes/texto/panel) se movió a la sección **planes** y requiere un plan pago (el estado base queda en Ajustes). El registro suma un paso de bienvenida para elegir acento y fuente antes de entrar (tras verificar TOTP) y el tour incluye la sección de planes. Se agregaron fuentes pixel/display nuevas.
- **Límite:** el gating de personalización es de UI (local); para cumplimiento estricto habría que servir los assets premium desde el backend con chequeo de plan.
- **Motivo:** pedido del usuario.
- **Estado:** aceptada.


### D-026 — Idioma de la interfaz, radio y limpieza de desarrollo
- **Decisión:** el selector de idioma de la ruta también cambia el locale de la UI (`LocaleProvider` + `t(es, en)`), con el shell y el dashboard traducidos en esta pasada. La música de fondo pasa a radios online por género (default hard techno, sin mostrar el nombre de la emisora) y se sacaron las referencias a fases de desarrollo de la UI. Los avatares son locales.
- **Motivo:** pedido del usuario.
- **Estado:** aceptada. La traducción del resto de las vistas queda pendiente.


### D-027 — SIGTERM sin LLM
- **Decisión:** se quitó la integración con Ollama. SIGTERM queda como bot del tour y de preguntas de selección simple (opciones predefinidas), sin chat libre ni modelo local. La música de fondo pasa a radios online por género con fade-in lento (45s) hasta el volumen ambiente (0.12) durante la intro.
- **Motivo:** pedido del usuario.
- **Estado:** aceptada.


## 3. Arquitectura (objetivo)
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
├── frontend (React) ←bindings tipados Wails→ Go core
cmd/ingest (CLI del equipo SIGKILL, NO se distribuye)
└── scraper → upsert catálogo en Supabase (service_role SOLO aquí, env var)
```

## 4. Modelo de amenazas (resumen)
- **Asumir** binario cliente reversible: nada sensible embebido.
- **RLS** es la frontera real de autorización.
- **Proxy video**: oculta origen a UI/DevTools; no derrota sniffer local autenticado.
- **Firejail**: integridad honesta-comunidad, no anti-cheat hostil; usuario root puede evadir.
- **Exámenes**: autoridad server-side (tiempo, rúbrica, grading, submit único).
- **Logs**: redacción de passwords/TOTP/tokens/origin URLs.

## 5. Verificación
- Puerta única: `make check`.
- Componentes esperados (según fase): gofmt check, go vet, staticcheck, golangci-lint, go test -race, govulncheck, tsc --noEmit, eslint, vitest run, npm audit --audit-level=high (cuando aplique).
- Se registrará salida/resumen por fase al cerrar DoD.

## 6. Bitácora de fases
- **F0 (base):** estructura base Wails v3 + React TS strict + Tailwind + Vitest presente. `go mod` usa `github.com/wailsapp/wails/v3 v3.0.0-alpha.74`.
- **2026-12-06:** Etiquetas del catálogo localizadas (categorías/dificultad/idioma), contraste automático en el tema y acentos nuevos. Catálogo re-clasificado por idioma (588 cursos) y ortografía con ñ en la UI. Registro pide idioma y la ruta filtra por idioma; webview sin click derecho ni atajos de devtools; SIGTERM redimensionable. F5: SIGTERM con modos idle/tour/chat, tour guiado optimizado, respuestas rapidas sin modelo y chat con Ollama en streaming. Tema con acento y fondo personalizables; player con descarga en segundo plano, reintento de play y seek habilitado. F4: secciones separadas con transiciones framer-motion (reduced-motion respetado) y vista de métricas reales; ventanas arrastrables descartadas por el usuario; Lab/Examen/Certificados diferidos a F6-F8 (D-012).
- **2026-12-06:** F3 implementada con proxy local, player y progreso; baja de cursos y enmascarado de contraseñas.
- **2026-12-05:** login rediseñado (terminal, email real, TOTP obligatorio), tema de acento configurable, widget SIGTERM 320x320 arrastrable, ruta de estudio por intereses y herramienta `cmd/totp`.
- **2026-06-13 (reconstrucción):** el historial git local se perdió (solo bootstrap staged, sin commits). El estado Supabase persiste (migraciones aplicadas, 1076 cursos ingestados, usuario de prueba). Se reconecta remoto `SGKILL/SIGCOURSE` y se reconstruye F1/F2 desde especificación + resumen; no se marca nada como listo sin `make check` verde.

### D-028 — CSP estricta del webview
- **Decisión:** el asset server del binario empaquetado responde con `Content-Security-Policy` (`default-src 'self'`, `script-src 'self'`, sin `object-src`, `frame-ancestors 'none'`), más `X-Content-Type-Options`, `Referrer-Policy` y `X-Frame-Options`. `style-src` admite estilos inline (Tailwind/framer-motion) y `media-src` admite `https:` para la radio; `connect-src` solo suma el proxy local en `127.0.0.1`. En desarrollo no se aplica porque Vite necesita scripts inline y websockets de HMR.
- **Motivo:** checklist de seguridad de la sección 14.
- **Estado:** aceptada.

### D-029 — Versión y configuración embebida
- **Decisión:** `VERSION` es la fuente única de la versión y `internal/buildinfo` expone `Version`, `SupabaseURL` y `SupabaseAnonKey` inyectables con `-ldflags`. En desarrollo se sigue usando `.env`; en release el binario empaquetado puede funcionar sin `.env`. La llave `anon` es pública por diseño; la `service_role` nunca se inyecta en el cliente.
- **Motivo:** una app instalada no debe depender del directorio de trabajo ni de un `.env` manual.
- **Estado:** aceptada.

### D-030 — Artefactos de release
- **Decisión:** se publican `.deb` (nfpm) y `.AppImage` (linuxdeploy + appimagetool) desde el workflow de release al crear un tag `v*`, junto con `SHA256SUMS`, el SBOM y las notas del release. La versión del paquete sale de `VERSION`.
- **Motivo:** F9 (release) y distribución Linux.
- **Límite:** en hosts cuyo `gdk-pixbuf` no tiene el directorio de loaders, el plugin GTK de linuxdeploy falla; se evita apuntando `PKG_CONFIG_PATH` a un `.pc` con un directorio vacío (los loaders comunes están compilados dentro de gdk-pixbuf).
- **Estado:** aceptada.

### D-031 — Actualización desde la app
- **Decisión:** `internal/update` consulta el último release de GitHub (`SIGCOURSE_UPDATE_URL` permite apuntar a otro manifiesto), compara versiones semánticas y avisa en la cabecera. En el AppImage descarga el asset nuevo, verifica su SHA-256 contra `SHA256SUMS` y lo reemplaza de forma atómica; en `.deb`/instalación por paquete solo ofrece el enlace de descarga. El changelog se muestra una sola vez por versión (`localStorage: sigcourse.version.seen`).
- **Límite:** la verificación es de integridad (HTTPS + SHA-256), todavía sin firma criptográfica de los artefactos.
- **Motivo:** pedido del usuario: actualizar sin volver a descargar todo y ver los cambios una sola vez.
- **Estado:** aceptada.

### D-032 — Analítica agregada con k-anonimato y CLI interno
- **Decisión:** `analytics_events` guarda eventos por usuario con RLS de insert/select propio y retención de 12 meses. Las vistas `analytics_daily`, `analytics_course`, `analytics_feature`, `analytics_exam`, `analytics_lab` y `analytics_plan` son `security_invoker = false`, solo las lee `service_role`, agrupan con `having count(distinct user_id) >= 20`, no proyectan identidad y redondean contadores a múltiplos de 10. `cmd/analytics` consulta únicamente esas vistas fijas por REST y exporta CSV/JSON más un `summary.json`, con supresión por k y rechazo de claves de PII.
- **Motivo:** reportes de producto útiles sin exponer filas individuales ni datos personales; el principio de minimización exige agregados gruesos.
- **Límite:** las vistas sobre datos operativos (progreso, exámenes, labs, suscripciones) publican solo celdas con 20 usuarios o más; planes o labs chicos quedan suprimidos por completo. La service role key vive solo en el entorno del CLI.
- **Estado:** aceptada.

### D-033 — Entorno de GStreamer en el AppImage
- **Contexto:** el AppImage empaqueta las librerías de GStreamer pero no sus plugins. WebKit no encontraba `appsink`, `appsrc` ni `autoaudiosink`, y el proceso web quedaba congelado al inicializar audio (se reprodujo el cuelgue al iniciar sesión).
- **Decisión:** al arrancar, `internal/mediaenv` define `GST_PLUGIN_SYSTEM_PATH_1_0` con los directorios de plugins del sistema que existan, `GST_PLUGIN_SCANNER` si está disponible y un `GST_REGISTRY_1_0` propio en el cache del usuario. Respeta cualquier valor que el usuario ya haya definido.
- **Límite:** el AppImage depende de los plugins de GStreamer del sistema (igual que el `.deb`); queda documentado en el README.
- **Estado:** aceptada.

### D-034 — Pila gráfica del binario
- **Decisión:** el build por defecto de Wails v3 alpha.74 enlaza GTK3 + WebKit2GTK 4.1, así que el `.deb` declara esas dependencias más GStreamer. GTK4 sigue disponible con `-tags gtk4`, pero no se adopta todavía para no cambiar la interfaz ya verificada.
- **Motivo:** las dependencias del paquete deben coincidir con lo que el binario realmente enlaza.
- **Estado:** aceptada.

### D-035 — Endurecimiento del `.env` y del actualizador
- **Decisión:** un `.env` solo puede aportar `SUPABASE_URL` y `SUPABASE_ANON_KEY`; la configuración embebida del release tiene prioridad. El actualizador exige HTTPS para la API, rechaza redirecciones que no sean HTTPS y limita el tamaño del archivo de checksums.
- **Motivo:** un archivo suelto en el directorio de trabajo no debe poder redirigir la base ni el canal de actualización.
- **Estado:** aceptada.

### D-036 — Menciones, anuncios, staff y nombre neon
- **Contexto:** la comunidad necesitaba avisos de menciones, un lugar para anuncios del equipo, moderación y una diferenciación visual PRO.
- **Decisión:**
  - Las menciones se detectan en el servidor: un trigger de `chat_messages` parsea `@apodo` (mismo formato que valida el registro) y guarda `chat_mentions`. El cliente solo puede leerlas/marcarlas por las RPC `list_my_mentions` y `mark_mentions_read`; no hay políticas directas sobre la tabla.
  - La app consulta las menciones cada 15 s. Las que ya existían al iniciar no suenan; las nuevas reproducen un chime y muestran un aviso con el canal. El campanario `[@]` del encabezado lista el historial y lleva al canal.
  - `profiles.role` pasa a `user | mod | admin`. Un trigger impide que el cliente se autoasigne rol. Mod/admin pueden borrar mensajes ajenos por RLS y el chat muestra la acción; `/del <id|last>` hace lo mismo desde la terminal del chat.
  - Los anuncios viven en `announcements` (lectura para autenticados, alta/baja solo admin). El admin los publica desde la sección Anuncios o con `/anuncio <tipo> | <titulo> | <cuerpo>`.
  - `profiles.name_effect` guarda la preferencia `none | neon`, pero el trigger del chat solo la muestra si el autor tiene plan pago activo (o es admin). Los temas gratuitos siguen seleccionables sin plan; los presets PRO, el acento/fondo manual y los efectos de fondo quedan bloqueados sin plan.
- **Motivo:** todo lo que otorga permisos o notifica a otro usuario se resuelve del lado del servidor; el cliente solo presenta.
- **Límite:** el aviso de mención no es push en tiempo real (polling); si la app está cerrada no se entrega. La tabla `chat_mentions` es service-only por diseño.
- **Estado:** aceptada.
