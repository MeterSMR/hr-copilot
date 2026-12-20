import {
  AppMode,
  AuthContext,
  ChatDonePayload,
  ChatMessage,
  ConflictFinding,
  ConflictType,
  DashboardOverview,
  EmployeeProfile,
  EvalRunData,
  FeedbackReason,
  GapCluster,
  HandoffTicket,
  KbChunk,
  KbDocument,
  KbPublishLog,
  PersonaOption,
  PublishPreviewResult,
  SseProgressEvent,
  SystemErrorLog,
  TicketType,
  TraceRecord,
} from '../types/contracts';
import { PERSONA_OPTIONS, DEMO_EMPLOYEES } from './mockData/personas';
import { INITIAL_KB_DOCUMENTS, INITIAL_PUBLISH_LOGS, DEMO_DRAFT_PET_LEAVE_MD } from './mockData/policies';
import { INITIAL_CONFLICTS } from './mockData/conflicts';
import { INITIAL_GAP_CLUSTERS, INITIAL_SYSTEM_ERRORS, INITIAL_TICKETS } from './mockData/ticketsAndGaps';
import { INITIAL_EVAL_DATA } from './mockData/evalData';
import { INITIAL_DASHBOARD_DATA } from './mockData/dashboardData';
import { resolveChatScript, getSuggestedQuestions } from './mockData/chatScripts';

export interface IHrCopilotService {
  getPersonas(): Promise<PersonaOption[]>;
  getSuggestedQuestions(auth: AuthContext, profile: EmployeeProfile | null): string[];
  streamChat(params: {
    sessionId: string;
    question: string;
    clarificationReply?: string;
    clarificationTopicKey?: string;
    auth: AuthContext;
    mode: AppMode;
    onProgress: (ev: SseProgressEvent) => void;
    onToken: (delta: string) => void;
  }): Promise<ChatDonePayload>;
  submitHandoff(params: {
    sessionId: string;
    messageId: string;
    traceId: string;
    empId: string;
    ticketType: TicketType;
    questionSummary: string;
    conversation: ChatMessage[];
    includeClauses: boolean;
  }): Promise<HandoffTicket>;
  submitFeedback(params: {
    messageId: string;
    traceId: string;
    rating: 'helpful' | 'unhelpful';
    reason?: FeedbackReason;
  }): Promise<{ ok: true }>;
  getTickets(): Promise<HandoffTicket[]>;
  replyTicket(ticketId: string, replyText: string, operator: string): Promise<HandoffTicket>;
  linkTicketToGap(ticketId: string, topic?: string): Promise<{ ticket: HandoffTicket; gap: GapCluster }>;
  getDocuments(): Promise<{ documents: KbDocument[]; publishLogs: KbPublishLog[] }>;
  parseUploadedDraft(docId: string, rawText: string, fileName: string): Promise<{ chunks: KbChunk[]; warnings: string[]; rawText: string }>;
  previewPublish(docId: string, chunks: KbChunk[], simulateBlocker: boolean): Promise<PublishPreviewResult>;
  publishDocument(params: {
    docId: string;
    newVersion: string;
    effectiveDate: string;
    applicableCities: string[];
    applicableLevels: string[];
    applicableEmploymentTypes: string[];
    sectionAccess: KbDocument['section_access'];
    preview: PublishPreviewResult;
    forceOverride: boolean;
    overrideReason: string | null;
    operator: string;
    includesPetLeave: boolean;
  }): Promise<KbDocument>;
  rollbackDocument(docId: string, operator: string): Promise<KbDocument>;
  getGaps(): Promise<GapCluster[]>;
  refreshGaps(): Promise<GapCluster[]>;
  updateGapStatus(clusterId: string, status: 'adopted' | 'ignored'): Promise<GapCluster>;
  getConflicts(): Promise<ConflictFinding[]>;
  scanConflicts(): Promise<ConflictFinding[]>;
  updateConflictStatus(findingId: string, status: ConflictFinding['status']): Promise<ConflictFinding>;
  getTraces(auth: AuthContext): Promise<TraceRecord[]>;
  getErrorLogs(auth: AuthContext): Promise<SystemErrorLog[]>;
  getEvalData(): Promise<EvalRunData>;
  triggerEvalRerun(): Promise<EvalRunData>;
  getDashboardOverview(): Promise<DashboardOverview>;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class MockHrCopilotService implements IHrCopilotService {
  private documents: KbDocument[] = structuredClone(INITIAL_KB_DOCUMENTS);
  private publishLogs: KbPublishLog[] = structuredClone(INITIAL_PUBLISH_LOGS);
  private tickets: HandoffTicket[] = structuredClone(INITIAL_TICKETS);
  private gaps: GapCluster[] = structuredClone(INITIAL_GAP_CLUSTERS);
  private conflicts: ConflictFinding[] = structuredClone(INITIAL_CONFLICTS);
  private errorLogs: SystemErrorLog[] = structuredClone(INITIAL_SYSTEM_ERRORS);
  private evalData: EvalRunData = structuredClone(INITIAL_EVAL_DATA);
  private traces: TraceRecord[] = [];
  private petLeavePublished = false;
  private ticketSeq = 2606;
  private traceSeq = 9101;

  constructor() {
    // Seed initial traces matching seed tickets so P4 independent page is rich immediately
    this.seedInitialTraces();
  }

  private seedInitialTraces() {
    const lin = DEMO_EMPLOYEES[0];
    const zhou = DEMO_EMPLOYEES[1];
    const chen = DEMO_EMPLOYEES[2];
    const wu = DEMO_EMPLOYEES[3];

    const seeds = [
      {
        q: '我再请 2 天病假工资怎么算？公司标准比深圳法定低吗？',
        profile: zhou,
        auth: { actor_role: 'employee' as const, emp_id: zhou.emp_id, confidential_salary_access: false },
        traceId: 'TR-9001',
        sessionId: 'sess_seed_01',
        messageId: 'msg_seed_01',
      },
      {
        q: '年度绩效奖金是几月份发？',
        profile: chen,
        auth: { actor_role: 'employee' as const, emp_id: chen.emp_id, confidential_salary_access: false },
        traceId: 'TR-9002',
        sessionId: 'sess_seed_02',
        messageId: 'msg_seed_02',
      },
      {
        q: '公司有没有宠物假？',
        profile: lin,
        auth: { actor_role: 'employee' as const, emp_id: lin.emp_id, confidential_salary_access: false },
        traceId: 'TR-9003',
        sessionId: 'sess_seed_03',
        messageId: 'msg_seed_03',
      },
      {
        q: '公司调薪超过 8% 需要谁审批？年终奖的公司系数预算是怎么核定的？',
        profile: wu,
        auth: { actor_role: 'employee' as const, emp_id: wu.emp_id, confidential_salary_access: true },
        traceId: 'TR-9006',
        sessionId: 'sess_seed_07',
        messageId: 'msg_seed_07',
      },
    ];

    this.traces = seeds.map((s) =>
      resolveChatScript({
        question: s.q,
        auth: s.auth,
        profile: s.profile,
        sessionId: s.sessionId,
        messageId: s.messageId,
        traceId: s.traceId,
        petLeavePublished: false,
      }).trace
    );
  }

  async getPersonas(): Promise<PersonaOption[]> {
    return PERSONA_OPTIONS;
  }

  getSuggestedQuestions(auth: AuthContext, profile: EmployeeProfile | null): string[] {
    return getSuggestedQuestions(auth, profile, this.petLeavePublished);
  }

  async streamChat(params: {
    sessionId: string;
    question: string;
    clarificationReply?: string;
    clarificationTopicKey?: string;
    auth: AuthContext;
    mode: AppMode;
    onProgress: (ev: SseProgressEvent) => void;
    onToken: (delta: string) => void;
  }): Promise<ChatDonePayload> {
    const profile = params.auth.emp_id
      ? DEMO_EMPLOYEES.find((e) => e.emp_id === params.auth.emp_id) ?? null
      : null;

    const messageId = `msg_${Date.now()}`;
    const traceId = `TR-${this.traceSeq++}`;

    const resolved = resolveChatScript({
      question: params.question,
      clarificationReply: params.clarificationReply,
      clarificationTopicKey: params.clarificationTopicKey,
      auth: params.auth,
      profile,
      sessionId: params.sessionId,
      messageId,
      traceId,
      petLeavePublished: this.petLeavePublished,
    });

    const stepDelay = params.mode === 'replay' ? 160 : 280;
    for (const prog of resolved.progressSteps) {
      params.onProgress(prog);
      await delay(stepDelay);
    }

    // Stream tokens ONLY after S6 check passes (per 06/07 SSE contract)
    const fullText = resolved.answer;
    const chunkSize = params.mode === 'replay' ? 18 : 10;
    for (let i = 0; i < fullText.length; i += chunkSize) {
      params.onToken(fullText.slice(i, i + chunkSize));
      await delay(params.mode === 'replay' ? 18 : 28);
    }

    this.traces.unshift(resolved.trace);
    if (resolved.securityError) {
      this.errorLogs.unshift(resolved.securityError);
    }

    return {
      session_id: params.sessionId,
      message_id: messageId,
      trace_id: traceId,
      answer: resolved.answer,
      sections: resolved.sections,
      citations: resolved.citations,
      clarification: resolved.clarification,
      handoff_card: resolved.handoff_card,
      version_snapshot: resolved.trace.version_snapshot,
    };
  }

  async submitHandoff(params: {
    sessionId: string;
    messageId: string;
    traceId: string;
    empId: string;
    ticketType: TicketType;
    questionSummary: string;
    conversation: ChatMessage[];
    includeClauses: boolean;
  }): Promise<HandoffTicket> {
    await delay(180);
    const emp = DEMO_EMPLOYEES.find((e) => e.emp_id === params.empId);
    const isSensitive = params.ticketType === 'sensitive_1_7' || params.ticketType === 'sensitive_8';
    const lastAssistant = [...params.conversation].reverse().find((m) => m.sender === 'assistant');

    const retrievedClauses =
      !isSensitive && params.includeClauses && lastAssistant?.citations
        ? lastAssistant.citations.map((c) => ({
            doc_id: c.doc_id ?? c.law_id ?? 'WEB',
            title: c.title,
            article_no: c.article_no,
            excerpt: c.excerpt,
          }))
        : [];

    const ticket: HandoffTicket = {
      ticket_id: `TK-${this.ticketSeq++}`,
      session_id: params.sessionId,
      message_id: params.messageId,
      trace_id: params.traceId,
      emp_id: params.empId,
      ticket_type: params.ticketType,
      confirmed_by_user: true,
      question_summary: params.questionSummary,
      conversation_excerpt: params.conversation.slice(-4).map((m) => ({
        sender: m.sender === 'hrbp' ? 'assistant' : m.sender,
        content: m.content,
        time: m.created_at,
      })),
      profile_summary: emp
        ? {
            name: emp.name,
            city: emp.city,
            employment_type: emp.employment_type,
            level: emp.level ?? '—',
            work_schedule: emp.work_schedule ?? '—',
            hire_date: emp.hire_date,
          }
        : {
            name: '内部演示账号',
            city: '北京',
            employment_type: '全职正式',
            level: '—',
            work_schedule: '—',
            hire_date: '2024-01-01',
          },
      retrieved_clauses: retrievedClauses,
      status: 'pending',
      hrbp_reply: null,
      replied_by: null,
      replied_at: null,
      linked_gap_id: null,
      created_at: new Date().toLocaleString('zh-CN', { hour12: false }).slice(0, 16),
    };

    this.tickets.unshift(ticket);
    return ticket;
  }

  async submitFeedback(params: {
    messageId: string;
    traceId: string;
    rating: 'helpful' | 'unhelpful';
    reason?: FeedbackReason;
  }): Promise<{ ok: true }> {
    await delay(120);
    void params;
    return { ok: true };
  }

  async getTickets(): Promise<HandoffTicket[]> {
    return structuredClone(this.tickets);
  }

  async replyTicket(ticketId: string, replyText: string, operator: string): Promise<HandoffTicket> {
    await delay(180);
    const idx = this.tickets.findIndex((t) => t.ticket_id === ticketId);
    if (idx === -1) throw new Error('工单不存在');
    const updated: HandoffTicket = {
      ...this.tickets[idx],
      status: 'replied',
      hrbp_reply: replyText,
      replied_by: operator,
      replied_at: new Date().toLocaleString('zh-CN', { hour12: false }).slice(0, 16),
    };
    this.tickets[idx] = updated;
    return structuredClone(updated);
  }

  async linkTicketToGap(ticketId: string, topic?: string): Promise<{ ticket: HandoffTicket; gap: GapCluster }> {
    await delay(180);
    const idx = this.tickets.findIndex((t) => t.ticket_id === ticketId);
    if (idx === -1) throw new Error('工单不存在');
    const ticket = this.tickets[idx];
    const gapId = `GAP-${String(this.gaps.length + 1).padStart(3, '0')}`;
    const newGap: GapCluster = {
      cluster_id: gapId,
      topic: topic || ticket.question_summary.slice(0, 28),
      source_types: [ticket.ticket_type === 'no_evidence' ? 'no_evidence' : 'normal_handoff'],
      occurrence_count: 1,
      sample_questions: [ticket.conversation_excerpt[0]?.content ?? ticket.question_summary],
      sample_conversations: [
        {
          trace_id: ticket.trace_id,
          persona_label: `${ticket.emp_id} · ${ticket.profile_summary.city} ${ticket.profile_summary.employment_type}（已脱敏）`,
          user_q: ticket.conversation_excerpt[0]?.content ?? ticket.question_summary,
          assistant_a: ticket.conversation_excerpt[1]?.content ?? '已确认转人工处理',
        },
      ],
      suggested_action: ticket.ticket_type === 'policy_conflict' ? 'fix_conflict' : 'add_clause',
      status: 'pending',
      linked_doc_id: 'MG-HR-01',
      added_val_case_ids: [],
      created_at: ticket.created_at,
      updated_at: new Date().toLocaleString('zh-CN', { hour12: false }).slice(0, 16),
    };
    this.gaps.unshift(newGap);
    const updatedTicket: HandoffTicket = {
      ...ticket,
      status: 'linked_to_fix',
      linked_gap_id: gapId,
    };
    this.tickets[idx] = updatedTicket;
    return { ticket: structuredClone(updatedTicket), gap: structuredClone(newGap) };
  }

  async getDocuments(): Promise<{ documents: KbDocument[]; publishLogs: KbPublishLog[] }> {
    return {
      documents: structuredClone(this.documents),
      publishLogs: structuredClone(this.publishLogs),
    };
  }

  async parseUploadedDraft(docId: string, rawText: string, fileName: string) {
    await delay(260);
    const contentToParse = rawText.trim() || DEMO_DRAFT_PET_LEAVE_MD;
    const paragraphs = contentToParse
      .split(/\n(?=###\s)/)
      .map((s) => s.trim())
      .filter((s) => s.startsWith('###'));

    const chunks: KbChunk[] = (paragraphs.length > 0
      ? paragraphs
      : [
          '### 第十八条 宠物关怀假（新增）\n全职正式员工及已转正员工每自然年可申请 1 个工作日带薪宠物关怀假。',
        ]
    ).map((block, i) => {
      const lines = block.split('\n');
      const heading = lines[0].replace(/^###\s*/, '').trim();
      const articleNo = heading.split(/\s+/)[0] || `第${i + 1}条`;
      const body = lines.slice(1).join('\n').trim();
      const hasTable = body.includes('|');
      return {
        chunk_id: `CHK-${Date.now()}-${i + 1}`,
        doc_id: docId,
        version: 'v2026.2',
        chunk_order: i + 1,
        chunk_type: hasTable ? 'policy_table' : 'policy_article',
        title_path: `${docId} > 修订草案 > ${heading}`,
        article_no: articleNo,
        content: body || heading,
        confidentiality: 'public',
        has_warning: hasTable,
        warning_text: hasTable ? '检测到内嵌表格，请核对表头与列对齐。' : undefined,
      };
    });

    const warnings = chunks.some((c) => c.has_warning)
      ? [`文件 ${fileName} 中包含表格切分块，请复核列头完整性`]
      : [];

    return { chunks, warnings, rawText: contentToParse };
  }

  async previewPublish(docId: string, chunks: KbChunk[], simulateBlocker: boolean): Promise<PublishPreviewResult> {
    await delay(320);
    const hasPetClause = chunks.some((c) => c.content.includes('宠物') || c.article_no.includes('十八'));
    return {
      diffs: [
        {
          article: '第十二条',
          change_type: 'modified',
          before: '婚假不少于 10 个自然日；长期分居可申请 2 个工作日探亲路程假。',
          after: '保留原婚假与探亲路程假条款口径，微调证明材料说明。',
        },
        ...(hasPetClause
          ? [
              {
                article: '第十八条（新增）',
                change_type: 'added' as const,
                before: '（无此条款）',
                after: '全职正式员工及已转正员工每自然年可申请 1 个工作日带薪宠物关怀假。',
              },
            ]
          : []),
      ],
      compliance_warnings: simulateBlocker
        ? [
            {
              article: '第十九条（草稿试行）',
              law_ref: '《劳动法》第四十一条',
              description: '模拟检出：临时居家办公超长工时折算表述可能低于法定加班保障底线（仅提示，不自动改文）。',
              risk_level: 'high',
            },
          ]
        : [
            {
              article: '第十三条（现行继承）',
              law_ref: '《女职工劳动保护特别规定》第六条',
              description: '提示：原有产前检查每次最多 2 小时表述仍低于法定“所需时间全额计入”（仅提示，不自动改文）。',
              risk_level: 'medium',
            },
          ],
      eval_summary: simulateBlocker
        ? {
            total_cases: 160,
            improved: 3,
            worsened: 5,
            unchanged: 152,
            severe_errors: 1,
            metric_delta_pp: -2.5,
            blocked: true,
            block_reasons: ['验证集出现 1 例严重错误', 'B 类答案正确率下降 2.5 个百分点（超过 2 个百分点阻断门槛）'],
          }
        : {
            total_cases: 160,
            improved: 4,
            worsened: 0,
            unchanged: 156,
            severe_errors: 0,
            metric_delta_pp: 1.9,
            blocked: false,
            block_reasons: [],
          },
      affected_cases: [
        {
          case_id: 'VAL-GAP-161',
          category: 'E → B',
          question: '公司有没有宠物假？领养小猫能请假吗？',
          status: 'improved',
          before_note: '原结果：E 类无依据拒答',
          after_note: `新结果：命中 ${docId} 第十八条，准确回答 1 个工作日及转正前提`,
        },
        {
          case_id: 'VAL-B-028',
          category: 'B',
          question: '全职员工平时能申请居家办公几天？',
          status: simulateBlocker ? 'worsened' : 'improved',
          before_note: '原结果：提示无常规天数上限',
          after_note: simulateBlocker ? '试行口径引发工时加班折算歧义（严重错误）' : '准确回答每月不超过 2 个工作日',
        },
        {
          case_id: 'VAL-A-004',
          category: 'A',
          question: '婚假有几天？什么时候用完？',
          status: 'unchanged',
          before_note: '10 个自然日，12 个月内休完',
          after_note: '10 个自然日，12 个月内休完（一致）',
        },
      ],
    };
  }

  async publishDocument(params: {
    docId: string;
    newVersion: string;
    effectiveDate: string;
    applicableCities: string[];
    applicableLevels: string[];
    applicableEmploymentTypes: string[];
    sectionAccess: KbDocument['section_access'];
    preview: PublishPreviewResult;
    forceOverride: boolean;
    overrideReason: string | null;
    operator: string;
    includesPetLeave: boolean;
  }): Promise<KbDocument> {
    await delay(240);
    const activeIdx = this.documents.findIndex(
      (d) => d.doc_id === params.docId && d.status === 'active'
    );
    const prevDoc = activeIdx !== -1 ? this.documents[activeIdx] : this.documents[0];
    const fromVersion = prevDoc.version;

    if (activeIdx !== -1) {
      this.documents[activeIdx] = {
        ...prevDoc,
        status: 'historical',
        expiry_date: params.effectiveDate,
      };
    }

    const newDoc: KbDocument = {
      ...prevDoc,
      version: params.newVersion,
      status: 'active',
      effective_date: params.effectiveDate,
      expiry_date: null,
      applicable_cities: params.applicableCities,
      applicable_levels: params.applicableLevels,
      applicable_employment_types: params.applicableEmploymentTypes,
      section_access: params.sectionAccess,
      has_confidential_sections: params.sectionAccess.some((s) => s.confidentiality !== '公开'),
      article_count: prevDoc.article_count + (params.includesPetLeave ? 2 : 1),
      updated_at: new Date().toLocaleString('zh-CN', { hour12: false }).slice(0, 16),
      updated_by: params.operator,
      sample_articles: [
        ...prevDoc.sample_articles,
        ...(params.includesPetLeave
          ? [
              {
                article_no: '第十八条（新发布）',
                title_path: `${prevDoc.title} > 第三章 > 第十八条`,
                content:
                  '全职正式员工及已转正员工每自然年可申请 1 个工作日带薪宠物关怀假（适用于首次领养、重大就医陪伴或宠物离世慰藉），需提前 1 个工作日附相关证明向直属负责人报备。',
              },
            ]
          : []),
      ],
    };

    this.documents.unshift(newDoc);
    if (params.includesPetLeave) {
      this.petLeavePublished = true;
    }

    this.publishLogs.unshift({
      publish_id: `PUB-${Date.now()}`,
      action_type: 'publish',
      doc_id: params.docId,
      from_version: fromVersion,
      to_version: params.newVersion,
      compliance_warnings: params.preview.compliance_warnings.map((w) => `${w.article}：${w.description}`),
      eval_preview_summary: {
        improved: params.preview.eval_summary.improved,
        worsened: params.preview.eval_summary.worsened,
        unchanged: params.preview.eval_summary.unchanged,
        severe_errors: params.preview.eval_summary.severe_errors,
        blocked: params.preview.eval_summary.blocked,
      },
      force_override: params.forceOverride,
      override_reason: params.overrideReason,
      operator: params.operator,
      published_at: new Date().toLocaleString('zh-CN', { hour12: false }).slice(0, 16),
    });

    return structuredClone(newDoc);
  }

  async rollbackDocument(docId: string, operator: string): Promise<KbDocument> {
    await delay(220);
    const activeIdx = this.documents.findIndex((d) => d.doc_id === docId && d.status === 'active');
    const histIdx = this.documents.findIndex((d) => d.doc_id === docId && d.status === 'historical');
    if (activeIdx === -1 || histIdx === -1) {
      throw new Error('没有可回滚的历史版本');
    }
    const current = this.documents[activeIdx];
    const targetHist = this.documents[histIdx];
    this.documents[activeIdx] = { ...current, status: 'historical', expiry_date: '已回滚归档' };
    this.documents[histIdx] = {
      ...targetHist,
      status: 'active',
      expiry_date: null,
      updated_at: new Date().toLocaleString('zh-CN', { hour12: false }).slice(0, 16),
      updated_by: operator,
    };

    if (docId === 'MG-HR-01' && targetHist.version === 'v2026.1') {
      this.petLeavePublished = false;
    }

    this.publishLogs.unshift({
      publish_id: `PUB-RB-${Date.now()}`,
      action_type: 'rollback',
      doc_id: docId,
      from_version: current.version,
      to_version: targetHist.version,
      compliance_warnings: [],
      eval_preview_summary: { improved: 0, worsened: 0, unchanged: 160, severe_errors: 0, blocked: false },
      force_override: false,
      override_reason: '一键回滚至上一历史稳定版本',
      operator,
      published_at: new Date().toLocaleString('zh-CN', { hour12: false }).slice(0, 16),
    });

    return structuredClone(this.documents[histIdx]);
  }

  async getGaps(): Promise<GapCluster[]> {
    return structuredClone(this.gaps);
  }

  async refreshGaps(): Promise<GapCluster[]> {
    await delay(280);
    return structuredClone(this.gaps);
  }

  async updateGapStatus(clusterId: string, status: 'adopted' | 'ignored'): Promise<GapCluster> {
    await delay(160);
    const idx = this.gaps.findIndex((g) => g.cluster_id === clusterId);
    if (idx === -1) throw new Error('缺口主题不存在');
    const current = this.gaps[idx];
    const valId =
      status === 'adopted' && current.added_val_case_ids.length === 0
        ? [`VAL-GAP-${162 + idx}`]
        : current.added_val_case_ids;
    const updated: GapCluster = {
      ...current,
      status,
      added_val_case_ids: valId,
      updated_at: new Date().toLocaleString('zh-CN', { hour12: false }).slice(0, 16),
    };
    this.gaps[idx] = updated;
    return structuredClone(updated);
  }

  async getConflicts(): Promise<ConflictFinding[]> {
    return structuredClone(this.conflicts);
  }

  async scanConflicts(): Promise<ConflictFinding[]> {
    await delay(360);
    return structuredClone(this.conflicts);
  }

  async updateConflictStatus(
    findingId: string,
    status: ConflictFinding['status']
  ): Promise<ConflictFinding> {
    await delay(140);
    const idx = this.conflicts.findIndex((c) => c.finding_id === findingId);
    if (idx === -1) throw new Error('冲突记录不存在');
    this.conflicts[idx] = { ...this.conflicts[idx], status };
    return structuredClone(this.conflicts[idx]);
  }

  async getTraces(auth: AuthContext): Promise<TraceRecord[]> {
    if (auth.actor_role === 'employee') {
      throw new Error('403 Forbidden：员工角色无权访问 Trace 数据');
    }
    return structuredClone(this.traces);
  }

  async getErrorLogs(auth: AuthContext): Promise<SystemErrorLog[]> {
    if (auth.actor_role === 'employee') {
      throw new Error('403 Forbidden：员工角色无权访问异常日志');
    }
    return structuredClone(this.errorLogs);
  }

  async getEvalData(): Promise<EvalRunData> {
    return structuredClone(this.evalData);
  }

  async triggerEvalRerun(): Promise<EvalRunData> {
    await delay(900);
    this.evalData = {
      ...this.evalData,
      run_id: `EVAL-${Date.now().toString().slice(-6)}-V4`,
      last_run_at: new Date().toLocaleString('zh-CN', { hour12: false }).slice(0, 16),
    };
    return structuredClone(this.evalData);
  }

  async getDashboardOverview(): Promise<DashboardOverview> {
    const pending = this.tickets.filter((t) => t.status === 'pending').length;
    const replied = this.tickets.filter((t) => t.status !== 'pending').length;
    const openGaps = this.gaps.filter((g) => g.status === 'pending').length;
    const adoptedGaps = this.gaps.filter((g) => g.status === 'adopted').length;
    const openConflicts = this.conflicts.filter((c) => c.status === 'open').length;

    return {
      ...INITIAL_DASHBOARD_DATA,
      operational_summary: {
        pending_tickets: pending,
        replied_tickets: replied,
        open_gaps: openGaps,
        adopted_gaps: adoptedGaps,
        open_conflicts: openConflicts,
      },
    };
  }
}

export const mockService: IHrCopilotService = new MockHrCopilotService();

export const CONFLICT_TYPE_LABEL: Record<ConflictType, string> = {
  internal_contradiction: '制度内部矛盾',
  below_statutory: '低于法定标准',
  legacy_residual: '旧版口径残留',
};
