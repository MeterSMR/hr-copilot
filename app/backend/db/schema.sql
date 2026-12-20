-- HR Copilot Supabase (PostgreSQL + pgvector) 建表脚本
-- 对齐 docs/04_数据方案.md（知识库 + 模拟组织/员工/假期台账）
-- 占位符 __EMBEDDING_DIM__ 由入库脚本按实测向量维度自动替换（默认 1024 或 2048）

CREATE EXTENSION IF NOT EXISTS vector;

-- ============================================================
-- 1. 知识库文档主表（kb_documents）
-- ============================================================
CREATE TABLE IF NOT EXISTS kb_documents (
    doc_id TEXT NOT NULL,
    version TEXT NOT NULL,
    source_type TEXT NOT NULL CHECK (source_type IN ('policy', 'law')),
    title TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft', 'active', 'historical')),
    effective_date DATE,
    expiry_date DATE,
    applicable_cities JSONB NOT NULL DEFAULT '[]'::jsonb,
    applicable_levels JSONB NOT NULL DEFAULT '[]'::jsonb,
    applicable_employment_types JSONB NOT NULL DEFAULT '[]'::jsonb,
    default_confidentiality TEXT NOT NULL CHECK (default_confidentiality IN ('public', 'confidential_mgmt_hr')),
    section_access JSONB NOT NULL DEFAULT '[]'::jsonb,
    file_format TEXT NOT NULL DEFAULT 'md',
    file_path TEXT NOT NULL,
    parse_warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by TEXT NOT NULL DEFAULT 'system_seed',
    PRIMARY KEY (doc_id, version)
);

-- ============================================================
-- 2. 检索切分块表（kb_chunks）
-- ============================================================
CREATE TABLE IF NOT EXISTS kb_chunks (
    chunk_id TEXT PRIMARY KEY,
    doc_id TEXT NOT NULL,
    version TEXT NOT NULL,
    source_type TEXT NOT NULL CHECK (source_type IN ('policy', 'law')),
    doc_status TEXT NOT NULL CHECK (doc_status IN ('draft', 'active', 'historical')),
    chunk_order INT NOT NULL,
    chunk_type TEXT NOT NULL CHECK (chunk_type IN ('policy_article', 'policy_table', 'statute_article', 'guidance_note')),
    title_path TEXT NOT NULL,
    article_no TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL,
    confidentiality TEXT NOT NULL CHECK (confidentiality IN ('public', 'confidential_mgmt_hr')),
    referenced_articles JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_citeable BOOLEAN NOT NULL DEFAULT TRUE,
    applicable_cities JSONB NOT NULL DEFAULT '[]'::jsonb,
    applicable_levels JSONB NOT NULL DEFAULT '[]'::jsonb,
    applicable_employment_types JSONB NOT NULL DEFAULT '[]'::jsonb,
    embedding vector(__EMBEDDING_DIM__) NOT NULL,
    embedding_model TEXT NOT NULL DEFAULT 'doubao-embedding-vision-251215',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (doc_id, version) REFERENCES kb_documents(doc_id, version) ON DELETE CASCADE,
    CONSTRAINT kb_chunks_doc_order_key UNIQUE (doc_id, version, chunk_order),
    CONSTRAINT kb_chunks_citeable_check CHECK (
        (chunk_type <> 'guidance_note' OR is_citeable = FALSE)
        AND (chunk_type <> 'statute_article' OR is_citeable = TRUE)
    )
);

CREATE INDEX IF NOT EXISTS idx_kb_chunks_doc_ver ON kb_chunks (doc_id, version);
CREATE INDEX IF NOT EXISTS idx_kb_chunks_filter ON kb_chunks (source_type, doc_status, confidentiality, chunk_type);
CREATE INDEX IF NOT EXISTS idx_kb_chunks_cities_gin ON kb_chunks USING GIN (applicable_cities);
CREATE INDEX IF NOT EXISTS idx_kb_chunks_emp_types_gin ON kb_chunks USING GIN (applicable_employment_types);

-- 向量索引占位（<=2000 维用 vector_cosine_ops，>2000 维自动改用 halfvec_cosine_ops）
__VECTOR_INDEX_SQL__

-- ============================================================
-- 3. 模拟组织、员工与假期台账（data/mock/）
-- ============================================================
CREATE TABLE IF NOT EXISTS org_departments (
    dept_id TEXT PRIMARY KEY,
    dept_name TEXT NOT NULL,
    job_family TEXT NOT NULL,
    cities JSONB NOT NULL DEFAULT '[]'::jsonb,
    as_of_date DATE NOT NULL DEFAULT '2026-12-01',
    is_synthetic BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS employees (
    emp_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    dept_id TEXT NOT NULL REFERENCES org_departments(dept_id),
    job_family TEXT NOT NULL,
    employment_type TEXT NOT NULL,
    level TEXT,
    work_schedule TEXT,
    hire_date DATE NOT NULL,
    continuous_work_12m BOOLEAN NOT NULL DEFAULT FALSE,
    total_work_years NUMERIC(5, 2) NOT NULL DEFAULT 0.0,
    monthly_base_salary NUMERIC(12, 2),
    last_performance_rating TEXT,
    confidential_salary_access BOOLEAN NOT NULL DEFAULT FALSE,
    is_demo_persona BOOLEAN NOT NULL DEFAULT FALSE,
    demo_purpose TEXT,
    as_of_date DATE NOT NULL DEFAULT '2026-12-01',
    is_synthetic BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT employees_rating_check CHECK (
        last_performance_rating IS NULL OR last_performance_rating IN ('A', 'B', 'C', 'D', 'N')
    )
);

CREATE INDEX IF NOT EXISTS idx_employees_demo ON employees (is_demo_persona);
CREATE INDEX IF NOT EXISTS idx_employees_city_type ON employees (city, employment_type);

CREATE TABLE IF NOT EXISTS leave_balances (
    emp_id TEXT NOT NULL REFERENCES employees(emp_id) ON DELETE CASCADE,
    year INT NOT NULL,
    as_of_date DATE NOT NULL DEFAULT '2026-12-01',
    annual_leave_eligible BOOLEAN NOT NULL DEFAULT FALSE,
    annual_leave_entitlement_days NUMERIC(5,1) NOT NULL DEFAULT 0,
    annual_leave_used_days NUMERIC(5,1) NOT NULL DEFAULT 0,
    annual_leave_remaining_days NUMERIC(5,1) NOT NULL DEFAULT 0,
    annual_leave_calc_note TEXT,
    sick_leave_used_days INT,
    parent_meeting_used_count INT,
    home_visit_travel_used_days INT,
    is_synthetic BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (emp_id, year),
    CONSTRAINT leave_balances_days_check CHECK (
        annual_leave_entitlement_days >= 0 AND annual_leave_used_days >= 0
        AND annual_leave_remaining_days >= 0
        AND annual_leave_used_days + annual_leave_remaining_days = annual_leave_entitlement_days
    )
);

REVOKE ALL ON TABLE kb_documents, kb_chunks, org_departments, employees, leave_balances
    FROM anon, authenticated;
ALTER TABLE kb_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE kb_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE leave_balances ENABLE ROW LEVEL SECURITY;
