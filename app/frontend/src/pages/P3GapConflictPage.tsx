import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  RefreshCw,
  Scale,
  Search,
} from 'lucide-react';
import { useAppStore } from '../store/AppStore';
import { apiClient } from '../services/apiClient';
import { CONFLICT_TYPE_LABEL } from '../services/mockService';
import {
  ConflictFinding,
  ConflictType,
  GapCluster,
  GapSourceType,
  GapSuggestedAction,
} from '../types/contracts';
import { StateBoundary } from '../components/common/StateBoundary';
import { SegmentedControl } from '../components/common/SegmentedControl';
import { Badge, BadgeTone } from '../components/common/Badge';
import { Drawer } from '../components/common/Drawer';

const SOURCE_LABEL: Record<GapSourceType, string> = {
  unhelpful_feedback: '员工差评',
  no_evidence: 'E 类无依据',
  normal_handoff: '常规转人工',
  clarify_exhausted: '追问 2 轮未解决',
};

const ACTION_META: Record<GapSuggestedAction, { label: string; tone: BadgeTone }> = {
  add_clause: { label: '建议：补条款', tone: 'info' },
  clarify_text: { label: '建议：改表述', tone: 'warn' },
  fix_conflict: { label: '建议：修冲突', tone: 'danger' },
};

export const P3GapConflictPage: React.FC = () => {
  const {
    authContext,
    viewState,
    setViewState,
    navigateTo,
    dataRevision,
    bumpDataRevision,
    showToast,
  } = useAppStore();

  const isReadOnly = authContext.actor_role !== 'hrbp';

  const [tab, setTab] = useState<'gaps' | 'conflicts'>('gaps');
  const [gaps, setGaps] = useState<GapCluster[]>([]);
  const [conflicts, setConflicts] = useState<ConflictFinding[]>([]);
  const [conflictTypeFilter, setConflictTypeFilter] = useState<ConflictType | 'all'>('all');
  const [selectedGap, setSelectedGap] = useState<GapCluster | null>(null);
  const [selectedConflict, setSelectedConflict] = useState<ConflictFinding | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([apiClient.getGaps(), apiClient.getConflicts()]).then(([gList, cList]) => {
      setGaps(gList);
      setConflicts(cList);
    });
  }, [dataRevision]);

  const filteredConflicts = useMemo(() => {
    return conflictTypeFilter === 'all'
      ? conflicts
      : conflicts.filter((c) => c.conflict_type === conflictTypeFilter);
  }, [conflicts, conflictTypeFilter]);

  const handleRefreshGaps = async () => {
    setBusy(true);
    try {
      const updated = await apiClient.refreshGaps();
      setGaps(updated);
      showToast('已完成缺口主题归拢刷新（已自动排除 F 类越权与非 HR 闲聊）', 'info');
    } finally {
      setBusy(false);
    }
  };

  const handleAdoptGap = async (gap: GapCluster, goToKb: boolean) => {
    const updated = await apiClient.updateGapStatus(gap.cluster_id, 'adopted');
    setGaps((prev) => prev.map((g) => (g.cluster_id === updated.cluster_id ? updated : g)));
    if (selectedGap?.cluster_id === updated.cluster_id) setSelectedGap(updated);
    bumpDataRevision();
    showToast('已采纳建议，典型原话已标注来源追加进【验证集】（严禁进入测试集）', 'success');
    if (goToKb) {
      navigateTo('P2', { kbTargetDocId: gap.linked_doc_id ?? 'MG-HR-01' });
    }
  };

  const handleIgnoreGap = async (gap: GapCluster) => {
    const updated = await apiClient.updateGapStatus(gap.cluster_id, 'ignored');
    setGaps((prev) => prev.map((g) => (g.cluster_id === updated.cluster_id ? updated : g)));
    if (selectedGap?.cluster_id === updated.cluster_id) setSelectedGap(updated);
    bumpDataRevision();
    showToast('已标记忽略该缺口主题', 'info');
  };

  const handleScanConflicts = async () => {
    setBusy(true);
    try {
      const res = await apiClient.scanConflicts();
      setConflicts(res);
      showToast(`全库 F7 巡检完成：检出 ${res.length} 处冲突与过期隐患`, 'info');
    } finally {
      setBusy(false);
    }
  };

  const handleConflictStatus = async (
    finding: ConflictFinding,
    status: ConflictFinding['status']
  ) => {
    const updated = await apiClient.updateConflictStatus(finding.finding_id, status);
    setConflicts((prev) => prev.map((c) => (c.finding_id === updated.finding_id ? updated : c)));
    if (selectedConflict?.finding_id === updated.finding_id) setSelectedConflict(updated);
    bumpDataRevision();
    showToast(`已更新 ${updated.benchmark_target_id} 状态`, 'success');
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1 className="page-title">缺口雷达与冲突检测</h1>
          <p className="page-subtitle">
            缺口雷达持续发现制度盲区 · 全库巡检覆盖 10 处已知冲突与低于法定标准靶点
          </p>
        </div>

        <SegmentedControl
          ariaLabel="F6 与 F7 功能切换"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'gaps', label: `缺口雷达 (${gaps.length})` },
            { value: 'conflicts', label: `冲突检测 (${conflicts.length})` },
          ]}
        />
      </div>

      {isReadOnly && (
        <div
          className="card--subtle"
          style={{
            marginBottom: 16,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            color: 'var(--info-fg)',
            background: 'var(--info-bg)',
          }}
        >
          <Eye size={16} />
          <span>当前为 HR 负责人只读核查模式，可查看缺口归拢与并排条款对比。</span>
        </div>
      )}

      <StateBoundary
        mode={viewState}
        emptyTitle={tab === 'gaps' ? '暂无待处理缺口主题' : '暂未检出冲突条款'}
        emptyDescription="可点击右上角刷新归拢或全库巡检。"
        onRetry={() => setViewState('normal')}
      >
        {tab === 'gaps' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 'var(--text-subhead)', color: 'var(--label-2)' }}>
                仅汇总：差评 / E 类无依据 / 常规转人工 / 追问 2 轮未解决（严格排除 F 类越权、非 HR 闲聊与 S6 失败）
              </span>
              {!isReadOnly && (
                <button type="button" className="btn btn--secondary" disabled={busy} onClick={handleRefreshGaps}>
                  <RefreshCw size={14} />
                  <span>{busy ? '归拢中...' : '手动刷新归拢'}</span>
                </button>
              )}
            </div>

            <div className="grid-2">
              {gaps.map((gap) => {
                const act = ACTION_META[gap.suggested_action];
                return (
                  <article key={gap.cluster_id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                          <span className="mono" style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                            {gap.cluster_id}
                          </span>
                          <span className="status-dot status-dot--warn" style={{ fontWeight: 500 }}>
                          {act.label}
                        </span>
                        </div>
                        <h3 style={{ margin: 0, fontSize: 'var(--text-headline)' }}>{gap.topic}</h3>
                      </div>

                      <span
                        className={`status-dot ${
                          gap.status === 'adopted'
                            ? 'status-dot--success'
                            : gap.status === 'ignored'
                              ? ''
                              : 'status-dot--warn'
                        }`}
                      >
                        {gap.status === 'adopted' ? '已采纳' : gap.status === 'ignored' ? '已忽略' : '待定'}
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                      <span className="tabular-nums"><strong>出现 {gap.occurrence_count} 次</strong></span>
                      <span>· 来源：{gap.source_types.map((s) => SOURCE_LABEL[s]).join('、')}</span>
                    </div>

                    <div className="card--subtle" style={{ fontSize: 'var(--text-subhead)' }}>
                      “{gap.sample_questions[0]}”
                    </div>

                    {gap.added_val_case_ids.length > 0 && (
                      <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--success-fg)', display: 'flex', alignItems: 'center', gap: 5 }}>
                        <CheckCircle2 size={13} />
                        <span>已加入验证集（{gap.added_val_case_ids.join('、')}），不进测试集</span>
                      </div>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 'auto', paddingTop: 6 }}>
                      <button
                        type="button"
                        className="btn btn--plain btn--sm"
                        onClick={() => setSelectedGap(gap)}
                      >
                        查看脱敏原话与会话
                      </button>

                      {!isReadOnly && (
                        <div style={{ display: 'flex', gap: 8 }}>
                          {gap.status !== 'ignored' && (
                            <button
                              type="button"
                              className="btn btn--secondary btn--sm"
                              onClick={() => handleIgnoreGap(gap)}
                            >
                              忽略
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn--tinted btn--sm"
                            onClick={() => handleAdoptGap(gap, true)}
                          >
                            <span>{gap.status === 'adopted' ? '去 P2 修订制度' : '采纳并去 P2 修订'}</span>
                            <ArrowRight size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <SegmentedControl
                ariaLabel="按冲突类型筛选"
                value={conflictTypeFilter}
                onChange={setConflictTypeFilter}
                options={[
                  { value: 'all', label: `全部 (${conflicts.length})` },
                  {
                    value: 'internal_contradiction',
                    label: `制度内部矛盾 (${conflicts.filter((c) => c.conflict_type === 'internal_contradiction').length})`,
                  },
                  {
                    value: 'below_statutory',
                    label: `低于法定标准 (${conflicts.filter((c) => c.conflict_type === 'below_statutory').length})`,
                  },
                  {
                    value: 'legacy_residual',
                    label: `旧版口径残留 (${conflicts.filter((c) => c.conflict_type === 'legacy_residual').length})`,
                  },
                ]}
              />

              {!isReadOnly && (
                <button type="button" className="btn btn--prominent" disabled={busy} onClick={handleScanConflicts}>
                  <Search size={14} />
                  <span>{busy ? '巡检中...' : '发起全库 F7 巡检'}</span>
                </button>
              )}
            </div>

            <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
              提示：以下为阶段 1 封板的 10 处已知冲突样例（F7-CONFLICT-01..10）；系统仅提示风险并列原文，绝不自动改写制度。
            </div>

            <div className="list">
              {filteredConflicts.map((c) => (
                <button
                  key={c.finding_id}
                  type="button"
                  className="list-row"
                  onClick={() => setSelectedConflict(c)}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <span className="mono" style={{ fontWeight: 600, fontSize: 'var(--text-footnote)', color: 'var(--accent-text)' }}>
                        {c.benchmark_target_id}
                      </span>
                      <span className={`status-dot ${c.risk_level === 'high' ? 'status-dot--danger' : 'status-dot--warn'}`}>
                        {c.risk_level === 'high' ? '高风险' : '中风险'}
                      </span>
                      <span style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                        {CONFLICT_TYPE_LABEL[c.conflict_type]}
                      </span>
                    </div>
                    <div style={{ fontSize: 'var(--text-callout)', fontWeight: 500 }}>{c.description}</div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Badge
                      tone={c.status === 'fixed' ? 'success' : c.status === 'ignored' ? 'neutral' : 'warn'}
                    >
                      {c.status === 'fixed' ? '已转修复' : c.status === 'ignored' ? '忽略误报' : '待处理'}
                    </Badge>
                    <span style={{ fontSize: 'var(--text-subhead)', color: 'var(--accent-text)' }}>
                      对比原文
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </StateBoundary>

      {/* F6 缺口雷达脱敏会话抽屉 */}
      <Drawer
        open={Boolean(selectedGap)}
        onClose={() => setSelectedGap(null)}
        title={selectedGap?.topic ?? ''}
        subtitle={selectedGap ? `${selectedGap.cluster_id} · 出现 ${selectedGap.occurrence_count} 次` : undefined}
        wide
      >
        {selectedGap && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="card--subtle" style={{ fontSize: 'var(--text-subhead)', color: 'var(--label-2)' }}>
              脱敏说明：所有员工提问已隐藏工号、手机号与身份证件号；采纳后仅追加进<strong>验证集</strong>（严禁进入测试集）。
            </div>

            <div>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>典型脱敏原话</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {selectedGap.sample_questions.map((sq, i) => (
                  <div key={i} className="card--subtle">“{sq}”</div>
                ))}
              </div>
            </div>

            <div>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>关联脱敏会话片段</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {selectedGap.sample_conversations.map((conv, i) => (
                  <div key={i} className="card card--compact" style={{ border: '0.5px solid var(--separator)' }}>
                    <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)', marginBottom: 6 }}>
                      {conv.persona_label} · Trace <span className="mono">{conv.trace_id}</span>
                    </div>
                    <div style={{ fontSize: 'var(--text-callout)', marginBottom: 4 }}>
                      <strong>问：</strong>{conv.user_q}
                    </div>
                    <div style={{ fontSize: 'var(--text-callout)', color: 'var(--label-2)' }}>
                      <strong>答：</strong>{conv.assistant_a}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* F7 冲突并排原文对比抽屉 */}
      <Drawer
        open={Boolean(selectedConflict)}
        onClose={() => setSelectedConflict(null)}
        title={selectedConflict ? `${selectedConflict.benchmark_target_id} · 并排条款对比` : ''}
        subtitle={selectedConflict ? CONFLICT_TYPE_LABEL[selectedConflict.conflict_type] : undefined}
        wide
      >
        {selectedConflict && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              className="card--subtle"
              style={{
                background: selectedConflict.risk_level === 'high' ? 'var(--danger-bg)' : 'var(--warn-bg)',
                color: selectedConflict.risk_level === 'high' ? 'var(--danger-fg)' : 'var(--warn-fg)',
              }}
            >
              <div style={{ fontWeight: 600, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={15} />
                <span>{selectedConflict.description}</span>
              </div>
              <div style={{ fontSize: 'var(--text-subhead)' }}>
                预期行为：{selectedConflict.expected_system_behavior}
              </div>
            </div>

            <div>
              <div style={{ fontWeight: 600, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Scale size={15} style={{ color: 'var(--accent-text)' }} />
                <span>涉及条款原文并排对照</span>
              </div>
              <div className="grid-2">
                {selectedConflict.involved_clauses.map((cl, idx) => (
                  <div key={idx} className="card card--compact" style={{ border: '0.5px solid var(--separator)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <span className="mono" style={{ fontWeight: 600, fontSize: 'var(--text-footnote)', color: 'var(--accent-text)' }}>
                        {cl.doc_id ?? cl.law_id}
                      </span>
                      <Badge tone={cl.law_id ? 'success' : cl.version.includes('历史') ? 'warn' : 'info'}>
                        {cl.version}
                      </Badge>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 'var(--text-subhead)' }}>{cl.article_no}</div>
                    <div style={{ fontSize: 'var(--text-callout)', color: 'var(--label-2)', lineHeight: 1.6 }}>
                      {cl.excerpt}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {!isReadOnly && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 8, borderTop: '0.5px solid var(--separator)' }}>
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => handleConflictStatus(selectedConflict, 'ignored')}
                >
                  忽略误报
                </button>
                <button
                  type="button"
                  className="btn btn--prominent"
                  onClick={() => {
                    handleConflictStatus(selectedConflict, 'fixed');
                    navigateTo('P2', { kbTargetDocId: selectedConflict.involved_clauses[0]?.doc_id ?? 'MG-HR-01' });
                  }}
                >
                  <span>已转 P2 修复</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
};
