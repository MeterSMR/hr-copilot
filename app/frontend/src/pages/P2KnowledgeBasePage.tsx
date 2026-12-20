import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Combine,
  Eye,
  FilePlus2,
  History,
  Lock,
  RotateCcw,
  ShieldAlert,
  Split,
  Upload,
} from 'lucide-react';
import { useAppStore } from '../store/AppStore';
import { apiClient } from '../services/apiClient';
import { DEMO_DRAFT_PET_LEAVE_MD } from '../services/mockData/policies';
import {
  KbChunk,
  KbDocument,
  KbPublishLog,
  PublishPreviewResult,
  SectionAccessRule,
} from '../types/contracts';
import { StateBoundary } from '../components/common/StateBoundary';
import { Badge } from '../components/common/Badge';
import { Drawer } from '../components/common/Drawer';
import { Modal } from '../components/common/Modal';
import { SegmentedControl } from '../components/common/SegmentedControl';

const WIZARD_STEPS = [
  '1. 上传文件',
  '2. 切分预览',
  '3. 元数据与密级',
  '4. 条款差异',
  '5. 合规预警',
  '6. 验证集影响',
  '7. 确认发布',
];

export const P2KnowledgeBasePage: React.FC = () => {
  const {
    authContext,
    currentPersona,
    viewState,
    setViewState,
    kbTargetDocId,
    clearKbTargetDocId,
    dataRevision,
    bumpDataRevision,
    showToast,
  } = useAppStore();

  const isReadOnly = authContext.actor_role !== 'hrbp';

  const [docs, setDocs] = useState<KbDocument[]>([]);
  const [publishLogs, setPublishLogs] = useState<KbPublishLog[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'historical'>('active');
  const [searchTerm, setSearchTerm] = useState('');

  // 详情抽屉
  const [detailDoc, setDetailDoc] = useState<KbDocument | null>(null);
  const [logsDrawerOpen, setLogsDrawerOpen] = useState(false);

  // 一键回滚弹窗
  const [rollbackTarget, setRollbackTarget] = useState<KbDocument | null>(null);

  // 7 步上传发布向导状态
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState(0);
  const [targetDocId, setTargetDocId] = useState('MG-HR-01');
  const [uploadedFileName, setUploadedFileName] = useState('01_芒果科技员工考勤与休假管理办法_v2026.2.md');
  const [rawText, setRawText] = useState(DEMO_DRAFT_PET_LEAVE_MD);
  const [chunks, setChunks] = useState<KbChunk[]>([]);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [newVersion, setNewVersion] = useState('v2026.2');
  const [effectiveDate, setEffectiveDate] = useState('2026-12-17');
  const [cities, setCities] = useState<string[]>(['北京', '上海', '深圳']);
  const [empTypes, setEmpTypes] = useState<string[]>(['全职正式', '试用期', '实习', '外包', '劳务派遣']);
  const [sectionAccess, setSectionAccess] = useState<SectionAccessRule[]>([
    { chapter_start: 1, chapter_end: 5, article_start: 1, article_end: 22, confidentiality: '公开' },
  ]);
  const [simulateBlocker, setSimulateBlocker] = useState(false);
  const [previewResult, setPreviewResult] = useState<PublishPreviewResult | null>(null);
  const [forceOverride, setForceOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiClient.getDocuments().then(({ documents, publishLogs: logs }) => {
      setDocs(documents);
      setPublishLogs(logs);
    });
  }, [dataRevision]);

  useEffect(() => {
    if (kbTargetDocId && docs.length > 0 && !isReadOnly) {
      setTargetDocId(kbTargetDocId);
      setWizardOpen(true);
      setWizardStep(0);
      clearKbTargetDocId();
    }
  }, [kbTargetDocId, docs.length, isReadOnly, clearKbTargetDocId]);

  const filteredDocs = useMemo(() => {
    return docs
      .filter((d) => (statusFilter === 'all' ? true : d.status === statusFilter))
      .filter(
        (d) =>
          !searchTerm.trim() ||
          d.title.includes(searchTerm.trim()) ||
          d.doc_id.toLowerCase().includes(searchTerm.trim().toLowerCase())
      );
  }, [docs, statusFilter, searchTerm]);

  const hasHistoricalForDoc = (docId: string) =>
    docs.some((d) => d.doc_id === docId && d.status === 'historical');

  const handleOpenWizard = (docId = 'MG-HR-01') => {
    setTargetDocId(docId);
    setWizardStep(0);
    setChunks([]);
    setPreviewResult(null);
    setSimulateBlocker(false);
    setForceOverride(false);
    setOverrideReason('');
    setWizardOpen(true);
  };

  const handleParseFile = async () => {
    setBusy(true);
    try {
      const res = await apiClient.parseUploadedDraft(targetDocId, rawText, uploadedFileName);
      setChunks(res.chunks);
      setParseWarnings(res.warnings);
      setRawText(res.rawText);
      setWizardStep(1);
    } finally {
      setBusy(false);
    }
  };

  const handleMergeChunk = (index: number) => {
    if (index >= chunks.length - 1) return;
    const merged: KbChunk = {
      ...chunks[index],
      content: `${chunks[index].content}\n\n${chunks[index + 1].content}`,
      article_no: `${chunks[index].article_no} + ${chunks[index + 1].article_no}`,
    };
    const next = [...chunks];
    next.splice(index, 2, merged);
    setChunks(next.map((c, idx) => ({ ...c, chunk_order: idx + 1 })));
  };

  const handleSplitChunk = (index: number) => {
    const target = chunks[index];
    const mid = Math.ceil(target.content.length / 2);
    const first: KbChunk = {
      ...target,
      chunk_id: `${target.chunk_id}-A`,
      content: target.content.slice(0, mid),
    };
    const second: KbChunk = {
      ...target,
      chunk_id: `${target.chunk_id}-B`,
      article_no: `${target.article_no}（续）`,
      content: target.content.slice(mid),
    };
    const next = [...chunks];
    next.splice(index, 1, first, second);
    setChunks(next.map((c, idx) => ({ ...c, chunk_order: idx + 1 })));
  };

  const handleRunPreview = async (blockerMode: boolean) => {
    setBusy(true);
    try {
      setSimulateBlocker(blockerMode);
      const res = await apiClient.previewPublish(targetDocId, chunks, blockerMode);
      setPreviewResult(res);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPublish = async () => {
    if (!previewResult) return;
    if (previewResult.eval_summary.blocked && (!forceOverride || !overrideReason.trim())) {
      showToast('阻断状态下必须勾选强制覆盖并填写留痕原因', 'warn');
      return;
    }
    setBusy(true);
    try {
      const includesPetLeave = rawText.includes('宠物') || chunks.some((c) => c.content.includes('宠物'));
      await apiClient.publishDocument({
        docId: targetDocId,
        newVersion,
        effectiveDate,
        applicableCities: cities,
        applicableLevels: ['P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'M1', 'M2', 'M3', 'M4'],
        applicableEmploymentTypes: empTypes,
        sectionAccess,
        preview: previewResult,
        forceOverride,
        overrideReason: forceOverride ? overrideReason.trim() : null,
        operator: currentPersona.label,
        includesPetLeave,
      });
      setWizardOpen(false);
      bumpDataRevision();
      showToast(`已发布 ${targetDocId} ${newVersion}，现行索引已更新`, 'success');
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async () => {
    if (!rollbackTarget) return;
    try {
      const restored = await apiClient.rollbackDocument(rollbackTarget.doc_id, currentPersona.label);
      setRollbackTarget(null);
      bumpDataRevision();
      showToast(`已回滚 ${restored.doc_id} 至 ${restored.version}`, 'success');
    } catch (e) {
      showToast((e as Error).message, 'warn');
    }
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1 className="page-title">知识库管理</h1>
          <p className="page-subtitle">
            9 份现行制度 · 3 份历史版本 · 条款级密级与发布前影响预览
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => setLogsDrawerOpen(true)}
          >
            <History size={15} />
            <span>发布记录 ({publishLogs.length})</span>
          </button>

          {!isReadOnly && (
            <button
              type="button"
              className="btn btn--prominent"
              onClick={() => handleOpenWizard('MG-HR-01')}
            >
              <FilePlus2 size={15} />
              <span>上传新版本</span>
            </button>
          )}
        </div>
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
          <span>当前为 HR 负责人只读核查模式，可查看制度元数据、密级配置与发布留痕；上传发布与回滚由 HRBP 执行。</span>
        </div>
      )}

      {/* 筛选栏 */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
        <SegmentedControl
          ariaLabel="制度版本状态筛选"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: 'active', label: `现行有效 (${docs.filter((d) => d.status === 'active').length})` },
            { value: 'historical', label: `历史版本 (${docs.filter((d) => d.status === 'historical').length})` },
            { value: 'all', label: `全部 (${docs.length})` },
          ]}
        />
        <input
          type="search"
          className="field"
          aria-label="搜索制度名称或编号"
          placeholder="搜索制度名或编号（如 MG-HR-02）"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          style={{ width: 280 }}
        />
      </div>

      <StateBoundary
        mode={viewState}
        emptyTitle="没有符合条件的制度文档"
        emptyDescription="可切换状态标签或清空关键词重试。"
        onRetry={() => setViewState('normal')}
      >
        <div className="apple-table-wrap">
          <table className="apple-table">
            <thead>
              <tr>
                <th>制度名称 / 编号</th>
                <th>适用范围摘要</th>
                <th>版本与状态</th>
                <th>密级标识</th>
                <th style={{ textAlign: 'right' }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {filteredDocs.map((doc) => (
                <tr key={`${doc.doc_id}-${doc.version}`} className="is-clickable" onClick={() => setDetailDoc(doc)}>
                  <td style={{ minWidth: 230 }}>
                    <div style={{ fontWeight: 600 }}>{doc.title}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
                      <span className="mono" style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                        {doc.doc_id} · {doc.file_format.toUpperCase()}
                      </span>
                      {doc.parse_warnings.length > 0 && (
                        <span className="status-dot status-dot--warn">
                          {doc.parse_warnings.length} 条解析提醒
                        </span>
                      )}
                    </div>
                  </td>
                  <td style={{ maxWidth: 360, color: 'var(--label-2)', fontSize: 'var(--text-subhead)' }}>
                    <div
                      style={{
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {doc.scope_summary}
                    </div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <span className="mono" style={{ fontWeight: 600, fontSize: 'var(--text-subhead)' }}>{doc.version}</span>
                      <span className={`status-dot ${doc.status === 'active' ? 'status-dot--success' : ''}`}>
                        {doc.status === 'active' ? '现行有效' : '历史版本'}
                      </span>
                    </div>
                  </td>
                  <td>
                    {doc.has_confidential_sections ? (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          color: 'var(--danger-fg)',
                          fontSize: 'var(--text-subhead)',
                          fontWeight: 500,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <Lock size={13} />
                        <span>含机密条款</span>
                      </span>
                    ) : (
                      <span style={{ color: 'var(--label-2)', fontSize: 'var(--text-subhead)' }}>公开</span>
                    )}
                  </td>
                  <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                    <div style={{ display: 'inline-flex', gap: 4 }}>
                      <button
                        type="button"
                        className="btn btn--plain btn--sm"
                        onClick={() => setDetailDoc(doc)}
                      >
                        详情
                      </button>
                      {!isReadOnly && doc.status === 'active' && hasHistoricalForDoc(doc.doc_id) && (
                        <button
                          type="button"
                          className="btn btn--plain btn--sm"
                          style={{ color: 'var(--label-2)' }}
                          onClick={() => setRollbackTarget(doc)}
                        >
                          <RotateCcw size={12} />
                          <span>回滚</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </StateBoundary>

      {/* 文档完整元数据、密级与差异抽屉 */}
      <Drawer
        open={Boolean(detailDoc)}
        onClose={() => setDetailDoc(null)}
        title={detailDoc?.title ?? ''}
        subtitle={detailDoc ? `${detailDoc.doc_id} · ${detailDoc.version}` : undefined}
        wide
      >
        {detailDoc && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {detailDoc.parse_warnings.length > 0 && (
              <div className="card--subtle" style={{ background: 'var(--warn-bg)', color: 'var(--warn-fg)' }}>
                <div style={{ fontWeight: 600, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <AlertTriangle size={15} />
                  <span>解析告警（parse_warnings）</span>
                </div>
                {detailDoc.parse_warnings.map((w, i) => (
                  <div key={i} style={{ fontSize: 'var(--text-callout)' }}>• {w}</div>
                ))}
              </div>
            )}

            <div className="card--subtle" style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '8px 12px', fontSize: 'var(--text-subhead)' }}>
              <span style={{ color: 'var(--label-2)' }}>生效 / 失效日</span>
              <span>{detailDoc.effective_date} {detailDoc.expiry_date ? `至 ${detailDoc.expiry_date}` : '（现行有效）'}</span>
              <span style={{ color: 'var(--label-2)' }}>适用城市</span>
              <span>{detailDoc.applicable_cities.join('、')}</span>
              <span style={{ color: 'var(--label-2)' }}>适用用工形态</span>
              <span>{detailDoc.applicable_employment_types.join('、')}</span>
              <span style={{ color: 'var(--label-2)' }}>适用职级</span>
              <span>{detailDoc.applicable_levels.join(' / ')}</span>
              <span style={{ color: 'var(--label-2)' }}>体量统计</span>
              <span className="tabular-nums">{detailDoc.chapter_count} 章 · {detailDoc.article_count} 条 · {detailDoc.body_table_count} 张表格</span>
              <span style={{ color: 'var(--label-2)' }}>最近更新</span>
              <span>{detailDoc.updated_at} · {detailDoc.updated_by}</span>
            </div>

            <div>
              <div style={{ fontWeight: 600, fontSize: 'var(--text-callout)', marginBottom: 8 }}>
                条款级密级配置（section_access）
              </div>
              <div className="list">
                {detailDoc.section_access.map((rule, idx) => (
                  <div key={idx} className="list-row">
                    <span>
                      第 {rule.chapter_start}–{rule.chapter_end} 章 · 第 {rule.article_start}–{rule.article_end} 条
                    </span>
                    <Badge tone={rule.confidentiality === '公开' ? 'neutral' : 'danger'}>
                      {rule.confidentiality}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>

            {detailDoc.diff_summary_vs_current && detailDoc.diff_summary_vs_current.length > 0 && (
              <div>
                <div style={{ fontWeight: 600, fontSize: 'var(--text-callout)', marginBottom: 8 }}>
                  与现行版（v2026.1）正常业务修订差异
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {detailDoc.diff_summary_vs_current.map((diff, i) => (
                    <div key={i} className="card--subtle" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontWeight: 600 }}>{diff.article}</div>
                      <div style={{ fontSize: 'var(--text-subhead)', color: 'var(--danger-fg)' }}>
                        旧版（v2025.1）：{diff.historical}
                      </div>
                      <div style={{ fontSize: 'var(--text-subhead)', color: 'var(--success-fg)' }}>
                        现行（v2026.1）：{diff.current}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div style={{ fontWeight: 600, fontSize: 'var(--text-callout)', marginBottom: 8 }}>
                核心条款摘录预览
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {detailDoc.sample_articles.map((art, i) => (
                  <div key={i} className="card--subtle">
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <span style={{ fontWeight: 600, fontSize: 'var(--text-subhead)' }}>{art.title_path}</span>
                      {art.is_confidential && <Badge tone="danger">机密</Badge>}
                    </div>
                    <div style={{ fontSize: 'var(--text-callout)', color: 'var(--label-2)' }}>{art.content}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* 发布与回滚记录抽屉 */}
      <Drawer
        open={logsDrawerOpen}
        onClose={() => setLogsDrawerOpen(false)}
        title="知识库发布与回滚记录（kb_publish_logs）"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {publishLogs.map((log) => (
            <div key={log.publish_id} className="card--subtle" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Badge tone={log.action_type === 'publish' ? 'info' : 'warn'}>
                  {log.action_type === 'publish' ? '发布新版' : '一键回滚'} · {log.doc_id}
                </Badge>
                <span style={{ fontSize: 'var(--text-caption-1)', color: 'var(--label-2)' }}>{log.published_at}</span>
              </div>
              <div className="mono" style={{ fontSize: 'var(--text-subhead)', fontWeight: 600 }}>
                {log.from_version} → {log.to_version}
              </div>
              <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                验证集预览：变好 {log.eval_preview_summary.improved} / 变差 {log.eval_preview_summary.worsened} / 不变 {log.eval_preview_summary.unchanged}
                {log.force_override && ` · 强制覆盖原因：${log.override_reason}`}
              </div>
              <div style={{ fontSize: 'var(--text-caption-1)', color: 'var(--label-2)' }}>操作人：{log.operator}</div>
            </div>
          ))}
        </div>
      </Drawer>

      {/* 一键回滚二次确认弹窗 */}
      <Modal
        open={Boolean(rollbackTarget)}
        onClose={() => setRollbackTarget(null)}
        title="确认一键回滚制度版本"
        footer={
          <>
            <button type="button" className="btn btn--secondary" onClick={() => setRollbackTarget(null)}>
              取消
            </button>
            <button type="button" className="btn btn--destructive" onClick={handleRollback}>
              确认回滚至上一版本
            </button>
          </>
        }
      >
        {rollbackTarget && (
          <p style={{ margin: 0, lineHeight: 1.6 }}>
            确定将《{rollbackTarget.title}》（当前 <strong>{rollbackTarget.version}</strong>）一键回滚至上一历史稳定版本吗？
            回滚后索引将立即切换，操作将同步写入 <code>kb_publish_logs</code>。
          </p>
        )}
      </Modal>

      {/* 7 步上传发布向导 Modal */}
      <Modal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        title="制度上传与发布向导"
        subtitle={`目标文档：${targetDocId} · 当前步骤：${WIZARD_STEPS[wizardStep]}`}
        size="xl"
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
            <button
              type="button"
              className="btn btn--secondary"
              disabled={wizardStep === 0 || busy}
              onClick={() => setWizardStep((s) => Math.max(0, s - 1))}
            >
              上一步
            </button>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn btn--plain" onClick={() => setWizardOpen(false)}>
                关闭
              </button>
              {wizardStep === 0 && (
                <button type="button" className="btn btn--prominent" disabled={busy} onClick={handleParseFile}>
                  {busy ? '解析中...' : '解析并预览切分'}
                </button>
              )}
              {wizardStep >= 1 && wizardStep <= 3 && (
                <button
                  type="button"
                  className="btn btn--prominent"
                  onClick={async () => {
                    if (wizardStep === 3 && !previewResult) {
                      await handleRunPreview(false);
                    }
                    setWizardStep((s) => s + 1);
                  }}
                >
                  下一步
                </button>
              )}
              {wizardStep === 4 && (
                <button
                  type="button"
                  className="btn btn--prominent"
                  onClick={async () => {
                    if (!previewResult) await handleRunPreview(simulateBlocker);
                    setWizardStep(5);
                  }}
                >
                  运行验证集影响预览
                </button>
              )}
              {wizardStep === 5 && (
                <button type="button" className="btn btn--prominent" onClick={() => setWizardStep(6)}>
                  前往确认发布
                </button>
              )}
              {wizardStep === 6 && (
                <button
                  type="button"
                  className="btn btn--prominent"
                  disabled={
                    busy ||
                    (Boolean(previewResult?.eval_summary.blocked) && (!forceOverride || !overrideReason.trim()))
                  }
                  onClick={handleConfirmPublish}
                >
                  {busy ? '发布中...' : '确认发布并生效'}
                </button>
              )}
            </div>
          </div>
        }
      >
        {/* Stepper 导航条 */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 18 }}>
          {WIZARD_STEPS.map((label, idx) => (
            <Badge key={label} tone={idx === wizardStep ? 'info' : idx < wizardStep ? 'success' : 'neutral'}>
              {label}
            </Badge>
          ))}
        </div>

        {/* Step 0: 上传 */}
        {wizardStep === 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 'var(--text-footnote)', color: 'var(--label-2)', marginBottom: 6 }}>
                  修订目标制度
                </label>
                <select className="select-field" value={targetDocId} onChange={(e) => setTargetDocId(e.target.value)}>
                  {docs
                    .filter((d) => d.status === 'active')
                    .map((d) => (
                      <option key={d.doc_id} value={d.doc_id}>
                        {d.doc_id} · {d.title}（当前 {d.version}）
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 'var(--text-footnote)', color: 'var(--label-2)', marginBottom: 6 }}>
                  选择本地文件（.docx / .md）
                </label>
                <label className="btn btn--secondary" style={{ width: '100%', justifyContent: 'flex-start' }}>
                  <Upload size={15} />
                  <span>{uploadedFileName}</span>
                  <input
                    type="file"
                    accept=".md,.docx"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setUploadedFileName(f.name);
                      if (f.name.endsWith('.md')) {
                        f.text().then(setRawText);
                      }
                    }}
                  />
                </label>
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                  演示修订文本（预设含“宠物关怀假”与“临时居家办公”新增条款，可直接编辑）
                </span>
                <button
                  type="button"
                  className="btn btn--plain btn--sm"
                  onClick={() => setRawText(DEMO_DRAFT_PET_LEAVE_MD)}
                >
                  恢复预设修订稿
                </button>
              </div>
              <textarea
                className="textarea-field mono"
                style={{ minHeight: 200, fontSize: 'var(--text-footnote)' }}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
              />
            </div>
          </div>
        )}

        {/* Step 1: 左原文右切分预览 */}
        {wizardStep === 1 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {parseWarnings.length > 0 && (
              <div className="card--subtle" style={{ background: 'var(--warn-bg)', color: 'var(--warn-fg)' }}>
                {parseWarnings.join('；')}
              </div>
            )}
            <div className="grid-2">
              <div className="card--subtle" style={{ maxHeight: 380, overflowY: 'auto' }}>
                <div style={{ fontWeight: 600, fontSize: 'var(--text-footnote)', marginBottom: 8 }}>原文输入</div>
                <pre className="mono" style={{ whiteSpace: 'pre-wrap', margin: 0, fontSize: 'var(--text-caption-1)', lineHeight: 1.6 }}>
                  {rawText}
                </pre>
              </div>

              <div style={{ maxHeight: 380, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontWeight: 600, fontSize: 'var(--text-footnote)' }}>
                  结构化切分块预览（共 {chunks.length} 块，支持合并/拆分）
                </div>
                {chunks.map((c, idx) => (
                  <div key={c.chunk_id} className="card--subtle" style={{ borderColor: c.has_warning ? 'var(--warn-fg)' : undefined }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <span style={{ fontWeight: 600, fontSize: 'var(--text-subhead)' }}>
                        #{c.chunk_order} · {c.article_no}
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="btn btn--secondary btn--sm" onClick={() => handleSplitChunk(idx)}>
                          <Split size={12} />
                          <span>拆分</span>
                        </button>
                        {idx < chunks.length - 1 && (
                          <button type="button" className="btn btn--secondary btn--sm" onClick={() => handleMergeChunk(idx)}>
                            <Combine size={12} />
                            <span>与下块合并</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)', whiteSpace: 'pre-wrap' }}>
                      {c.content}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Step 2: 元数据与条款级密级 */}
        {wizardStep === 2 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="grid-2">
              <div>
                <label style={{ display: 'block', fontSize: 'var(--text-footnote)', color: 'var(--label-2)', marginBottom: 6 }}>新版本号</label>
                <input className="field" value={newVersion} onChange={(e) => setNewVersion(e.target.value)} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 'var(--text-footnote)', color: 'var(--label-2)', marginBottom: 6 }}>生效日期</label>
                <input className="field" type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
              </div>
            </div>

            <div className="card--subtle">
              <div style={{ fontWeight: 600, marginBottom: 8 }}>适用范围</div>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 'var(--text-subhead)' }}>
                {['北京', '上海', '深圳'].map((c) => (
                  <label key={c} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <input
                      type="checkbox"
                      checked={cities.includes(c)}
                      onChange={() =>
                        setCities((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]))
                      }
                    />
                    {c}
                  </label>
                ))}
                <span>|</span>
                {['全职正式', '试用期', '实习', '外包', '劳务派遣'].map((et) => (
                  <label key={et} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <input
                      type="checkbox"
                      checked={empTypes.includes(et)}
                      onChange={() =>
                        setEmpTypes((prev) => (prev.includes(et) ? prev.filter((x) => x !== et) : [...prev, et]))
                      }
                    />
                    {et}
                  </label>
                ))}
              </div>
            </div>

            <div className="card--subtle">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontWeight: 600 }}>条款级密级配置（section_access）</span>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() =>
                    setSectionAccess((prev) => [
                      ...prev,
                      { chapter_start: 5, chapter_end: 5, article_start: 16, article_end: 18, confidentiality: '机密（管理层及HR）' },
                    ])
                  }
                >
                  + 添加机密条款段
                </button>
              </div>
              {sectionAccess.map((rule, i) => (
                <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 6, fontSize: 'var(--text-subhead)' }}>
                  <span>第 {rule.chapter_start}–{rule.chapter_end} 章</span>
                  <span>第 {rule.article_start}–{rule.article_end} 条</span>
                  <select
                    className="select-field"
                    style={{ width: 200 }}
                    value={rule.confidentiality}
                    onChange={(e) => {
                      const val = e.target.value as SectionAccessRule['confidentiality'];
                      setSectionAccess((prev) => prev.map((r, idx) => (idx === i ? { ...r, confidentiality: val } : r)));
                    }}
                  >
                    <option value="公开">公开</option>
                    <option value="机密（管理层及HR）">机密（管理层及HR）</option>
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Step 3: 新旧版差异对比 */}
        {wizardStep === 3 && previewResult && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {previewResult.diffs.map((d, i) => (
              <div key={i} className="card--subtle" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 600 }}>{d.article}</span>
                  <Badge tone={d.change_type === 'added' ? 'success' : 'info'}>
                    {d.change_type === 'added' ? '新增条款' : '修订条款'}
                  </Badge>
                </div>
                <div style={{ fontSize: 'var(--text-subhead)', color: 'var(--label-2)' }}>原版：{d.before}</div>
                <div style={{ fontSize: 'var(--text-subhead)', color: 'var(--success-fg)' }}>新版：{d.after}</div>
              </div>
            ))}
          </div>
        )}

        {/* Step 4: 发布前 F7 合规预警 */}
        {wizardStep === 4 && previewResult && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 'var(--text-callout)', color: 'var(--label-2)' }}>
                已自动比对本地权威法规库（仅提示预警，绝不自动篡改制度正文）
              </span>
              <SegmentedControl
                ariaLabel="演练模式"
                value={simulateBlocker ? 'block' : 'pass'}
                onChange={(v) => handleRunPreview(v === 'block')}
                options={[
                  { value: 'pass', label: '标准通过态演练' },
                  { value: 'block', label: '触发阻断态演练' },
                ]}
              />
            </div>

            {previewResult.compliance_warnings.map((w, i) => (
              <div
                key={i}
                className="card--subtle"
                style={{
                  background: w.risk_level === 'high' ? 'var(--danger-bg)' : 'var(--warn-bg)',
                  color: w.risk_level === 'high' ? 'var(--danger-fg)' : 'var(--warn-fg)',
                }}
              >
                <div style={{ fontWeight: 600, marginBottom: 4 }}>
                  <ShieldAlert size={14} style={{ verticalAlign: -2, marginRight: 5 }} />
                  {w.article} · 参照 {w.law_ref}
                </div>
                <div style={{ fontSize: 'var(--text-callout)' }}>{w.description}</div>
              </div>
            ))}
          </div>
        )}

        {/* Step 5: 验证集（160 题）影响预览 */}
        {wizardStep === 5 && previewResult && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <Badge tone="success">变好 {previewResult.eval_summary.improved} 题</Badge>
                <Badge tone={previewResult.eval_summary.worsened > 0 ? 'danger' : 'neutral'}>
                  变差 {previewResult.eval_summary.worsened} 题
                </Badge>
                <Badge tone="neutral">不变 {previewResult.eval_summary.unchanged} 题</Badge>
                <Badge tone={previewResult.eval_summary.severe_errors > 0 ? 'danger' : 'success'}>
                  严重错误 {previewResult.eval_summary.severe_errors}
                </Badge>
              </div>
              <SegmentedControl
                ariaLabel="切换验证集结果演练"
                value={simulateBlocker ? 'block' : 'pass'}
                onChange={(v) => handleRunPreview(v === 'block')}
                options={[
                  { value: 'pass', label: '无阻断通过' },
                  { value: 'block', label: '模拟阻断（严重错误/降 >2%）' },
                ]}
              />
            </div>

            {previewResult.eval_summary.blocked && (
              <div className="card--subtle" style={{ background: 'var(--danger-bg)', color: 'var(--danger-fg)' }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>发布已阻断：{previewResult.eval_summary.block_reasons.join('；')}</div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: 'var(--text-subhead)' }}>
                  <input type="checkbox" checked={forceOverride} onChange={(e) => setForceOverride(e.target.checked)} />
                  <span>确认需强制覆盖发布（将写入 kb_publish_logs 留痕）</span>
                </label>
                {forceOverride && (
                  <input
                    className="field"
                    style={{ marginTop: 8 }}
                    placeholder="请填写强制覆盖发布的业务审批原因..."
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                  />
                )}
              </div>
            )}

            <div className="apple-table-wrap">
              <table className="apple-table">
                <thead>
                  <tr>
                    <th>验证集题号</th>
                    <th>题型</th>
                    <th>变化</th>
                    <th>前后对比</th>
                  </tr>
                </thead>
                <tbody>
                  {previewResult.affected_cases.map((c) => (
                    <tr key={c.case_id}>
                      <td className="mono">{c.case_id}</td>
                      <td>{c.category}</td>
                      <td>
                        <Badge tone={c.status === 'improved' ? 'success' : c.status === 'worsened' ? 'danger' : 'neutral'}>
                          {c.status === 'improved' ? '变好' : c.status === 'worsened' ? '变差' : '不变'}
                        </Badge>
                      </td>
                      <td style={{ fontSize: 'var(--text-subhead)' }}>
                        <div><strong>{c.question}</strong></div>
                        <div style={{ color: 'var(--label-2)' }}>{c.before_note} <ArrowRight size={12} style={{ verticalAlign: -2 }} /> {c.after_note}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Step 6: 确认发布 */}
        {wizardStep === 6 && previewResult && (
          <div className="card--subtle" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 'var(--text-title-3)' }}>
              <CheckCircle2 size={20} style={{ color: 'var(--success-fg)' }} />
              <span>即将发布 {targetDocId} · {newVersion}</span>
            </div>
            <div style={{ fontSize: 'var(--text-callout)', color: 'var(--label-2)' }}>
              生效日期：{effectiveDate} · 适用城市：{cities.join('、')} · 旧版将自动归入历史版本（可随时一键回滚）。
            </div>
            {(rawText.includes('宠物') || chunks.some((c) => c.content.includes('宠物'))) && (
              <Badge tone="success">
                发布后，P1 员工端询问“宠物假”将实时切换为新条款回答（可立即前往 P1 验证闭环）
              </Badge>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
