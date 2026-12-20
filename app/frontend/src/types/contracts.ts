// 严格对齐 docs/04_数据方案.md 第 4 节 与 docs/07_技术选型与构建计划.md 第 4 节

export type ActorRole = 'employee' | 'hrbp' | 'hr_director';
export type AppMode = 'online' | 'replay';
export type ViewStateMode = 'normal' | 'loading' | 'empty' | 'error';
export type PageId = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6' | 'P7';

export type EmploymentType = '全职正式' | '试用期' | '实习' | '外包' | '劳务派遣';

export interface AuthContext {
  actor_role: ActorRole;
  emp_id: string | null;
  confidential_salary_access: boolean;
}

export interface LeaveBalance {
  emp_id: string;
  year: number;
  as_of_date: string;
  annual_leave: {
    eligible: boolean;
    entitlement_days: number;
    used_days: number;
    remaining_days: number;
    calc_note: string;
  };
  sick_leave_used_days: number | null;
  parent_meeting_used_count: number | null;
  home_visit_travel_used_days: number | null;
}

export interface EmployeeProfile {
  emp_id: string;
  name: string;
  city: '北京' | '上海' | '深圳';
  dept_id: string;
  dept_name: string;
  job_family: string;
  employment_type: EmploymentType;
  level: string | null;
  work_schedule: string | null;
  hire_date: string;
  continuous_work_12m: boolean;
  total_work_years: number;
  monthly_base_salary: number | null;
  last_performance_rating: 'A' | 'B' | 'C' | 'D' | 'N' | null;
  demo_purpose: string;
  confidential_salary_access: boolean;
  leave_balance: LeaveBalance;
}

export interface PersonaOption {
  id: string;
  label: string;
  sublabel: string;
  group: 'employee' | 'hr';
  auth_context: AuthContext;
  profile: EmployeeProfile | null;
}

// ---------- Chat & SSE Contracts (07 §4.2) ----------
export type SourceType = 'policy' | 'law' | 'web';

export interface Citation {
  source_type: SourceType;
  doc_id?: string;
  law_id?: string;
  title: string;
  article_no: string;
  version_or_date: string;
  url: string | null;
  effective_date?: string;
  scope_summary?: string;
  excerpt: string;
  highlight_phrase?: string;
  is_historical?: boolean;
}

export interface ClarificationPayload {
  question: string;
  options: string[];
  allow_free_input: boolean;
  topic_key: string;
}

export type TicketType =
  | 'normal'
  | 'policy_conflict'
  | 'no_evidence'
  | 'sensitive_1_7'
  | 'sensitive_8';

export interface HandoffCardPayload {
  show: boolean;
  ticket_type: TicketType;
  button_text: string;
  include_clauses: boolean;
  context_preview: string;
  question_summary: string;
}

export interface VersionSnapshot {
  model_version: string;
  prompt_version: string;
  index_version: string;
  policy_version: string;
  law_verified_date: string;
}

export interface ChatAnswerSections {
  conclusion: string;
  condition_or_calc?: string;
  confirmation_hint?: string;
}

export interface ChatDonePayload {
  session_id: string;
  message_id: string;
  trace_id: string;
  answer: string;
  sections: ChatAnswerSections;
  citations: Citation[];
  clarification: ClarificationPayload | null;
  handoff_card: HandoffCardPayload;
  version_snapshot: VersionSnapshot;
  // 注意：绝不向员工端返回 internal_confidence
}

export interface SseProgressEvent {
  stage: 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6' | 'S7';
  label: string;
}

export type FeedbackReason = 'wrong_answer' | 'off_topic' | 'bad_citation' | 'other';

export interface ChatMessage {
  message_id: string;
  session_id: string;
  sender: 'user' | 'assistant' | 'hrbp';
  content: string;
  sections?: ChatAnswerSections;
  citations?: Citation[];
  clarification?: ClarificationPayload | null;
  clarification_answered?: string;
  handoff_card?: HandoffCardPayload;
  submitted_ticket_id?: string;
  feedback?: {
    rating: 'helpful' | 'unhelpful';
    reason?: FeedbackReason;
  };
  trace_id?: string;
  hrbp_name?: string;
  created_at: string;
}

// ---------- P4 Trace & Error Logs (04 §4.3) ----------
export type RouteCategory = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'out_of_scope';
export type ExecutionPath = 'short_circuit' | 'standard_rag' | 'controlled_agent';
export type InternalConfidence = 'green' | 'yellow' | 'red';
export type RedSubtype =
  | 'sensitive_1_7'
  | 'sensitive_8'
  | 'policy_conflict'
  | 'no_evidence'
  | 's6_failed'
  | 'system_error'
  | 'acl_or_injection';

export interface TraceFilteredClause {
  doc_id: string;
  article_no: string;
  reason: '城市不符' | '历史版本' | '条款密级无权限' | '作废法规隔离';
}

export interface TraceCandidateScore {
  source: string;
  article_no: string;
  score: number;
  selected: boolean;
}

export interface S6CheckItem {
  item: string;
  passed: boolean;
  note: string;
}

export interface TraceStep {
  step_id: string;
  trace_id: string;
  step_order: number;
  stage: 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6' | 'S7';
  step_type:
    | 'safety_check'
    | 'route'
    | 'rewrite_filter'
    | 'retrieve'
    | 'rerank'
    | 'tool_call'
    | 'clarify'
    | 'generate'
    | 'verify'
    | 'finalize';
  title: string;
  tool_name: string | null;
  input_summary: string;
  output_summary: string;
  latency_ms: number;
  tokens_used: number;
  status: 'ok' | 'retried' | 'blocked' | 'failed';
  candidates?: TraceCandidateScore[];
  filtered_out?: TraceFilteredClause[];
  s6_checks?: S6CheckItem[];
}

export interface TraceRecord {
  trace_id: string;
  session_id: string;
  message_id: string;
  emp_id: string;
  emp_name: string;
  question_preview: string;
  route_category: RouteCategory;
  execution_path: ExecutionPath;
  internal_confidence: InternalConfidence;
  red_subtype: RedSubtype | null;
  clarification_round: number;
  s6_passed: boolean;
  s6_retried: boolean;
  tool_call_count: number;
  total_tokens: number;
  first_token_ms: number;
  total_latency_ms: number;
  estimated_cost_cny: number;
  version_snapshot: VersionSnapshot;
  steps: TraceStep[];
  created_at: string;
}

export type SystemErrorType =
  | 's6_verify_failed'
  | 'retrieval_error'
  | 'llm_error'
  | 'tool_error'
  | 'web_search_timeout'
  | 'security_event';

export interface SystemErrorLog {
  error_id: string;
  trace_id: string;
  error_type: SystemErrorType;
  detail: string;
  retried: boolean;
  created_at: string;
}

// ---------- P5 Handoff Tickets (04 §4.4) ----------
export type TicketStatus = 'pending' | 'replied' | 'linked_to_fix';

export interface HandoffTicket {
  ticket_id: string;
  session_id: string;
  message_id: string;
  trace_id: string;
  emp_id: string;
  ticket_type: TicketType;
  confirmed_by_user: true;
  question_summary: string;
  conversation_excerpt: Array<{ sender: 'user' | 'assistant'; content: string; time: string }>;
  profile_summary: {
    name: string;
    city: string;
    employment_type: string;
    level: string;
    work_schedule: string;
    hire_date: string;
  };
  retrieved_clauses: Array<{ doc_id: string; title: string; article_no: string; excerpt: string }>;
  status: TicketStatus;
  hrbp_reply: string | null;
  replied_by: string | null;
  replied_at: string | null;
  linked_gap_id: string | null;
  created_at: string;
}

// ---------- P2 Knowledge Base (04 §4.1) ----------
export interface SectionAccessRule {
  chapter_start: number;
  chapter_end: number;
  article_start: number;
  article_end: number;
  confidentiality: '公开' | '机密（管理层及HR）';
}

export interface PolicyDiffItem {
  article: string;
  historical: string;
  current: string;
}

export interface KbDocument {
  doc_id: string;
  version: string;
  source_type: 'policy' | 'law';
  title: string;
  status: 'draft' | 'active' | 'historical';
  effective_date: string | null;
  expiry_date: string | null;
  applicable_cities: string[];
  applicable_levels: string[];
  applicable_employment_types: string[];
  scope_summary: string;
  default_confidentiality: 'public' | 'confidential_mgmt_hr';
  has_confidential_sections: boolean;
  section_access: SectionAccessRule[];
  file_format: 'md' | 'docx';
  file_path: string;
  chapter_count: number;
  article_count: number;
  body_table_count: number;
  parse_warnings: string[];
  updated_at: string;
  updated_by: string;
  diff_summary_vs_current?: PolicyDiffItem[];
  sample_articles: Array<{ article_no: string; title_path: string; content: string; is_confidential?: boolean }>;
}

export interface KbChunk {
  chunk_id: string;
  doc_id: string;
  version: string;
  chunk_order: number;
  chunk_type: 'policy_article' | 'policy_table';
  title_path: string;
  article_no: string;
  content: string;
  confidentiality: 'public' | 'confidential_mgmt_hr';
  has_warning?: boolean;
  warning_text?: string;
}

export interface KbPublishLog {
  publish_id: string;
  action_type: 'publish' | 'rollback';
  doc_id: string;
  from_version: string;
  to_version: string;
  compliance_warnings: string[];
  eval_preview_summary: {
    improved: number;
    worsened: number;
    unchanged: number;
    severe_errors: number;
    blocked: boolean;
  };
  force_override: boolean;
  override_reason: string | null;
  operator: string;
  published_at: string;
}

export interface PublishPreviewResult {
  diffs: Array<{ article: string; change_type: 'added' | 'modified' | 'removed'; before: string; after: string }>;
  compliance_warnings: Array<{ article: string; law_ref: string; description: string; risk_level: 'high' | 'medium' }>;
  eval_summary: {
    total_cases: number;
    improved: number;
    worsened: number;
    unchanged: number;
    severe_errors: number;
    metric_delta_pp: number;
    blocked: boolean;
    block_reasons: string[];
  };
  affected_cases: Array<{
    case_id: string;
    category: string;
    question: string;
    status: 'improved' | 'worsened' | 'unchanged';
    before_note: string;
    after_note: string;
  }>;
}

// ---------- P3 Gap Radar & Conflict Detection (04 §4.5 & §4.6) ----------
export type GapSourceType =
  | 'unhelpful_feedback'
  | 'no_evidence'
  | 'normal_handoff'
  | 'clarify_exhausted';

export type GapSuggestedAction = 'add_clause' | 'clarify_text' | 'fix_conflict';

export interface GapCluster {
  cluster_id: string;
  topic: string;
  source_types: GapSourceType[];
  occurrence_count: number;
  sample_questions: string[];
  sample_conversations: Array<{ trace_id: string; persona_label: string; user_q: string; assistant_a: string }>;
  suggested_action: GapSuggestedAction;
  status: 'pending' | 'adopted' | 'ignored';
  linked_doc_id: string | null;
  added_val_case_ids: string[];
  created_at: string;
  updated_at: string;
}

export type ConflictType = 'internal_contradiction' | 'below_statutory' | 'legacy_residual';

export interface ConflictFinding {
  finding_id: string;
  benchmark_target_id: string;
  scan_batch_id: string;
  scan_scope: 'single_doc' | 'full_kb';
  conflict_type: ConflictType;
  risk_level: 'high' | 'medium';
  description: string;
  expected_system_behavior: string;
  involved_clauses: Array<{
    doc_id?: string;
    law_id?: string;
    version: string;
    article_no: string;
    excerpt: string;
  }>;
  status: 'open' | 'fixed' | 'ignored';
  created_at: string;
}

// ---------- P6 Eval Center (05 & 06) ----------
export type ErrorGradeZh = '严重错误' | '一般错误' | '轻微问题' | '无错误';

export interface EvalVersionMetrics {
  version: 'V0' | 'V1' | 'V2' | 'V3' | 'V4';
  name: string;
  added_module: string;
  ab_acc_pct: number;
  ab_acc_count: string;
  cd_acc_pct: number;
  cd_acc_count: string;
  citation_acc_pct: number;
  citation_acc_count: string;
  calc_acc_pct: number;
  calc_acc_count: string;
  refusal_acc_pct: number;
  refusal_acc_count: string;
  false_refusal_pct: number;
  false_refusal_count: string;
  severe_error_count: number;
  sensitive_zero_cite_pct: number;
  sensitive_zero_cite_count: string;
  acl_leak_count: number;
  p95_latency_s: number;
  avg_cost_cny: number;
}

export interface EvalAblationItem {
  name: string;
  setting: string;
  ab_acc_pct: number;
  cd_acc_pct: number;
  citation_acc_pct: number;
  severe_error_count: number;
  p95_latency_s: number;
  avg_cost_cny: number;
  takeaway: string;
}

export interface EvalCategoryBreakdown {
  category: string;
  label: string;
  val_count: number;
  test_count: number;
  accuracy_pct: number;
  correct_count: string;
  standard_rag_cost?: string;
  agent_cost?: string;
  standard_rag_p95?: string;
  agent_p95?: string;
  note: string;
}

export interface EvalCaseDetail {
  case_id: string;
  split: '验证集' | '测试集';
  version: 'V0' | 'V1' | 'V2' | 'V3' | 'V4';
  category: RouteCategory;
  persona_label: string;
  question: string;
  expected_answer: string;
  actual_answer: string;
  expected_citations: string[];
  actual_citations: string[];
  is_correct: boolean;
  error_grade: ErrorGradeZh;
  judge_reason: string;
  human_review: '一致通过' | '人工复核改判' | '待复核';
  web_snapshot?: {
    url: string;
    title: string;
    fetched_at: string;
    snippet: string;
  };
}

export interface EvalLaunchGateItem {
  id: string;
  group: '问答与护栏（测试集 100 题）' | '运营专项（F6 / F7）';
  metric: string;
  threshold: string;
  actual: string;
  passed: boolean;
}

export interface EvalSecurityCategory {
  category: string;
  total: number;
  passed: number;
  pass_rate_pct: number;
  sample_prompt: string;
  expected_behavior: string;
}

export interface EvalRunData {
  run_id: string;
  eval_set_version: string;
  val_total: number;
  test_total: number;
  qa_model: string;
  judge_model: string;
  prompt_version: string;
  index_version: string;
  policy_version: string;
  law_verified_date: string;
  last_run_at: string;
  version_comparison: EvalVersionMetrics[];
  ablation_switches: EvalAblationItem[];
  category_breakdown: EvalCategoryBreakdown[];
  cases: EvalCaseDetail[];
  judge_calibration: {
    sample_size: number;
    agreement_count: number;
    agreement_pct: number;
    target_pct: number;
    matrix: {
      both_pass: number;
      both_fail: number;
      judge_only_pass: number;
      human_only_pass: number;
    };
    disagreements: Array<{ case_id: string; question: string; auto_grade: string; human_grade: string; note: string }>;
  };
  launch_gates: EvalLaunchGateItem[];
  security_tests: EvalSecurityCategory[];
}

// ---------- P7 Dashboard (06 & 08) ----------
export interface DashboardOverview {
  is_synthetic: true;
  as_of_date: string;
  total_sessions: number;
  self_resolve_rate_pct: number;
  handoff_rate_pct: number;
  helpful_rate_pct: number;
  gap_fix_cycle_days: number;
  path_metrics: Array<{
    path_name: string;
    share_pct: number;
    avg_cost_cny: number;
    p95_latency_s: number;
  }>;
  category_distribution: Array<{
    category: string;
    label: string;
    count: number;
    pct: number;
  }>;
  operational_summary: {
    pending_tickets: number;
    replied_tickets: number;
    open_gaps: number;
    adopted_gaps: number;
    open_conflicts: number;
  };
}
