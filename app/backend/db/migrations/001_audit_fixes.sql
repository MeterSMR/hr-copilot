-- 已有库分两段执行，每段单独提交。新库直接使用 schema.sql。
-- 第一段提交后，执行 python -u app/backend/scripts/ingest_supabase.py --metadata-only
-- 从 data/mock/ 恢复原始精度。自检通过后再执行第二段。

REVOKE ALL ON TABLE public.kb_documents, public.kb_chunks, public.org_departments,
    public.employees, public.leave_balances FROM anon, authenticated;
ALTER TABLE public.kb_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kb_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_balances ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.org_departments
    ADD COLUMN IF NOT EXISTS is_synthetic BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.employees
    ALTER COLUMN total_work_years TYPE NUMERIC(5,2),
    ADD COLUMN IF NOT EXISTS is_synthetic BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.leave_balances
    ALTER COLUMN annual_leave_entitlement_days TYPE NUMERIC(5,1),
    ALTER COLUMN annual_leave_used_days TYPE NUMERIC(5,1),
    ALTER COLUMN annual_leave_remaining_days TYPE NUMERIC(5,1),
    ADD COLUMN IF NOT EXISTS is_synthetic BOOLEAN NOT NULL DEFAULT TRUE;

-- PHASE 2: AFTER METADATA RESTORE
ALTER TABLE public.leave_balances
    ADD CONSTRAINT leave_balances_days_check CHECK (
        annual_leave_entitlement_days >= 0 AND annual_leave_used_days >= 0
        AND annual_leave_remaining_days >= 0
        AND annual_leave_used_days + annual_leave_remaining_days = annual_leave_entitlement_days
    );
ALTER TABLE public.employees
    ADD CONSTRAINT employees_rating_check CHECK (
        last_performance_rating IS NULL OR last_performance_rating IN ('A', 'B', 'C', 'D', 'N')
    );
ALTER TABLE public.kb_chunks
    ALTER COLUMN embedding SET NOT NULL,
    ADD CONSTRAINT kb_chunks_doc_order_key UNIQUE (doc_id, version, chunk_order),
    ADD CONSTRAINT kb_chunks_citeable_check CHECK (
        (chunk_type <> 'guidance_note' OR is_citeable = FALSE)
        AND (chunk_type <> 'statute_article' OR is_citeable = TRUE)
    );
