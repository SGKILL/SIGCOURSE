#!/usr/bin/env python3
"""Audita las migraciones: toda tabla debe tener RLS y política (o ser service-only)."""

import pathlib
import re
import sys

MIGRATIONS = pathlib.Path(__file__).resolve().parent.parent / "supabase" / "migrations"

# Tablas sin políticas a propósito: RLS activo = nadie salvo service_role/RPC las lee.
SERVICE_ONLY = {
    "lesson_sources": "URLs de origen de video (solo las usa el proxy vía RPC)",
    "exam_questions": "preguntas y respuesta correcta (solo la RPC start_exam)",
    "exam_answers": "respuestas calificadas (solo la RPC submit_exam)",
    "chat_mentions": "menciones del chat (las escribe un trigger y se leen por RPC)",
}


def main() -> int:
    sql = "\n".join(p.read_text() for p in sorted(MIGRATIONS.glob("*.sql")))
    flat = " ".join(sql.split())

    tables = {
        m.group(1)
        for m in re.finditer(
            r"create table (?:if not exists )?(?:public\.)?([a-z_][a-z0-9_]*)",
            flat,
            re.I,
        )
    }
    rls = {
        m.group(1)
        for m in re.finditer(
            r"alter table (?:public\.)?([a-z_][a-z0-9_]*)\s+enable row level security",
            flat,
            re.I,
        )
    }
    policies = {
        m.group(1)
        for m in re.finditer(
            r"create policy\s+[a-z0-9_]+\s+on (?:public\.)?([a-z_][a-z0-9_]*)", flat, re.I
        )
    }

    errors = []
    for table in sorted(tables):
        if table not in rls:
            errors.append(f"{table}: sin 'enable row level security'")
        if table not in policies and table not in SERVICE_ONLY:
            errors.append(f"{table}: sin políticas (o declárala en SERVICE_ONLY con motivo)")
        if table in SERVICE_ONLY and table in policies:
            errors.append(f"{table}: está en SERVICE_ONLY pero tiene políticas")

    print(f"rls-check: {len(tables)} tablas, {len(rls)} con RLS, {len(policies)} con políticas")
    for table, reason in sorted(SERVICE_ONLY.items()):
        print(f"  service-only: {table} ({reason})")
    if errors:
        for err in errors:
            print(f"  FALLO: {err}", file=sys.stderr)
        return 1
    print("rls-check: OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
