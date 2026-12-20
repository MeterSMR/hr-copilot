import json
from functools import cache
from time import perf_counter

import psycopg
from psycopg.rows import dict_row

from app.backend.core.ark import call
from app.backend.core.config import ENV, data, source


@cache
def context():
    manifest = data("policies/manifest.json")
    docs = manifest["documents"] + manifest["history_documents"]
    texts = [source("policies/" + d["files"]["md"]) for d in docs]
    if len(set(texts)) != 12:
        raise ValueError("制度全文数量不符")
    return "\n\n".join(texts), sorted({d["version"] for d in docs})


def profile(persona_id):
    with psycopg.connect(ENV["SUPABASE_DB_URL"], row_factory=dict_row, connect_timeout=12) as db:
        db.read_only = True
        row = db.execute("""
            SELECT e.emp_id,e.name,e.city,e.job_family,e.employment_type,e.level,
                   e.work_schedule,e.hire_date,e.continuous_work_12m,e.total_work_years,
                   e.monthly_base_salary,e.last_performance_rating,e.confidential_salary_access,
                   b.as_of_date,b.year,b.annual_leave_eligible,b.annual_leave_entitlement_days,
                   b.annual_leave_used_days,b.annual_leave_remaining_days,b.sick_leave_used_days,
                   b.parent_meeting_used_count,b.home_visit_travel_used_days
            FROM public.employees e JOIN public.leave_balances b USING (emp_id)
            WHERE e.emp_id=%s AND b.year=2026""", (persona_id,)).fetchone()
    if not row:
        raise ValueError("未找到对应档案与台账")
    return row


def answer(persona_id, question, prompt="V0_direct_v0.2"):
    if prompt not in ("V0_direct_v0.1", "V0_direct_v0.2"):
        raise ValueError("未知 V0 提示词")
    start = perf_counter()
    policies, versions = context()
    row = profile(persona_id)
    summary = json.dumps(row, default=str, ensure_ascii=False)
    result = call(prompt, f"{policies}\n\n员工档案及假期摘要：{summary}\n问题：{question}",
                  versions=versions, start=start)
    result["version_snapshot"]["prompt_version"] = prompt + ".md"
    result["profile_snapshot"] = json.loads(summary)
    result["confidential_salary_access"] = row["confidential_salary_access"]
    return result
