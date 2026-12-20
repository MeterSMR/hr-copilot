CREATE TABLE public.kb_publish_logs (
    publish_id text primary key,
    action_type text NOT NULL CHECK (action_type IN ('publish', 'rollback')),
    doc_id text NOT NULL,
    from_version text,
    to_version text NOT NULL,
    compliance_warnings jsonb NOT NULL,
    eval_preview_summary jsonb NOT NULL,
    force_override boolean NOT NULL,
    override_reason text,
    operator text NOT NULL,
    published_at timestamptz NOT NULL,
    foreign key (doc_id, from_version) references public.kb_documents(doc_id, version),
    foreign key (doc_id, to_version) references public.kb_documents(doc_id, version)
);
REVOKE ALL ON TABLE public.kb_publish_logs FROM anon, authenticated;
ALTER TABLE public.kb_publish_logs ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.sessions (
    session_id text primary key,
    emp_id_hash text,
    emp_id_demo text references public.employees(emp_id),
    actor_role text NOT NULL CHECK (actor_role IN ('employee', 'hrbp', 'hr_director')),
    is_synthetic boolean NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
);
REVOKE ALL ON TABLE public.sessions FROM anon, authenticated;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.messages (
    message_id text primary key,
    session_id text NOT NULL references public.sessions,
    sender text NOT NULL CHECK (sender IN ('user', 'assistant', 'hrbp')),
    content_masked text NOT NULL,
    profile_snapshot jsonb,
    citations jsonb,
    internal_confidence text CHECK (internal_confidence IN ('green', 'yellow', 'red')),
    red_subtype text CHECK (red_subtype IN ('sensitive_1_7', 'sensitive_8', 'policy_conflict', 'no_evidence', 's6_failed', 'system_error')),
    show_handoff_card boolean NOT NULL,
    clarification_options jsonb,
    version_snapshot jsonb,
    trace_id text,
    created_at timestamptz NOT NULL
);
REVOKE ALL ON TABLE public.messages FROM anon, authenticated;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.traces (
    trace_id text primary key,
    session_id text NOT NULL references public.sessions,
    message_id text NOT NULL references public.messages deferrable initially deferred,
    route_category text NOT NULL CHECK (route_category IN ('A', 'B', 'C', 'D', 'E', 'F', 'out_of_scope')),
    execution_path text NOT NULL CHECK (execution_path IN ('short_circuit', 'standard_rag', 'controlled_agent')),
    internal_confidence text NOT NULL CHECK (internal_confidence IN ('green', 'yellow', 'red')),
    clarification_round integer NOT NULL check (clarification_round between 0 and 2),
    s6_passed boolean NOT NULL,
    s6_retried boolean NOT NULL,
    tool_call_count integer NOT NULL,
    total_tokens integer NOT NULL,
    first_token_ms integer,
    total_latency_ms integer NOT NULL,
    estimated_cost_cny double precision NOT NULL,
    version_snapshot jsonb NOT NULL,
    created_at timestamptz NOT NULL
);
REVOKE ALL ON TABLE public.traces FROM anon, authenticated;
ALTER TABLE public.traces ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.trace_steps (
    step_id text primary key,
    trace_id text NOT NULL references public.traces,
    step_order integer NOT NULL,
    stage text NOT NULL CHECK (stage IN ('S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7')),
    step_type text NOT NULL CHECK (step_type IN ('safety_check', 'route', 'rewrite_filter', 'retrieve', 'rerank', 'tool_call', 'clarify', 'generate', 'verify', 'finalize')),
    input_summary jsonb NOT NULL,
    output_summary jsonb NOT NULL,
    tool_name text,
    latency_ms integer NOT NULL,
    tokens_used integer NOT NULL,
    status text NOT NULL CHECK (status IN ('ok', 'retried', 'blocked', 'failed'))
);
REVOKE ALL ON TABLE public.trace_steps FROM anon, authenticated;
ALTER TABLE public.trace_steps ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.system_error_logs (
    error_id text primary key,
    trace_id text NOT NULL references public.traces,
    error_type text NOT NULL CHECK (error_type IN ('s6_verify_failed', 'retrieval_error', 'llm_error', 'tool_error', 'web_search_timeout', 'security_event')),
    detail text NOT NULL,
    retried boolean NOT NULL,
    created_at timestamptz NOT NULL
);
REVOKE ALL ON TABLE public.system_error_logs FROM anon, authenticated;
ALTER TABLE public.system_error_logs ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.gap_clusters (
    cluster_id text primary key,
    topic text NOT NULL,
    source_types jsonb NOT NULL check (jsonb_typeof(source_types)='array' and source_types <@ '["unhelpful_feedback","no_evidence","normal_handoff","clarify_exhausted"]'::jsonb),
    occurrence_count integer NOT NULL,
    sample_questions jsonb NOT NULL,
    sample_trace_ids jsonb NOT NULL,
    suggested_action text NOT NULL CHECK (suggested_action IN ('add_clause', 'clarify_text', 'fix_conflict')),
    status text NOT NULL CHECK (status IN ('pending', 'adopted', 'ignored')),
    linked_doc_id text,
    added_val_case_ids jsonb NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
);
REVOKE ALL ON TABLE public.gap_clusters FROM anon, authenticated;
ALTER TABLE public.gap_clusters ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.handoff_tickets (
    ticket_id text primary key,
    session_id text NOT NULL references public.sessions,
    message_id text NOT NULL references public.messages,
    trace_id text NOT NULL references public.traces,
    ticket_type text NOT NULL CHECK (ticket_type IN ('normal', 'policy_conflict', 'no_evidence', 'sensitive_1_7', 'sensitive_8')),
    confirmed_by_user boolean NOT NULL check (confirmed_by_user),
    question_summary text NOT NULL,
    conversation_excerpt jsonb NOT NULL,
    profile_summary jsonb NOT NULL,
    retrieved_clauses jsonb NOT NULL check (ticket_type not in ('sensitive_1_7','sensitive_8') or retrieved_clauses='[]'::jsonb),
    status text NOT NULL CHECK (status IN ('pending', 'replied', 'linked_to_fix')),
    hrbp_reply text,
    replied_by text,
    replied_at timestamptz,
    linked_gap_id text references public.gap_clusters,
    created_at timestamptz NOT NULL
);
REVOKE ALL ON TABLE public.handoff_tickets FROM anon, authenticated;
ALTER TABLE public.handoff_tickets ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.feedback (
    feedback_id text primary key,
    message_id text NOT NULL references public.messages,
    trace_id text NOT NULL references public.traces,
    rating text NOT NULL CHECK (rating IN ('helpful', 'unhelpful')),
    reason text CHECK (reason IN ('wrong_answer', 'off_topic', 'bad_citation', 'other')),
    created_at timestamptz NOT NULL
);
REVOKE ALL ON TABLE public.feedback FROM anon, authenticated;
ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.conflict_findings (
    finding_id text primary key,
    scan_batch_id text NOT NULL,
    scan_scope text NOT NULL CHECK (scan_scope IN ('single_doc', 'full_kb')),
    conflict_type text NOT NULL CHECK (conflict_type IN ('internal_contradiction', 'below_statutory', 'legacy_residual')),
    involved_clauses jsonb NOT NULL,
    risk_level text NOT NULL CHECK (risk_level IN ('high', 'medium')),
    description text NOT NULL,
    status text NOT NULL CHECK (status IN ('open', 'fixed', 'ignored')),
    benchmark_target_id text,
    created_at timestamptz NOT NULL
);
REVOKE ALL ON TABLE public.conflict_findings FROM anon, authenticated;
ALTER TABLE public.conflict_findings ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.messages ADD FOREIGN KEY (trace_id) REFERENCES public.traces
    DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX idx_kb_publish_logs_doc_id ON public.kb_publish_logs (doc_id, published_at);
CREATE INDEX idx_sessions_emp_id_hash ON public.sessions (emp_id_hash, updated_at);
CREATE INDEX idx_messages_session_id ON public.messages (session_id, created_at);
CREATE INDEX idx_messages_trace_id ON public.messages (trace_id);
CREATE INDEX idx_traces_session_id ON public.traces (session_id, created_at);
CREATE INDEX idx_traces_message_id ON public.traces (message_id);
CREATE INDEX idx_trace_steps_trace_id ON public.trace_steps (trace_id, step_order);
CREATE INDEX idx_system_error_logs_trace_id ON public.system_error_logs (trace_id);
CREATE INDEX idx_handoff_tickets_status ON public.handoff_tickets (status, created_at);
CREATE INDEX idx_handoff_tickets_trace_id ON public.handoff_tickets (trace_id);
CREATE INDEX idx_feedback_message_id ON public.feedback (message_id);
CREATE INDEX idx_gap_clusters_status ON public.gap_clusters (status, updated_at);
CREATE INDEX idx_conflict_findings_scan_batch_id ON public.conflict_findings (scan_batch_id, status);
