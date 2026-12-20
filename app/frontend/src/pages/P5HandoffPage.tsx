import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock,
  Compass,
  Lock,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { useAppStore } from '../store/AppStore';
import { apiClient } from '../services/apiClient';
import { HandoffTicket, SystemErrorLog, TicketStatus, TicketType, TraceRecord } from '../types/contracts';
import { StateBoundary } from '../components/common/StateBoundary';
import { Badge, BadgeTone } from '../components/common/Badge';
import { Drawer } from '../components/common/Drawer';
import { TracePanel } from '../components/chat/TracePanel';

const TICKET_TYPE_META: Record<TicketType, { label: string; tone: BadgeTone }> = {
  normal: { label: '常规 / 黄灯确认', tone: 'warn' },
  policy_conflict: { label: '条款冲突', tone: 'danger' },
  no_evidence: { label: 'E 类无依据', tone: 'info' },
  sensitive_1_7: { label: '1–7 类敏感', tone: 'danger' },
  sensitive_8: { label: '第 8 类保密敏感', tone: 'danger' },
};

const TICKET_STATUS_META: Record<TicketStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: '待处理', tone: 'warn' },
  replied: { label: '已回复', tone: 'success' },
  linked_to_fix: { label: '已转制度修复', tone: 'info' },
};

export const P5HandoffPage: React.FC = () => {
  const {
    currentPersona,
    authContext,
    viewState,
    setViewState,
    deliverHrbpReplyToEmployee,
    dataRevision,
    bumpDataRevision,
    showToast,
  } = useAppStore();

  const [tickets, setTickets] = useState<HandoffTicket[]>([]);
  const [filterType, setFilterType] = useState<TicketType | 'all'>('all');
  const [filterStatus, setFilterStatus] = useState<TicketStatus | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replyInput, setReplyInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // 一键展开 Trace 抽屉
  const [traceOpen, setTraceOpen] = useState(false);
  const [activeTrace, setActiveTrace] = useState<TraceRecord | null>(null);
  const [errorLogs, setErrorLogs] = useState<SystemErrorLog[]>([]);

  useEffect(() => {
    apiClient.getTickets().then((list) => {
      setTickets(list);
      if (!selectedId && list.length > 0) setSelectedId(list[0].ticket_id);
    });
  }, [dataRevision, selectedId]);

  const filteredTickets = useMemo(() => {
    return tickets
      .filter((t) => (filterType === 'all' ? true : t.ticket_type === filterType))
      .filter((t) => (filterStatus === 'all' ? true : t.status === filterStatus))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [tickets, filterType, filterStatus]);

  const selectedTicket =
    filteredTickets.find((t) => t.ticket_id === selectedId) ?? filteredTickets[0] ?? null;

  const pendingCount = tickets.filter((t) => t.status === 'pending').length;
  const repliedCount = tickets.filter((t) => t.status === 'replied').length;
  const sensitiveCount = tickets.filter(
    (t) => t.ticket_type === 'sensitive_1_7' || t.ticket_type === 'sensitive_8'
  ).length;

  const handleOpenTrace = async (traceId: string) => {
    const [traces, errs] = await Promise.all([
      apiClient.getTraces(authContext),
      apiClient.getErrorLogs(authContext),
    ]);
    setActiveTrace(traces.find((t) => t.trace_id === traceId) ?? traces[0] ?? null);
    setErrorLogs(errs);
    setTraceOpen(true);
  };

  const handleReplySubmit = async () => {
    if (!selectedTicket || !replyInput.trim() || submitting) return;
    setSubmitting(true);
    try {
      const updated = await apiClient.replyTicket(
        selectedTicket.ticket_id,
        replyInput.trim(),
        currentPersona.label
      );
      setTickets((prev) => prev.map((t) => (t.ticket_id === updated.ticket_id ? updated : t)));
      // 实时同步回显到对应员工的 P1 对话流
      deliverHrbpReplyToEmployee(
        updated.emp_id,
        updated.ticket_id,
        updated.question_summary,
        updated.hrbp_reply ?? '',
        currentPersona.label
      );
      setReplyInput('');
      bumpDataRevision();
      showToast(`已答复工单 ${updated.ticket_id}，并同步回显至 ${updated.profile_summary.name} 的 P1 对话页`, 'success');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLinkToGap = async () => {
    if (!selectedTicket) return;
    const res = await apiClient.linkTicketToGap(selectedTicket.ticket_id);
    setTickets((prev) => prev.map((t) => (t.ticket_id === res.ticket.ticket_id ? res.ticket : t)));
    bumpDataRevision();
    showToast(`工单已转制度修复，关联缺口主题 ${res.gap.cluster_id}`, 'info');
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1 className="page-title">转人工处理台</h1>
          <p className="page-subtitle">
            仅承接员工点击确认提交的工单 · 答复实时同步回显至对应员工对话流
          </p>
        </div>
      </div>

      {/* 顶部 3 个轻统计卡 */}
      <div className="grid-3" style={{ marginBottom: 20 }}>
        <div className="kpi-card">
          <span className="kpi-label">待处理工单</span>
          <span className="kpi-value" style={{ color: 'var(--warn-fg)' }}>{pendingCount}</span>
          <span className="kpi-note">按建单时间顺序排列（全部由员工主动确认提交）</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">已回复工单</span>
          <span className="kpi-value" style={{ color: 'var(--success-fg)' }}>{repliedCount}</span>
          <span className="kpi-note">回复已同步推送至员工 P1 对话气泡</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">工单类型分布</span>
          <span className="kpi-value">{tickets.length} 单</span>
          <span className="kpi-note">含 1–7 类及第 8 类敏感保密工单 {sensitiveCount} 条（0 附条款）</span>
        </div>
      </div>

      <StateBoundary
        mode={viewState}
        emptyTitle="收件箱暂无匹配工单"
        emptyDescription="当前筛选条件下没有员工确认转交的工单。"
        onRetry={() => setViewState('normal')}
      >
        <div className="split-pane">
          {/* 左侧 320px 邮件式收件箱（仅按工单类型与状态筛选、按时间排序） */}
          <aside className="card" style={{ padding: 6, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, padding: '6px 6px 2px' }}>
              <select
                aria-label="按工单类型筛选"
                className="select-field"
                value={filterType}
                onChange={(e) => setFilterType(e.target.value as TicketType | 'all')}
                style={{ fontSize: 'var(--text-footnote)', padding: '6px 10px', minHeight: 34 }}
              >
                <option value="all">全部类型</option>
                <option value="normal">常规 / 黄灯确认</option>
                <option value="policy_conflict">条款冲突</option>
                <option value="no_evidence">E 类无依据</option>
                <option value="sensitive_1_7">1–7 类敏感</option>
                <option value="sensitive_8">第 8 类保密敏感</option>
              </select>

              <select
                aria-label="按工单状态筛选"
                className="select-field"
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value as TicketStatus | 'all')}
                style={{ fontSize: 'var(--text-footnote)', padding: '6px 10px', minHeight: 34 }}
              >
                <option value="all">全部状态</option>
                <option value="pending">待处理</option>
                <option value="replied">已回复</option>
                <option value="linked_to_fix">已转制度修复</option>
              </select>
            </div>

            <div className="inbox-list">
              {filteredTickets.map((t) => {
                const active = selectedTicket?.ticket_id === t.ticket_id;
                const typeMeta = TICKET_TYPE_META[t.ticket_type];
                const statusMeta = TICKET_STATUS_META[t.status];
                const typeDot =
                  typeMeta.tone === 'danger'
                    ? 'status-dot--danger'
                    : typeMeta.tone === 'warn'
                      ? 'status-dot--warn'
                      : 'status-dot--info';
                const statusDot =
                  statusMeta.tone === 'success'
                    ? 'status-dot--success'
                    : statusMeta.tone === 'warn'
                      ? 'status-dot--warn'
                      : 'status-dot--info';
                return (
                  <div key={t.ticket_id} className="inbox-item-wrap">
                    <button
                      type="button"
                      className={`inbox-item ${active ? 'is-selected' : ''}`}
                      onClick={() => setSelectedId(t.ticket_id)}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span className="mono" style={{ fontWeight: 600, fontSize: 'var(--text-footnote)' }}>
                          {t.ticket_id} · {t.profile_summary.name}
                        </span>
                        <span className={`status-dot ${statusDot}`}>{statusMeta.label}</span>
                      </div>
                      <div
                        style={{
                          fontSize: 'var(--text-subhead)',
                          color: 'var(--label)',
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}
                      >
                        {t.question_summary}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span className={`status-dot ${typeDot}`}>{typeMeta.label}</span>
                        <span className="tabular-nums" style={{ fontSize: 'var(--text-caption-1)', color: 'var(--label-2)' }}>
                          <Clock size={11} style={{ verticalAlign: -1, marginRight: 3 }} />
                          {t.created_at}
                        </span>
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          </aside>

          {/* 右侧工单详情与回复区 */}
          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {!selectedTicket ? (
              <div style={{ padding: 36, textAlign: 'center', color: 'var(--label-2)' }}>
                请在左侧选择一条转人工工单查看详情。
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="mono" style={{ fontWeight: 700, fontSize: 'var(--text-title-3)' }}>
                        {selectedTicket.ticket_id}
                      </span>
                      <Badge tone={TICKET_TYPE_META[selectedTicket.ticket_type].tone}>
                        {TICKET_TYPE_META[selectedTicket.ticket_type].label}
                      </Badge>
                      <Badge tone={TICKET_STATUS_META[selectedTicket.status].tone}>
                        {TICKET_STATUS_META[selectedTicket.status].label}
                      </Badge>
                    </div>
                    <div style={{ fontSize: 'var(--text-callout)', fontWeight: 500 }}>
                      {selectedTicket.question_summary}
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn btn--tinted"
                    onClick={() => handleOpenTrace(selectedTicket.trace_id)}
                  >
                    <Activity size={15} />
                    <span>查看 Trace</span>
                  </button>
                </div>

                {/* 员工档案摘要 */}
                <div className="card--subtle" style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 'var(--text-subhead)' }}>
                  <span><strong>员工：</strong>{selectedTicket.profile_summary.name}（{selectedTicket.emp_id}）</span>
                  <span><strong>城市：</strong>{selectedTicket.profile_summary.city}</span>
                  <span><strong>用工：</strong>{selectedTicket.profile_summary.employment_type}</span>
                  <span><strong>职级：</strong>{selectedTicket.profile_summary.level}</span>
                  <span><strong>工时制：</strong>{selectedTicket.profile_summary.work_schedule}</span>
                  <span><strong>入职/到岗：</strong>{selectedTicket.profile_summary.hire_date}</span>
                </div>

                {/* 近期对话记录 */}
                <div>
                  <div style={{ fontSize: 'var(--text-footnote)', fontWeight: 600, color: 'var(--label-2)', marginBottom: 8 }}>
                    近期对话记录
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {selectedTicket.conversation_excerpt.map((item, idx) => (
                      <div key={idx} className="card--subtle">
                        <div style={{ fontSize: 'var(--text-caption-1)', color: 'var(--label-2)', marginBottom: 4 }}>
                          {item.sender === 'user' ? selectedTicket.profile_summary.name : 'HR Copilot'} · {item.time}
                        </div>
                        <div style={{ fontSize: 'var(--text-callout)' }}>{item.content}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 已查到的条款（敏感工单明确显示不附任何条款） */}
                <div>
                  <div style={{ fontSize: 'var(--text-footnote)', fontWeight: 600, color: 'var(--label-2)', marginBottom: 8 }}>
                    已检索条款上下文
                  </div>
                  {selectedTicket.ticket_type === 'sensitive_1_7' ||
                  selectedTicket.ticket_type === 'sensitive_8' ? (
                    <div
                      className="card--subtle"
                      style={{
                        background: 'var(--danger-bg)',
                        color: 'var(--danger-fg)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 'var(--text-callout)',
                      }}
                    >
                      {selectedTicket.ticket_type === 'sensitive_8' ? <Lock size={16} /> : <ShieldAlert size={16} />}
                      <span>
                        <strong>敏感工单不附任何条款</strong>：依据 S1 安全规范，系统未进行制度或法规检索，仅由本人确认后转入人工跟进。
                      </span>
                    </div>
                  ) : selectedTicket.retrieved_clauses.length === 0 ? (
                    <div className="card--subtle" style={{ fontSize: 'var(--text-subhead)', color: 'var(--label-2)' }}>
                      未检索到匹配制度条款（E 类无依据转人工）。
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {selectedTicket.retrieved_clauses.map((c, idx) => (
                        <div key={idx} className="card--subtle">
                          <div style={{ fontWeight: 600, fontSize: 'var(--text-subhead)', marginBottom: 4 }}>
                            《{c.title}》（{c.doc_id}）{c.article_no}
                          </div>
                          <div style={{ fontSize: 'var(--text-callout)', color: 'var(--label-2)' }}>{c.excerpt}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 已有 HRBP 回复展示 */}
                {selectedTicket.hrbp_reply && (
                  <div
                    className="card--subtle"
                    style={{
                      background: 'var(--success-bg)',
                      borderColor: 'var(--success-fg)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--success-fg)', fontWeight: 600, fontSize: 'var(--text-subhead)' }}>
                      <CheckCircle2 size={15} />
                      <span>已回复（{selectedTicket.replied_by} · {selectedTicket.replied_at}）— 已同步回显至员工 P1</span>
                    </div>
                    <div style={{ fontSize: 'var(--text-callout)' }}>{selectedTicket.hrbp_reply}</div>
                  </div>
                )}

                {/* 底部答复框 & 关联缺口雷达 */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 12, borderTop: '0.5px solid var(--separator)' }}>
                  <label htmlFor="hrbp-reply-box" style={{ fontSize: 'var(--text-footnote)', fontWeight: 600, color: 'var(--label-2)' }}>
                    填写 HRBP 人工答复（提交后将同步显示在 {selectedTicket.profile_summary.name} 的 P1 对话页面）
                  </label>
                  <textarea
                    id="hrbp-reply-box"
                    className="textarea-field"
                    placeholder="请输入针对该员工情况的核定口径或处理意见..."
                    value={replyInput}
                    onChange={(e) => setReplyInput(e.target.value)}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn--secondary"
                      disabled={selectedTicket.status === 'linked_to_fix'}
                      onClick={handleLinkToGap}
                    >
                      <Compass size={15} />
                      <span>
                        {selectedTicket.linked_gap_id
                          ? `已关联缺口 ${selectedTicket.linked_gap_id}`
                          : '关联缺口雷达'}
                      </span>
                    </button>

                    <button
                      type="button"
                      className="btn btn--prominent"
                      disabled={!replyInput.trim() || submitting}
                      onClick={handleReplySubmit}
                    >
                      <Send size={15} />
                      <span>{submitting ? '提交中...' : '提交答复并同步 P1'}</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      </StateBoundary>

      <Drawer
        open={traceOpen}
        onClose={() => setTraceOpen(false)}
        title={activeTrace ? `工单关联 Trace · ${activeTrace.trace_id}` : 'Trace 详情'}
        wide
      >
        <TracePanel trace={activeTrace} errorLogs={errorLogs} />
      </Drawer>
    </div>
  );
};
