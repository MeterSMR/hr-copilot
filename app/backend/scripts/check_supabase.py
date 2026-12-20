"""Run with python -m app.backend.scripts.check_supabase."""
import sys

import psycopg
from psycopg import sql
from app.backend.core.config import ENV

BASE = dict(kb_documents=23, kb_chunks=348, org_departments=7, employees=100, leave_balances=100)
RUNTIME = "kb_publish_logs sessions messages traces trace_steps system_error_logs handoff_tickets feedback gap_clusters conflict_findings".split()


def check(db, full=False):
    tables = list(BASE) + (RUNTIME if full else [])
    state = dict(db.execute("""
        SELECT relname, relrowsecurity AND NOT EXISTS (
          SELECT FROM information_schema.role_table_grants g WHERE g.table_schema='public'
          AND g.table_name=c.relname AND grantee IN ('anon','authenticated'))
        FROM pg_class c WHERE relnamespace='public'::regnamespace AND relkind='r'
        AND relname=ANY(%s)""", (tables,)).fetchall())
    print("RLS & grants", state)
    counts = {t: db.execute(sql.SQL("SELECT count(*) FROM public.{}").format(sql.Identifier(t))).fetchone()[0]
              for t in BASE if t in state}
    print(counts)
    if counts != BASE:
        return False
    info = db.execute("""SELECT
        count(*) FILTER (WHERE confidentiality='confidential_mgmt_hr'),
        count(*) FILTER (WHERE chunk_type='statute_article' AND is_citeable),
        count(*) FILTER (WHERE chunk_type='guidance_note' AND NOT is_citeable),
        count(embedding),
        (SELECT array_agg(emp_id) FROM public.employees WHERE confidential_salary_access),
        (SELECT count(*) FROM pg_constraint WHERE connamespace='public'::regnamespace
         AND conname IN ('employees_rating_check','leave_balances_days_check',
                         'kb_chunks_doc_order_key','kb_chunks_citeable_check'))
        FROM public.kb_chunks""").fetchone()
    print("confidential/statute/guidance/vectors/access/001", info)
    return info == (8, 90, 11, 348, ["EMP-0004"], 4) and state == dict.fromkeys(tables, True)


if __name__ == "__main__":
    try:
        with psycopg.connect(ENV["SUPABASE_DB_URL"], connect_timeout=12) as db:
            db.read_only = True
            sys.exit(0 if check(db, "--full" in sys.argv) else 1)
    except psycopg.Error as exc:
        sys.exit(f"PostgreSQL {type(exc).__name__} {exc.sqlstate}")
