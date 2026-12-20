import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  FileText,
  Lock,
  MessageCircle,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { useAppStore } from '../store/AppStore';
import { apiClient } from '../services/apiClient';
import {
  ChatMessage,
  Citation,
  FeedbackReason,
  SseProgressEvent,
  SystemErrorLog,
  TraceRecord,
} from '../types/contracts';
import { StateBoundary } from '../components/common/StateBoundary';
import { Badge } from '../components/common/Badge';
import { Drawer } from '../components/common/Drawer';
import { CitationDrawer } from '../components/chat/CitationDrawer';
import { TracePanel } from '../components/chat/TracePanel';

const FEEDBACK_REASONS: Array<{ value: FeedbackReason; label: string }> = [
  { value: 'wrong_answer', label: '答错了' },
  { value: 'off_topic', label: '没答到点上' },
  { value: 'bad_citation', label: '引用对不上' },
  { value: 'other', label: '其他' },
];

function renderFormattedText(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx} style={{ fontWeight: 600, color: 'var(--label)' }}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="mono"
          style={{
            background: 'var(--fill-2)',
            padding: '1px 5px',
            borderRadius: 5,
            fontSize: '0.9em',
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const P1ChatPage: React.FC = () => {
  const {
    currentPersona,
    authContext,
    appMode,
    viewState,
    setViewState,
    messagesByPersona,
    sessionIdsByPersona,
    appendMessage,
    updateMessage,
    resetPersonaSession,
    showToast,
    bumpDataRevision,
  } = useAppStore();

  const personaId = currentPersona.id;
  const profile = currentPersona.profile;
  const sessionId = sessionIdsByPersona[personaId] ?? `sess_${personaId}`;
  const messages = messagesByPersona[personaId] ?? [];

  const [input, setInput] = useState('');
  const [composerFocused, setComposerFocused] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [progressSteps, setProgressSteps] = useState<SseProgressEvent[]>([]);
  const [streamingText, setStreamingText] = useState('');

  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);
  const [unhelpfulTargetMsgId, setUnhelpfulTargetMsgId] = useState<string | null>(null);
  const [clarifyFreeTargetId, setClarifyFreeTargetId] = useState<string | null>(null);
  const [clarifyFreeText, setClarifyFreeText] = useState('');

  // 仅 HRBP / HR 负责人可见调试开关与 Trace 侧滑抽屉
  const canInspectTrace = authContext.actor_role === 'hrbp' || authContext.actor_role === 'hr_director';
  const [traceDrawerOpen, setTraceDrawerOpen] = useState(false);
  const [activeTrace, setActiveTrace] = useState<TraceRecord | null>(null);
  const [errorLogs, setErrorLogs] = useState<SystemErrorLog[]>([]);

  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, progressSteps.length, streamingText]);

  useEffect(() => {
    setUnhelpfulTargetMsgId(null);
    setClarifyFreeTargetId(null);
    setClarifyFreeText('');
    setInput('');
    setTraceDrawerOpen(false);
  }, [personaId]);

  const suggestedQuestions = apiClient.getSuggestedQuestions(authContext, profile);

  const openTraceDrawer = async (traceId?: string) => {
    if (!canInspectTrace) return;
    try {
      const [traces, errs] = await Promise.all([
        apiClient.getTraces(authContext),
        apiClient.getErrorLogs(authContext),
      ]);
      const found = traceId ? traces.find((t) => t.trace_id === traceId) ?? traces[0] : traces[0];
      setActiveTrace(found ?? null);
      setErrorLogs(errs);
      setTraceDrawerOpen(true);
    } catch {
      showToast('无法加载追踪记录', 'warn');
    }
  };

  const handleSend = async (
    text: string,
    clarifyOpts?: { originalQuestion: string; reply: string; topicKey: string; parentMsgId: string }
  ) => {
    const trimmed = text.trim();
    if (!trimmed || isStreaming) return;

    if (clarifyOpts) {
      updateMessage(personaId, clarifyOpts.parentMsgId, (m) => ({
        ...m,
        clarification_answered: clarifyOpts.reply,
      }));
      setClarifyFreeTargetId(null);
      setClarifyFreeText('');
    }

    const userMsg: ChatMessage = {
      message_id: `u_${Date.now()}`,
      session_id: sessionId,
      sender: 'user',
      content: clarifyOpts ? clarifyOpts.reply : trimmed,
      created_at: new Date().toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' }),
    };
    appendMessage(personaId, userMsg);
    if (!clarifyOpts) setInput('');

    setIsStreaming(true);
    setProgressSteps([]);
    setStreamingText('');

    try {
      const done = await apiClient.streamChat({
        sessionId,
        question: clarifyOpts ? clarifyOpts.originalQuestion : trimmed,
        clarificationReply: clarifyOpts?.reply,
        clarificationTopicKey: clarifyOpts?.topicKey,
        auth: authContext,
        mode: appMode,
        onProgress: (ev) => {
          setProgressSteps((prev) => [...prev, ev]);
        },
        onToken: (delta) => {
          setStreamingText((prev) => prev + delta);
        },
      });

      const assistantMsg: ChatMessage = {
        message_id: done.message_id,
        session_id: done.session_id,
        sender: 'assistant',
        content: done.answer,
        sections: done.sections,
        citations: done.citations,
        clarification: done.clarification,
        handoff_card: done.handoff_card,
        trace_id: done.trace_id,
        created_at: new Date().toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' }),
      };
      appendMessage(personaId, assistantMsg);
      bumpDataRevision();
    } finally {
      setIsStreaming(false);
      setProgressSteps([]);
      setStreamingText('');
    }
  };

  const handleConfirmHandoff = async (msg: ChatMessage) => {
    if (!msg.handoff_card || msg.submitted_ticket_id) return;
    const empId = profile?.emp_id ?? 'EMP-0001';
    const ticket = await apiClient.submitHandoff({
      sessionId,
      messageId: msg.message_id,
      traceId: msg.trace_id ?? 'TR-LIVE',
      empId,
      ticketType: msg.handoff_card.ticket_type,
      questionSummary: msg.handoff_card.question_summary,
      conversation: messages,
      includeClauses: msg.handoff_card.include_clauses,
    });
    updateMessage(personaId, msg.message_id, (m) => ({
      ...m,
      submitted_ticket_id: ticket.ticket_id,
    }));
    bumpDataRevision();
    showToast(`已提交转人工工单 ${ticket.ticket_id}`, 'success');
  };

  const handleFeedback = async (msg: ChatMessage, rating: 'helpful' | 'unhelpful', reason?: FeedbackReason) => {
    if (rating === 'unhelpful' && !reason) {
      setUnhelpfulTargetMsgId(msg.message_id);
      return;
    }
    await apiClient.submitFeedback({
      messageId: msg.message_id,
      traceId: msg.trace_id ?? 'TR-LIVE',
      rating,
      reason,
    });
    updateMessage(personaId, msg.message_id, (m) => ({
      ...m,
      feedback: { rating, reason },
    }));
    setUnhelpfulTargetMsgId(null);
    showToast(rating === 'helpful' ? '感谢反馈' : '已记录反馈原因', 'info');
  };

  const getTenureLabel = (hireDate: string, totalYears: number) => {
    const startYear = Number(hireDate.slice(0, 4));
    const startMonth = Number(hireDate.slice(5, 7));
    const months = Math.max(0, (2026 - startYear) * 12 + (12 - startMonth));
    const companyYears = (months / 12).toFixed(1);
    return `司龄 ${companyYears} 年 / 累计 ${totalYears.toFixed(1)} 年`;
  };

  const findQuestionForMsg = (msgIdx: number): string => {
    for (let i = msgIdx - 1; i >= 0; i--) {
      if (messages[i].sender === 'user') return messages[i].content;
    }
    return '';
  };

  return (
    <div className="page-container--narrow" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* 顶部轻盈透明员工档案信息条 */}
      <section className="profile-strip" aria-label="当前员工档案摘要">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: '50%',
              background: 'var(--accent-fill)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 600,
              fontSize: 15,
              flexShrink: 0,
            }}
          >
            {profile ? profile.name.slice(0, 1) : currentPersona.label.slice(0, 1)}
          </div>

          {profile ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 600, fontSize: 'var(--text-headline)' }}>{profile.name}</span>
                <span style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                  {profile.city} · {profile.employment_type} · 职级 {profile.level ?? '—'} · {profile.work_schedule ?? '—'}
                </span>
                {profile.confidential_salary_access && (
                  <Badge tone="info" icon={<Lock size={11} />}>
                    已授薪酬机密查阅权
                  </Badge>
                )}
              </div>
              <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                入职/到岗 {profile.hire_date} · {getTenureLabel(profile.hire_date, profile.total_work_years)}
                {profile.leave_balance.annual_leave.eligible
                  ? ` · 2026 年假剩余 ${profile.leave_balance.annual_leave.remaining_days} 天`
                  : ' · 年假额度 —'}
              </div>
            </div>
          ) : (
            <div>
              <div style={{ fontWeight: 600, fontSize: 'var(--text-headline)' }}>{currentPersona.label}</div>
              <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                HR 内部试问视角 · 拥有公开与机密条款查阅权限
              </div>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => resetPersonaSession(personaId)}
            disabled={isStreaming || messages.length === 0}
          >
            <RotateCcw size={13} />
            <span>新对话</span>
          </button>

          {/* 严禁员工端可见：仅 HRBP / HR 负责人可见调试开关 */}
          {canInspectTrace && (
            <button
              type="button"
              className="btn btn--tinted btn--sm"
              onClick={() => openTraceDrawer(messages[messages.length - 1]?.trace_id)}
            >
              <Activity size={13} />
              <span>查看链路</span>
            </button>
          )}
        </div>
      </section>

      {/* 主区消息流 */}
      <StateBoundary
        mode={viewState}
        emptyTitle="还没有对话记录"
        emptyDescription="在下方输入框提问考勤、休假、差旅、薪酬或医疗期制度问题，或直接点选示例提问。"
        onRetry={() => setViewState('normal')}
      >
        <div className="chat-stream">
          {messages.length === 0 && !isStreaming && (
            <div
              style={{
                padding: '36px 8px 20px',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <div className="welcome-hero-icon" aria-hidden="true">
                <Sparkles size={26} strokeWidth={1.85} />
              </div>
              <h1 style={{ margin: 0, fontSize: 'var(--text-large-title)', fontWeight: 700, letterSpacing: '-0.022em', color: 'var(--label)' }}>
                你好{profile ? `，${profile.name}` : ''}
              </h1>
              <p style={{ margin: 0, maxWidth: 480, color: 'var(--label-2)', fontSize: 'var(--text-callout)' }}>
                我可以帮你查询芒果科技现行人事制度与属地法规，并结合你的个人档案试算年假、病假待遇与差旅标准。
              </p>

              <div className="prompt-card-grid">
                {suggestedQuestions.slice(0, 4).map((qText) => (
                  <button
                    key={qText}
                    type="button"
                    className="prompt-card"
                    disabled={isStreaming}
                    onClick={() => handleSend(qText)}
                  >
                    <MessageCircle
                      size={15}
                      strokeWidth={1.85}
                      style={{ color: 'var(--accent-text)', flexShrink: 0, marginTop: 3 }}
                    />
                    <span>{qText}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, idx) => {
            if (msg.sender === 'user') {
              return (
                <div key={msg.message_id} className="chat-bubble-user">
                  {msg.content}
                </div>
              );
            }

            if (msg.sender === 'hrbp') {
              return (
                <div key={msg.message_id} className="chat-card-hrbp">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <Badge tone="info" icon={<ShieldCheck size={12} />}>
                      HRBP 人工回复 · {msg.hrbp_name ?? '林岚（HRBP）'}
                    </Badge>
                    <span style={{ fontSize: 'var(--text-caption-1)', color: 'var(--label-2)' }}>
                      {msg.created_at}
                    </span>
                  </div>
                  <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.65, fontSize: 'var(--text-body)' }}>
                    {msg.content}
                  </div>
                </div>
              );
            }

            const isSensitive =
              msg.handoff_card?.ticket_type === 'sensitive_1_7' ||
              msg.handoff_card?.ticket_type === 'sensitive_8';

            return (
              <article key={msg.message_id} className="chat-card-assistant">
                {/* 结论（首段） */}
                <div style={{ fontSize: '1rem', lineHeight: 1.65, fontWeight: 500, whiteSpace: 'pre-wrap' }}>
                  {renderFormattedText(msg.sections?.conclusion ?? msg.content)}
                </div>

                {/* 适用条件 / 计算依据（无嵌套灰框，使用细线分层） */}
                {msg.sections?.condition_or_calc && (
                  <>
                    <div className="chat-divider" />
                    <div
                      style={{
                        fontSize: 'var(--text-callout)',
                        lineHeight: 1.7,
                        whiteSpace: 'pre-wrap',
                        color: 'var(--label-2)',
                      }}
                    >
                      {renderFormattedText(msg.sections.condition_or_calc)}
                    </div>
                  </>
                )}

                {/* 引用标签 */}
                {msg.citations && msg.citations.length > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', paddingTop: 2 }}>
                    <span style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>依据出处</span>
                    {msg.citations.map((cit, cIdx) => (
                      <button
                        key={cIdx}
                        type="button"
                        className="citation-chip"
                        onClick={() => setActiveCitation(cit)}
                      >
                        <BookOpen size={12} />
                        <span>
                          《{cit.title}》（{cit.version_or_date}）{cit.article_no}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* 追问卡 */}
                {msg.clarification && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4 }}>
                    <div className="chat-divider" />
                    {msg.clarification_answered ? (
                      <div style={{ fontSize: 'var(--text-subhead)', color: 'var(--label-2)' }}>
                        已补充：<strong>{msg.clarification_answered}</strong>
                      </div>
                    ) : (
                      <>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                          {msg.clarification.options.slice(0, 3).map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              className="quick-pill"
                              disabled={isStreaming}
                              onClick={() =>
                                handleSend(opt, {
                                  originalQuestion: findQuestionForMsg(idx),
                                  reply: opt,
                                  topicKey: msg.clarification!.topic_key,
                                  parentMsgId: msg.message_id,
                                })
                              }
                            >
                              {opt}
                            </button>
                          ))}
                          {msg.clarification.allow_free_input && (
                            <button
                              type="button"
                              className="quick-pill"
                              disabled={isStreaming}
                              onClick={() => setClarifyFreeTargetId(msg.message_id)}
                            >
                              其他（自由输入）
                            </button>
                          )}
                        </div>

                        {clarifyFreeTargetId === msg.message_id && (
                          <div style={{ display: 'flex', gap: 8 }}>
                            <input
                              type="text"
                              className="field"
                              placeholder="例如：港澳台或境外（新加坡）"
                              value={clarifyFreeText}
                              onChange={(e) => setClarifyFreeText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && clarifyFreeText.trim()) {
                                  handleSend(clarifyFreeText, {
                                    originalQuestion: findQuestionForMsg(idx),
                                    reply: clarifyFreeText.trim(),
                                    topicKey: msg.clarification!.topic_key,
                                    parentMsgId: msg.message_id,
                                  });
                                }
                              }}
                            />
                            <button
                              type="button"
                              className="btn btn--prominent"
                              disabled={!clarifyFreeText.trim()}
                              onClick={() =>
                                handleSend(clarifyFreeText, {
                                  originalQuestion: findQuestionForMsg(idx),
                                  reply: clarifyFreeText.trim(),
                                  topicKey: msg.clarification!.topic_key,
                                  parentMsgId: msg.message_id,
                                })
                              }
                            >
                              发送补充
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* 确认提示语（仅黄/红场景展示） */}
                {msg.sections?.confirmation_hint && (
                  <div
                    style={{
                      fontSize: 'var(--text-subhead)',
                      color: 'var(--warn-fg)',
                      background: 'var(--warn-bg)',
                      padding: '10px 14px',
                      borderRadius: 12,
                    }}
                  >
                    {msg.sections.confirmation_hint}
                  </div>
                )}

                {/* 转人工确认卡 */}
                {msg.handoff_card?.show && (
                  <div
                    className="card--subtle"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    {msg.submitted_ticket_id ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--success-fg)', fontWeight: 600 }}>
                          <CheckCircle2 size={16} />
                          <span>
                            已提交 · 工单号 <span className="mono">{msg.submitted_ticket_id}</span>（待 HRBP 处理）
                          </span>
                        </div>
                        <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                          {isSensitive
                            ? '敏感保密通道：已提交脱敏摘要，系统未附带任何制度或法条条款。'
                            : '已附带你的档案摘要、近期对话与检索到的相关条款。'}
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                        <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)', flex: 1 }}>
                          <FileText size={13} style={{ verticalAlign: -2, marginRight: 5 }} />
                          {msg.handoff_card.context_preview}
                        </div>
                        <button
                          type="button"
                          className="btn btn--prominent"
                          onClick={() => handleConfirmHandoff(msg)}
                        >
                          {msg.handoff_card.button_text}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* 底部评价栏 */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    paddingTop: 10,
                    borderTop: '0.5px solid var(--separator)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {msg.feedback ? (
                      <span style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                        已评价：
                        {msg.feedback.rating === 'helpful'
                          ? '有帮助'
                          : `没帮助（${FEEDBACK_REASONS.find((r) => r.value === msg.feedback?.reason)?.label ?? '其他'}）`}
                      </span>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() => handleFeedback(msg, 'helpful')}
                        >
                          <ThumbsUp size={13} />
                          <span>有帮助</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() => handleFeedback(msg, 'unhelpful')}
                        >
                          <ThumbsDown size={13} />
                          <span>没帮助</span>
                        </button>
                      </>
                    )}
                  </div>

                  {canInspectTrace && msg.trace_id && (
                    <button
                      type="button"
                      className="btn btn--plain btn--sm"
                      onClick={() => openTraceDrawer(msg.trace_id)}
                    >
                      <Activity size={13} />
                      <span>查看本次链路</span>
                    </button>
                  )}
                </div>

                {unhelpfulTargetMsgId === msg.message_id && !msg.feedback && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                      请选择原因：
                    </span>
                    {FEEDBACK_REASONS.map((r) => (
                      <button
                        key={r.value}
                        type="button"
                        className="quick-pill"
                        onClick={() => handleFeedback(msg, 'unhelpful', r.value)}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                )}
              </article>
            );
          })}

          {isStreaming && (
            <div className="chat-card-assistant">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {progressSteps.slice(-4).map((step, i, arr) => {
                  const isCurrent = i === arr.length - 1 && !streamingText;
                  return (
                    <div
                      key={i}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 'var(--text-subhead)',
                        color: isCurrent ? 'var(--accent-text)' : 'var(--label-2)',
                      }}
                    >
                      {isCurrent ? (
                        <span className="step-spinner" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 size={14} style={{ color: 'var(--label-2)', flexShrink: 0 }} />
                      )}
                      <span>{step.label}</span>
                    </div>
                  );
                })}
              </div>
              {streamingText && (
                <>
                  <div className="chat-divider" />
                  <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.7 }}>{renderFormattedText(streamingText)}</div>
                </>
              )}
            </div>
          )}

          <div ref={endRef} />
        </div>
      </StateBoundary>

      {/* Apple Intelligence 风格悬浮光环胶囊输入栏 + 对话后示例胶囊 */}
      <section className="composer-dock" aria-label="提问输入区">
        <div className={`composer-glow ${composerFocused || isStreaming ? 'is-active' : ''}`}>
          <div className="composer-pill glass">
            <input
              type="text"
              className="composer-input"
              aria-label="向 HR Copilot 提问"
              placeholder="询问考勤休假、差旅报销、医疗期或薪酬试算..."
              value={input}
              disabled={isStreaming}
              onFocus={() => setComposerFocused(true)}
              onBlur={() => setComposerFocused(false)}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && input.trim()) {
                  handleSend(input);
                }
              }}
            />
            <button
              type="button"
              className="composer-send"
              aria-label="发送提问"
              disabled={!input.trim() || isStreaming}
              onClick={() => handleSend(input)}
            >
              <ArrowUp size={18} strokeWidth={2.2} />
            </button>
          </div>
        </div>

        {messages.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '0 4px' }}>
            <span style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>继续问</span>
            {suggestedQuestions.map((qText) => (
              <button
                key={qText}
                type="button"
                className="quick-pill"
                disabled={isStreaming}
                onClick={() => handleSend(qText)}
              >
                <span>{qText}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <CitationDrawer citation={activeCitation} onClose={() => setActiveCitation(null)} />

      {canInspectTrace && (
        <Drawer
          open={traceDrawerOpen}
          onClose={() => setTraceDrawerOpen(false)}
          title={activeTrace ? `执行链路追踪 · ${activeTrace.trace_id}` : '执行链路追踪'}
          subtitle={activeTrace ? `${activeTrace.emp_name} · ${activeTrace.question_preview}` : undefined}
          wide
        >
          <TracePanel trace={activeTrace} errorLogs={errorLogs} />
        </Drawer>
      )}
    </div>
  );
};
