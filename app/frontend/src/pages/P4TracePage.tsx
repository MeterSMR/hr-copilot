import React, { useEffect, useState } from 'react';
import { Activity } from 'lucide-react';
import { useAppStore } from '../store/AppStore';
import { apiClient } from '../services/apiClient';
import { SystemErrorLog, TraceRecord } from '../types/contracts';
import { StateBoundary } from '../components/common/StateBoundary';
import { Badge } from '../components/common/Badge';
import { TracePanel } from '../components/chat/TracePanel';

export const P4TracePage: React.FC = () => {
  const { authContext, viewState, setViewState, focusedTraceId, dataRevision } = useAppStore();
  const [traces, setTraces] = useState<TraceRecord[]>([]);
  const [errorLogs, setErrorLogs] = useState<SystemErrorLog[]>([]);
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(focusedTraceId);

  useEffect(() => {
    Promise.all([apiClient.getTraces(authContext), apiClient.getErrorLogs(authContext)])
      .then(([tList, eList]) => {
        setTraces(tList);
        setErrorLogs(eList);
        if (focusedTraceId && tList.some((t) => t.trace_id === focusedTraceId)) {
          setSelectedTraceId(focusedTraceId);
        } else if (!selectedTraceId && tList.length > 0) {
          setSelectedTraceId(tList[0].trace_id);
        }
      })
      .catch(() => {});
  }, [authContext, focusedTraceId, dataRevision, selectedTraceId]);

  const activeTrace = traces.find((t) => t.trace_id === selectedTraceId) ?? traces[0] ?? null;

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1 className="page-title">执行链路与异常日志</h1>
          <p className="page-subtitle">
            仅 HRBP 与 HR 负责人可见 · 完整还原七阶段检索过滤、工具计算、发出前核查与安全拦截记录
          </p>
        </div>
        <span className="status-dot status-dot--warn">
          异常与安全日志与缺口雷达严格隔离
        </span>
      </div>

      <StateBoundary
        mode={viewState}
        emptyTitle="暂无 Trace 追踪记录"
        emptyDescription="在 P1 员工对话页发送提问后，此处将实时记录完整的 S1–S7 链路数据。"
        onRetry={() => setViewState('normal')}
      >
        <div className="split-pane">
          {/* 左侧会话 Trace 列表 */}
          <aside className="list" aria-label="Trace 历史列表">
            <div style={{ padding: '12px 16px', borderBottom: '0.5px solid var(--separator)', fontWeight: 600, fontSize: 'var(--text-subhead)', color: 'var(--label-2)' }}>
              最近执行记录（{traces.length}）
            </div>
            {traces.map((tr) => {
              const selected = activeTrace?.trace_id === tr.trace_id;
              return (
                <button
                  key={tr.trace_id}
                  type="button"
                  className="list-row"
                  style={{
                    flexDirection: 'column',
                    alignItems: 'stretch',
                    gap: 6,
                    background: selected ? 'var(--info-bg)' : undefined,
                  }}
                  onClick={() => setSelectedTraceId(tr.trace_id)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="mono" style={{ fontWeight: 600, fontSize: 'var(--text-footnote)', color: 'var(--accent-text)' }}>
                      {tr.trace_id} · {tr.emp_name}
                    </span>
                    <Badge
                      tone={
                        tr.internal_confidence === 'green'
                          ? 'success'
                          : tr.internal_confidence === 'yellow'
                            ? 'warn'
                            : 'danger'
                      }
                    >
                      {tr.route_category}
                    </Badge>
                  </div>
                  <div
                    style={{
                      fontSize: 'var(--text-subhead)',
                      color: 'var(--label)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {tr.question_preview}
                  </div>
                  <div className="tabular-nums" style={{ fontSize: 'var(--text-caption-1)', color: 'var(--label-2)' }}>
                    {(tr.total_latency_ms / 1000).toFixed(2)}s · ¥{tr.estimated_cost_cny.toFixed(3)} · {tr.created_at}
                  </div>
                </button>
              );
            })}
          </aside>

          {/* 右侧 Trace 详情面板 */}
          <section className="card">
            {activeTrace && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
                <Activity size={18} style={{ color: 'var(--accent-text)' }} />
                <span style={{ fontWeight: 600, fontSize: 'var(--text-title-3)' }}>
                  {activeTrace.emp_name}（{activeTrace.emp_id}）：{activeTrace.question_preview}
                </span>
              </div>
            )}
            <TracePanel trace={activeTrace} errorLogs={errorLogs} />
          </section>
        </div>
      </StateBoundary>
    </div>
  );
};
