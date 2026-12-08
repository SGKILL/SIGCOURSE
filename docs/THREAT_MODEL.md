# Threat Model

## Alcance
Cliente de escritorio Linux (Wails v3: Go + React en WebKitGTK) que consume Supabase, más la herramienta interna de ingesta.

## Suposiciones
- El binario del cliente puede ser sometido a ingeniería inversa: no contiene secretos sensibles.
- Solo se usa `SUPABASE_ANON_KEY` en el cliente; `service_role` solo existe en `cmd/ingest` (herramienta interna).
- El usuario confía en su propia máquina; el modelo no pretende resistir a un usuario con root.

## Controles
- RLS obligatoria en todas las tablas; las tablas sin políticas (fuentes de video, preguntas y respuestas de examen) solo las lee el backend.
- El webview no carga código remoto: CSP estricta, assets locales, sin CDNs ni `eval`.
- Proxy de video en `127.0.0.1` con token HMAC; la URL de origen nunca llega a la interfaz ni a los logs.
- Labs y exámenes aislados con Firejail, perfiles por curso y allowlist de comandos.
- Subprocesos con `exec.CommandContext`, argumentos en slice, timeout y entorno mínimo.
- Sin secretos en logs (contraseñas, TOTP, tokens, URLs de origen).
- Validación triple: zod (frontend), Go y constraints de Postgres.
- Datos de uso opt-in, agregados y sin PII; consentimiento revocable.

## Riesgos aceptados
- Un usuario autenticado con un sniffer local puede observar el tráfico upstream del video.
- Un usuario con root puede evadir el sandbox de Firejail.
- La llave `anon` es pública por diseño; la seguridad depende de RLS y de las RPC.
- Un usuario con acceso físico a la sesión desbloqueada puede operar la app (la persistencia de sesión queda para F1).
