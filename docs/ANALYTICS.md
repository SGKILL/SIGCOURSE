# Analítica y datos de uso

## Principios
- **Opt-in:** solo se envía algo si el usuario otorgó el consentimiento `analytics` (revocable en Ajustes).
- **Minimización:** se registra lo necesario para mejorar el producto, no todo lo posible.
- **Agregación:** los reportes se exportan agregados; nunca filas por usuario.
- **k-anonimato:** una celda se publica solo si representa a `k >= 20` usuarios distintos; si no, se suprime.
- **Retención:** los heartbeats crudos se purgan a los 12 meses (pg_cron). Los agregados no contienen identificadores.
- **Sin PII en la exportación:** sin email, apodo, IP, user_id, mensajes, archivos ni URLs de origen.

## Qué se recolecta hoy
| Dato | Tabla | Uso |
|---|---|---|
| Actividad (heartbeat cada 60 s) | `session_heartbeats` | Retención y tiempo de uso |
| Eventos de aprendizaje (`course_open`, `lesson_complete`, `lab_attempt`, `exam_submit`) | `progress_events` | Funnel y progreso |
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

## Esquema propuesto
`analytics_events` (solo escritura autenticada, lectura service_role):
`id`, `user_id`, `kind`, `course_id`, `lesson_id`, `props jsonb` (allowlist), `app_version`, `os`, `arch`, `created_at`.

Vistas materializadas (acceso exclusivo de `service_role`):
- `analytics_daily`: día, usuarios nuevos, usuarios activos, lecciones, exámenes, certificados.
- `analytics_course`: curso, inicios, finalizaciones, porcentaje medio, nota media de examen.
- `analytics_feature`: función, eventos por semana.

Cada vista termina en `having count(distinct user_id) >= 20` y no proyecta `user_id`.

## Herramienta propuesta
`cmd/analytics` (CLI interno, service_role, nunca distribuido):
- consulta las vistas agregadas,
- exporta `dist/analytics/*.csv` y un `summary.json`,
- redondea contadores a múltiplos de 10 y descarta celdas con `k < 20`,
- no acepta consultas SQL libres (solo vistas fijas).

## Monetización
Los datos de uso sirven para mejorar el producto y decidir precios; no se venden identidades ni datos personales. El ingreso viene de suscripciones (PRO/ELITE/tutoría), licencias para equipos o academias y certificaciones verificables. Compartir agregados con socios solo es aceptable si son realmente anónimos (k alto), están documentados en los términos y no permiten reidentificar a nadie.
