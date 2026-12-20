import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Filter,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { SystemErrorLog, TraceRecord } from '../../types/contracts';
import { Badge, BadgeTone } from '../common/Badge';
import { SegmentedControl } from '../common/SegmentedControl';

interface TracePanelProps {
  trace: TraceRecord | null;
  errorLogs?: SystemErrorLog[];
  defaultTab?: 'pipeline' | 'errors';
}

const CONFIDENCE_META: Record<TraceRecord['internal_confidence'], { label: string; tone: BadgeTone }> = {
  green: { label: '绿灯 · 直接回复', tone: 'success' },
  yellow: { label: '黄灯 · 提示确认', tone: 'warn' },
  red: { label: '红灯 · 拦截/转人工', tone: 'danger' },
};

const PATH_LABEL: Record<TraceRecord['execution_path'], string> = {
  short_circuit: 'S1/S2 短路直出',
  standard_rag: '标准 RAG',
  controlled_agent: '受控 Agent',
};

const ERROR_TYPE_LABEL: Record<SystemErrorLog['error_type'], string> = {
  s6_verify_failed: 'S6 核查重写/未过',
  retrieval_error: '检索服务异常',
  llm_error: '模型调用异常',
  tool_error: '工具执行异常',
  web_search_timeout: '联网补查超时',
  security_event: '越权/套话安全事件',
};

export const TracePanel: React.FC<TracePanelProps> = ({
  trace,
  errorLogs = [],
  defaultTab = 'pipeline',
}) => {
  const [tab, setTab] = useState<'pipeline' | 'errors'>(defaultTab);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [showSnapshot, setShowSnapshot] = useState(false);

  const toggleStep = (stepId: string) => {
    setExpandedSteps((prev) => ({ ...prev, [stepId]: !prev[stepId] }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <SegmentedControl
        ariaLabel="链路面板切换"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'pipeline', label: 'S1–S7 执行链路' },
          { value: 'errors', label: `异常与安全日志 (${errorLogs.length})` },
        ]}
      />

      {tab === 'pipeline' ? (
        !trace ? (
          <div className="card--subtle" style={{ textAlign: 'center', padding: 32, color: 'var(--label-2)' }}>
            请先发送一轮对话或从左侧列表选择一条执行记录。
          </div>
        ) : (
          <>
            <div className="card--subtle" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Badge tone="info">路由 {trace.route_category}</Badge>
                <span className="status-dot status-dot--info">{PATH_LABEL[trace.execution_path]}</span>
                <Badge tone={CONFIDENCE_META[trace.internal_confidence].tone}>
                  {CONFIDENCE_META[trace.internal_confidence].label}
                  {trace.red_subtype ? ` (${trace.red_subtype})` : ''}
                </Badge>
                <span className={`status-dot ${trace.s6_retried ? 'status-dot--warn' : 'status-dot--success'}`}>
                  S6 {trace.s6_retried ? '重写 1 次后通过' : '一次通过'}
                </span>
                {trace.clarification_round > 0 && (
                  <span className="status-dot status-dot--info">追问 {trace.clarification_round} 轮</span>
                )}
              </div>

              <div
                className="tabular-nums"
                style={{
                  display: 'flex',
                  gap: 16,
                  flexWrap: 'wrap',
                  fontSize: 'var(--text-footnote)',
                  color: 'var(--label-2)',
                }}
              >
                <span>工具步数 {trace.tool_call_count} / 6</span>
                <span>总耗时 {(trace.total_latency_ms / 1000).toFixed(2)} s</span>
                <span>Token {trace.total_tokens.toLocaleString()}</span>
                <span>费用 ¥{trace.estimated_cost_cny.toFixed(3)}</span>
              </div>

              <div>
                <button
                  type="button"
                  className="btn btn--plain btn--sm"
                  style={{ paddingLeft: 0 }}
                  onClick={() => setShowSnapshot((s) => !s)}
                >
                  {showSnapshot ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <span>版本快照（{trace.version_snapshot.policy_version} · {trace.version_snapshot.model_version}）</span>
                </button>
                {showSnapshot && (
                  <div
                    className="mono"
                    style={{
                      marginTop: 6,
                      padding: 12,
                      borderRadius: 12,
                      background: 'var(--bg-cell)',
                      fontSize: 'var(--text-caption-1)',
                      color: 'var(--label-2)',
                      display: 'grid',
                      gridTemplateColumns: '110px 1fr',
                      gap: '4px 10px',
                    }}
                  >
                    <span>model_version</span><span>{trace.version_snapshot.model_version}</span>
                    <span>prompt_version</span><span>{trace.version_snapshot.prompt_version}</span>
                    <span>index_version</span><span>{trace.version_snapshot.index_version}</span>
                    <span>policy_version</span><span>{trace.version_snapshot.policy_version}</span>
                    <span>law_verified</span><span>{trace.version_snapshot.law_verified_date}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Apple 分组列表式时间线（无粗色左边框） */}
            <div className="list">
              {trace.steps.map((step) => {
                const isOpen = Boolean(expandedSteps[step.step_id]);
                const hasDetails =
                  Boolean(step.candidates?.length) ||
                  Boolean(step.filtered_out?.length) ||
                  Boolean(step.s6_checks?.length) ||
                  Boolean(step.tool_name);

                const dotClass =
                  step.status === 'blocked'
                    ? 'status-dot--danger'
                    : step.status === 'retried'
                      ? 'status-dot--warn'
                      : 'status-dot--success';

                return (
                  <div key={step.step_id} style={{ position: 'relative' }}>
                    <button
                      type="button"
                      className="list-row"
                      onClick={() => toggleStep(step.step_id)}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span className={`status-dot ${dotClass}`} style={{ fontWeight: 600, color: 'var(--label)' }}>
                            <span className="mono" style={{ color: 'var(--accent-text)' }}>{step.stage}</span>
                            <span>{step.title}</span>
                          </span>
                          {step.tool_name && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                fontSize: 'var(--text-caption-1)',
                                color: 'var(--accent-text)',
                                background: 'var(--info-bg)',
                                padding: '2px 7px',
                                borderRadius: 6,
                              }}
                            >
                              <Cpu size={11} />
                              {step.tool_name}
                            </span>
                          )}
                          {step.status === 'retried' && <Badge tone="warn">重试/重写</Badge>}
                          {step.status === 'blocked' && <Badge tone="danger">拦截</Badge>}
                        </div>
                        <div style={{ fontSize: 'var(--text-subhead)', color: 'var(--label-2)' }}>
                          {step.output_summary}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                        <span className="tabular-nums" style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                          <Clock size={12} style={{ verticalAlign: -2, marginRight: 3 }} />
                          {step.latency_ms}ms
                        </span>
                        {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      </div>
                    </button>

                    {isOpen && (
                      <div
                        style={{
                          padding: '12px 20px 16px',
                          background: 'var(--bg-subtle)',
                          borderTop: '0.5px solid var(--separator)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10,
                          fontSize: 'var(--text-subhead)',
                        }}
                      >
                        <div>
                          <span style={{ color: 'var(--label-2)' }}>输入摘要：</span>
                          <span className="mono">{step.input_summary}</span>
                        </div>
                        <div className="tabular-nums" style={{ color: 'var(--label-2)' }}>
                          Token 消耗：{step.tokens_used} · 步骤类型：{step.step_type}
                        </div>

                        {step.candidates && step.candidates.length > 0 && (
                          <div>
                            <div style={{ fontWeight: 600, marginBottom: 6 }}>候选条款得分</div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              {step.candidates.map((c, idx) => (
                                <div
                                  key={idx}
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    padding: '6px 10px',
                                    borderRadius: 8,
                                    background: 'var(--bg-cell)',
                                  }}
                                >
                                  <span>{c.source}（{c.article_no}）</span>
                                  <span className="tabular-nums">
                                    相关度 {c.score.toFixed(2)} · {c.selected ? '已入选' : '未入选'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {step.filtered_out && step.filtered_out.length > 0 && (
                          <div>
                            <div style={{ fontWeight: 600, color: 'var(--danger-fg)', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 }}>
                              <Filter size={13} />
                              <span>检索前被过滤条款与原因</span>
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              {step.filtered_out.map((f, idx) => (
                                <div
                                  key={idx}
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    padding: '6px 10px',
                                    borderRadius: 8,
                                    background: 'var(--danger-bg)',
                                    color: 'var(--danger-fg)',
                                  }}
                                >
                                  <span>{f.doc_id} · {f.article_no}</span>
                                  <span>原因：{f.reason}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {step.s6_checks && step.s6_checks.length > 0 && (
                          <div>
                            <div style={{ fontWeight: 600, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 }}>
                              <ShieldCheck size={14} style={{ color: 'var(--success-fg)' }} />
                              <span>S6 发出前核查明细</span>
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              {step.s6_checks.map((chk, idx) => (
                                <div
                                  key={idx}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: 8,
                                    padding: '6px 10px',
                                    borderRadius: 8,
                                    background: 'var(--bg-cell)',
                                  }}
                                >
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                    <CheckCircle2 size={13} style={{ color: chk.passed ? 'var(--success-fg)' : 'var(--danger-fg)' }} />
                                    <strong>{chk.item}</strong>
                                  </span>
                                  <span style={{ color: 'var(--label-2)' }}>{chk.note}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {!hasDetails && (
                          <div style={{ color: 'var(--label-2)' }}>该阶段按常规流程顺利完成。</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            className="card--subtle"
            style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)', display: 'flex', alignItems: 'center', gap: 8 }}
          >
            <ShieldAlert size={15} style={{ color: 'var(--accent-text)', flexShrink: 0 }} />
            <span>
              严格隔离说明：`system_error_logs` 仅用于技术排查与安全审计（越权/套话/S6 失败/超时），绝不进入缺口雷达。
            </span>
          </div>
          <div className="list">
            {errorLogs.map((err) => (
              <div key={err.error_id} className="list-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Badge
                      tone={err.error_type === 'security_event' ? 'danger' : 'warn'}
                      icon={<AlertTriangle size={12} />}
                    >
                      {ERROR_TYPE_LABEL[err.error_type]}
                    </Badge>
                    <span className="mono" style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                      {err.error_id} · {err.trace_id}
                    </span>
                  </div>
                  <span style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                    {err.created_at} {err.retried ? '· 已自动重试 1 次' : ''}
                  </span>
                </div>
                <div style={{ fontSize: 'var(--text-callout)' }}>{err.detail}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
