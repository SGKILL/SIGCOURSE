# Analítica y datos de uso

## Principios
- **Opt-in:** solo se envía algo si el usuario otorgó el consentimiento `analytics` (revocable en Ajustes).
- **Minimización:** se registra lo necesario para mejorar el producto, no todo lo posible.
- **Agregación:** los reportes se exportan agregados; nunca filas por usuario.
- **k-anonimato:** una celda se publica solo si representa a `k >= 20` usuarios distintos; si no, se suprime.
- **Retención:** los heartbeats y los eventos crudos de `analytics_events` se purgan a los 12 meses (pg_cron). Los agregados no contienen identificadores.
- **Sin PII en la exportación:** sin email, apodo, IP, user_id, mensajes, archivos ni URLs de origen.

## Qué se recolecta hoy
| Dato | Tabla | Uso |
|---|---|---|
| Actividad (heartbeat cada 60 s) | `session_heartbeats` | Retención y tiempo de uso |
| Eventos de aprendizaje (`course_open`, `lesson_complete`, `lab_attempt`, `exam_submit`) | `analytics_events` | Funnel y progreso |
| Consentimientos | `consents` | Gate legal |

## Qué se puede sumar (útil y de bajo riesgo)
1. **Activación:** registro → primer curso → primera lección → primer examen → primer certificado.
2. **Retención:** DAU/WAU/MAU y cohortes semanales por fecha de registro.
3. **Contenido:** cursos más vistos, tasa de finalización por curso y por lección, punto de abandono.
4. **Exámenes:** distribución de notas, intentos por examen y tasa de aprobación (sin guardar respuestas individuales en el export).
5. **Labs:** tasa de éxito, tiempo hasta resolver y cantidad de comandos bloqueados por la allowlist.
6. **Producto:** versión de la app, SO/arquitectura, idioma, uso de radio/temas/SIGTERM/chat, latencia del player.
7. **Comercial:** conversión free→pro, altas y bajas de suscripción (los datos de pago viven en el proveedor, no acá).
8. **Búsquedas internas:** términos normalizados y agregados, para decidir qué contenido falta.
9. **Encuestas puntuales:** NPS o pregunta de una sola opción, con consentimiento.

## Qué NO se recolecta
Contraseñas, códigos TOTP, tokens, secretos, URLs de origen, contenido de mensajes privados, archivos del usuario, capturas, teclas, historial de navegación, ubicación precisa ni IP en la analítica.

## Esquema
`analytics_events` (solo escritura autenticada del propio usuario, lectura del propio usuario; agregados solo por `service_role`):
`id`, `user_id`, `kind`, `course_id`, `lesson_id`, `props jsonb` (máximo 2 KB), `app_version`, `os`, `arch`, `created_at`.
Retención de 12 meses con pg_cron (job `sigcourse-purge-analytics-events`).

Vistas agregadas (acceso exclusivo de `service_role`, `security_invoker = false`):
- `analytics_daily`: día, usuarios activos, lecciones completadas, exámenes enviados, certificados.
- `analytics_course`: curso, usuarios, inicios, lecciones completadas.
- `analytics_feature`: semana, evento y usuarios/eventos.
- `analytics_exam`: examen, curso, usuarios, intentos, aprobados, nota media.
- `analytics_lab`: lab, usuarios e intentos.
- `analytics_plan`: plan, estado y usuarios.

Cada vista termina en `having count(distinct user_id) >= 20`, no proyecta `user_id` ni datos personales, y redondea los contadores a múltiplos de 10.

## Herramienta
`cmd/analytics` (CLI interno, service_role, nunca distribuido) ya está implementada:
- consulta solo las vistas fijas por REST (`/rest/v1/<vista>?select=*`), nunca SQL libre,
- descarta filas con `usuarios < min-users` y falla si aparece una clave prohibida (`user_id`, `email`, `apodo`, `nombre`, `apellido`, `ip`),
- exporta `dist/analytics/<vista>.csv`, `<vista>.json` y `summary.json`,
- no imprime la service role key.

Uso:
```bash
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... go run ./cmd/analytics -out dist/analytics
```
Opciones: `-min-users` (piso 20) y `-views` (lista separada por comas de las vistas permitidas).
Los datos crudos se purgan a los 12 meses; los archivos exportados son agregados sin PII.

## Monetización
Los datos de uso sirven para mejorar el producto y decidir precios; no se venden identidades ni datos personales. El ingreso viene de suscripciones (PRO/ELITE/tutoría), licencias para equipos o academias y certificaciones verificables. Compartir agregados con socios solo es aceptable si son realmente anónimos (k alto), están documentados en los términos y no permiten reidentificar a nadie.
