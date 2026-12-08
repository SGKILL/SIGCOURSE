# AGENTS.md — Reglas de trabajo (SIGCOURSE)

Estas reglas aplican a cualquier agente/humano que trabaje en este repo.

## Reglas no negociables
- Antes de escribir código de producto: mantener actualizados `AGENTS.md`, `PLAN.md`, `TODO.md`.
- Trabajar POR FASES (ver `TODO.md`, sección F0-F9). No avanzar de fase si la anterior no cumple su DoD.
- Un ítem de TODO se marca `[x]` SOLO cuando: (a) `make check` pasa completo, y (b) se cumple su Definition of Done.
- PROHIBIDO: stubs, `TODO()` vacíos, mocks en rutas de producción, datos falsos "temporales", `any` en TypeScript, inventar librerías o endpoints.
- Si no estás seguro de que una API existe, verifícala en documentación oficial antes de usarla.
- Cada módulo Go y cada hook/componente crítico lleva tests. Sin tests = fase incompleta.
- Commits pequeños por fase, formato Conventional Commits (`feat:`, `fix:`, `test:`, `chore:`, `docs:`).
- Si la especificación se contradice o es ambigua: PREGUNTAR, no improvisar. Registrar la decisión en `PLAN.md`.
- Nada de secretos en el repo. `.env.example` con placeholders; `.env` en `.gitignore`.
- No marcar nada como "listo" sin haber ejecutado los comandos de verificación.

## Verificación (puerta única)
- `make check` es la puerta de verdad. Debe ejecutarse y pasar antes de marcar ítems.
- El resultado de verificación relevante se registra en el commit/nota de fase (o en PLAN.md cuando aplique).

## Seguridad / calidad
- No `service_role` en binario cliente ni en frontend.
- RLS obligatoria en todas las tablas; tests de aislamiento.
- Sin secretos/URLs de origen en logs.
- Validación triple: zod (frontend), validación en Go, constraints en Postgres.
- Subprocesos: `exec.CommandContext` con args slice, timeout, entorno mínimo. Sin shell interpolation.
- Cero CDNs en runtime; assets locales.

## Estilo
- Go: `gofmt`, errores manejados, `context.Context` en I/O, timeouts.
- TS: `strict: true`, sin `any`, sin `@ts-ignore` injustificado.
- Sin comentarios innecesarios; código claro y testeado.
