import sys

import psycopg

from app.backend.core.config import ENV, ROOT
from .check_supabase import check

if __name__ == "__main__":
    try:
        with psycopg.connect(ENV["SUPABASE_DB_URL"], connect_timeout=12) as db:
            if not check(db):
                sys.exit("基础表检查未通过")
            db.execute("SET LOCAL lock_timeout='5s'")
            db.execute((ROOT / "app/backend/db/migrations/002_runtime_tables.sql").read_text("utf8"))
            if not check(db, True):
                sys.exit("迁移检查未通过")
    except psycopg.Error as exc:
        sys.exit(f"PostgreSQL {type(exc).__name__} {exc.sqlstate}")
