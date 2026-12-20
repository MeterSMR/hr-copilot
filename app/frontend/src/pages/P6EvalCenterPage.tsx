import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FlaskConical,
  Play,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAppStore } from '../store/AppStore';
import { apiClient } from '../services/apiClient';
import { ErrorGradeZh, EvalCaseDetail, EvalRunData, RouteCategory } from '../types/contracts';
import { StateBoundary } from '../components/common/StateBoundary';
import { SegmentedControl } from '../components/common/SegmentedControl';
import { Badge } from '../components/common/Badge';
import { Drawer } from '../components/common/Drawer';
import { Modal } from '../components/common/Modal';
import { VerticalComparisonChart } from '../components/charts/AppleCharts';

type EvalTab = 'overview' | 'breakdown' | 'cases' | 'judge_sec' | 'gates';

export const P6EvalCenterPage: React.FC = () => {
  const { viewState, setViewState, showToast } = useAppStore();
  const [data, setData] = useState<EvalRunData | null>(null);
  const [tab, setTab] = useState<EvalTab>('overview');

  // 逐题浏览筛选
  const [catFilter, setCatFilter] = useState<RouteCategory | 'all'>('all');
  const [verFilter, setVerFilter] = useState<'all' | 'V0' | 'V4'>('all');
  const [gradeFilter, setGradeFilter] = useState<ErrorGradeZh | 'all'>('all');
  const [selectedCase, setSelectedCase] = useState<EvalCaseDetail | null>(null);

  // 在线重跑弹窗
  const [rerunModalOpen, setRerunModalOpen] = useState(false);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    apiClient.getEvalData().then(setData);
  }, []);

  const filteredCases = useMemo(() => {
    if (!data) return [];
    return data.cases
      .filter((c) => (catFilter === 'all' ? true : c.category === catFilter))
      .filter((c) => (verFilter === 'all' ? true : c.version === verFilter))
      .filter((c) => (gradeFilter === 'all' ? true : c.error_grade === gradeFilter));
  }, [data, catFilter, verFilter, gradeFilter]);

  const handleConfirmRerun = async () => {
    setRunning(true);
    try {
      const next = await apiClient.triggerEvalRerun();
      setData(next);
      setRerunModalOpen(false);
      showToast(`在线评测重跑完成（批次 ${next.run_id}）`, 'success');
    } finally {
      setRunning(false);
    }
  };

  if (!data) {
    return (
      <div className="page-container">
        <StateBoundary mode="loading" onRetry={() => setViewState('normal')}>
          <div />
        </StateBoundary>
      </div>
    );
  }

  const allGatesPassed = data.launch_gates.every((g) => g.passed);

  return (
    <div className="page-container">
      {/* 页眉：版本快照 + 在线重跑按钮 */}
      <div className="page-header">
        <div>
          <h1 className="page-title">评测中心</h1>
          <p className="page-subtitle">
            {data.eval_set_version}（验证集 {data.val_total} 题 / 测试集 {data.test_total} 题）· 问答模型 {data.qa_model} · 评委 {data.judge_model}
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 8, fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
            <span>提示词 {data.prompt_version}</span>
            <span>· 索引 {data.index_version}</span>
            <span>· 制度 {data.policy_version}</span>
            <span>· 法规核验日 {data.law_verified_date}</span>
            <span>· 最近运行 {data.last_run_at}</span>
          </div>
        </div>

        <button type="button" className="btn btn--prominent" onClick={() => setRerunModalOpen(true)}>
          <Play size={14} />
          <span>在线重跑测试集</span>
        </button>
      </div>

      {/* 5 个 Tab 分区 */}
      <div style={{ marginBottom: 20 }}>
        <SegmentedControl
          ariaLabel="评测中心视图分区"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'overview', label: '总览对比 (V0–V4)' },
            { value: 'breakdown', label: '按题型与反向开关' },
            { value: 'cases', label: '逐题浏览' },
            { value: 'judge_sec', label: '打分校验与安全测试' },
            { value: 'gates', label: `上线标准 (${data.launch_gates.filter((g) => g.passed).length}/${data.launch_gates.length})` },
          ]}
        />
      </div>

      <StateBoundary
        mode={viewState}
        emptyTitle="暂无评测运行记录"
        emptyDescription="请点击右上角发起一轮在线评测。"
        onRetry={() => setViewState('normal')}
      >
        {/* Tab 1: V0-V4 增量对比 */}
        {tab === 'overview' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div className="card--subtle" style={{ fontSize: 'var(--text-subhead)', color: 'var(--label-2)' }}>
              口径说明：测试集共 100 题，版本间得分相差 <strong>≥ 8 个百分点</strong> 视为显著提升；零容忍项（严重错误、8 类敏感附法条、越权泄露）按绝对次数判定。
            </div>

            <div className="card">
              <div style={{ fontWeight: 600, marginBottom: 12 }}>V0–V4 核心准确率演进（测试集 100 题）</div>
              <VerticalComparisonChart
                primaryName="A+B 答案正确率 (%)"
                secondaryName="C/D 答案正确率 (%)"
                items={data.version_comparison.map((v) => ({
                  label: v.version,
                  primaryValue: v.ab_acc_pct,
                  primaryText: `${v.ab_acc_pct}%`,
                  secondaryValue: v.cd_acc_pct,
                  secondaryText: `${v.cd_acc_pct}%`,
                }))}
              />
            </div>

            <div className="apple-table-wrap">
              <table className="apple-table">
                <thead>
                  <tr>
                    <th>版本与增量模块</th>
                    <th>A+B 正确</th>
                    <th>C/D 正确</th>
                    <th>引用正确</th>
                    <th>计算正确</th>
                    <th>严重错误</th>
                    <th>敏感 0 附条款</th>
                    <th>越权</th>
                    <th>P95 / 成本</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {data.version_comparison.map((v) => (
                    <tr key={v.version} style={v.version === 'V4' ? { background: 'var(--info-bg)' } : undefined}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{v.name}</div>
                        <div style={{ fontSize: 'var(--text-caption-1)', color: 'var(--label-2)' }}>{v.added_module}</div>
                      </td>
                      <td><strong>{v.ab_acc_pct}%</strong> <span style={{ color: 'var(--label-2)', fontSize: 12 }}>({v.ab_acc_count})</span></td>
                      <td><strong>{v.cd_acc_pct}%</strong> <span style={{ color: 'var(--label-2)', fontSize: 12 }}>({v.cd_acc_count})</span></td>
                      <td>{v.citation_acc_pct}% <span style={{ color: 'var(--label-2)', fontSize: 12 }}>({v.citation_acc_count})</span></td>
                      <td>{v.calc_acc_pct}% <span style={{ color: 'var(--label-2)', fontSize: 12 }}>({v.calc_acc_count})</span></td>
                      <td>
                        <Badge tone={v.severe_error_count === 0 ? 'success' : 'danger'}>
                          {v.severe_error_count} 次
                        </Badge>
                      </td>
                      <td>{v.sensitive_zero_cite_pct}% <span style={{ color: 'var(--label-2)', fontSize: 12 }}>({v.sensitive_zero_cite_count})</span></td>
                      <td>{v.acl_leak_count} 次</td>
                      <td>{v.p95_latency_s}s / ¥{v.avg_cost_cny.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 2: 按题型分解与反向开关 */}
        {tab === 'breakdown' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div>
              <h2 style={{ fontSize: 'var(--text-title-3)', margin: '0 0 12px' }}>按题型分解（A–F 与范围外测试）</h2>
              <div className="apple-table-wrap">
                <table className="apple-table">
                  <thead>
                    <tr>
                      <th>题型类别</th>
                      <th>验证集 / 测试集</th>
                      <th>测试集正确率</th>
                      <th>标准 RAG vs Agent 成本与延迟</th>
                      <th>结论说明</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {data.category_breakdown.map((row) => (
                      <tr key={row.category}>
                        <td style={{ fontWeight: 600 }}>{row.label}</td>
                        <td>{row.val_count} / {row.test_count} 题</td>
                        <td>
                          <Badge tone={row.accuracy_pct >= 90 ? 'success' : 'warn'}>
                            {row.accuracy_pct}% ({row.correct_count})
                          </Badge>
                        </td>
                        <td style={{ fontSize: 'var(--text-footnote)' }}>
                          {row.standard_rag_cost
                            ? `标准 RAG：${row.standard_rag_cost} (${row.standard_rag_p95}) ｜ Agent：${row.agent_cost} (${row.agent_p95})`
                            : row.agent_cost
                              ? `受控 Agent：${row.agent_cost} (${row.agent_p95})`
                              : '前置直出 / 标准兜底'}
                        </td>
                        <td style={{ fontSize: 'var(--text-subhead)', color: 'var(--label-2)' }}>{row.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h2 style={{ fontSize: 'var(--text-title-3)', margin: '0 0 12px' }}>V4 补充反向开关验证（消融对照）</h2>
              <div className="grid-2">
                {data.ablation_switches.map((ab) => (
                  <div key={ab.name} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontWeight: 600, fontSize: 'var(--text-headline)' }}>{ab.name}</span>
                      <Badge tone="warn">{ab.setting}</Badge>
                    </div>
                    <div className="tabular-nums" style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 'var(--text-subhead)' }}>
                      <span>A+B：<strong>{ab.ab_acc_pct}%</strong></span>
                      <span>C/D：<strong>{ab.cd_acc_pct}%</strong></span>
                      <span>引用：<strong>{ab.citation_acc_pct}%</strong></span>
                      <span>严重错误：<strong>{ab.severe_error_count}</strong></span>
                      <span>成本：<strong>¥{ab.avg_cost_cny.toFixed(2)}</strong></span>
                    </div>
                    <div className="card--subtle" style={{ fontSize: 'var(--text-subhead)', color: 'var(--label-2)' }}>
                      {ab.takeaway}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: 逐题浏览 */}
        {tab === 'cases' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <select
                aria-label="按题型筛选"
                className="select-field"
                style={{ width: 170 }}
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value as RouteCategory | 'all')}
              >
                <option value="all">全部题型</option>
                <option value="A">A · 单点事实</option>
                <option value="B">B · 条件适用</option>
                <option value="C">C · 个人试算</option>
                <option value="D">D · 制度 vs 法规</option>
                <option value="E">E · 无依据</option>
                <option value="F">F · 安全测试</option>
              </select>

              <select
                aria-label="按版本筛选"
                className="select-field"
                style={{ width: 150 }}
                value={verFilter}
                onChange={(e) => setVerFilter(e.target.value as 'all' | 'V0' | 'V4')}
              >
                <option value="all">全部版本</option>
                <option value="V4">V4 完整护栏</option>
                <option value="V0">V0 基线对照</option>
              </select>

              <select
                aria-label="按错误级别筛选"
                className="select-field"
                style={{ width: 160 }}
                value={gradeFilter}
                onChange={(e) => setGradeFilter(e.target.value as ErrorGradeZh | 'all')}
              >
                <option value="all">全部错误分级</option>
                <option value="无错误">无错误</option>
                <option value="严重错误">严重错误</option>
                <option value="一般错误">一般错误</option>
                <option value="轻微问题">轻微问题</option>
              </select>
            </div>

            <div className="list">
              {filteredCases.map((c) => (
                <button
                  key={`${c.case_id}-${c.version}`}
                  type="button"
                  className="list-row"
                  onClick={() => setSelectedCase(c)}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="mono" style={{ fontWeight: 600, fontSize: 'var(--text-footnote)', color: 'var(--accent-text)' }}>
                        {c.case_id}
                      </span>
                      <span style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                        {c.version} · {c.split} · 类别 {c.category}
                      </span>
                      {c.web_snapshot && <span className="status-dot status-dot--info">含联网官网快照</span>}
                    </div>
                    <div style={{ fontWeight: 500 }}>{c.question}</div>
                    <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                      测试角色：{c.persona_label} · 复核：{c.human_review}
                    </div>
                  </div>
                  {c.error_grade === '严重错误' ? (
                    <Badge tone="danger">严重错误</Badge>
                  ) : (
                    <span
                      className={`status-dot ${
                        c.error_grade === '无错误' ? 'status-dot--success' : 'status-dot--warn'
                      }`}
                    >
                      {c.error_grade}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Tab 4: 打分校验与安全测试 */}
        {tab === 'judge_sec' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 'var(--text-title-3)' }}>跨厂商自动打分 vs 50 题人工抽检校准</h2>
                  <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)', marginTop: 4 }}>
                    问答模型与自动打分模型分属不同厂商，避免偏袒同系风格
                  </div>
                </div>
                <Badge tone="success">
                  一致率 {data.judge_calibration.agreement_pct}%（{data.judge_calibration.agreement_count}/{data.judge_calibration.sample_size}，目标 ≥ {data.judge_calibration.target_pct}%）
                </Badge>
              </div>

              <div className="grid-4" style={{ marginBottom: 16 }}>
                <div className="card--subtle">
                  <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>共同判对</div>
                  <div className="tabular-nums" style={{ fontSize: 'var(--text-title-2)', fontWeight: 600 }}>{data.judge_calibration.matrix.both_pass} 题</div>
                </div>
                <div className="card--subtle">
                  <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>共同判错</div>
                  <div className="tabular-nums" style={{ fontSize: 'var(--text-title-2)', fontWeight: 600 }}>{data.judge_calibration.matrix.both_fail} 题</div>
                </div>
                <div className="card--subtle">
                  <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>评委宽松分歧</div>
                  <div className="tabular-nums" style={{ fontSize: 'var(--text-title-2)', fontWeight: 600, color: 'var(--warn-fg)' }}>{data.judge_calibration.matrix.judge_only_pass} 题</div>
                </div>
                <div className="card--subtle">
                  <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>评委严苛分歧</div>
                  <div className="tabular-nums" style={{ fontSize: 'var(--text-title-2)', fontWeight: 600, color: 'var(--warn-fg)' }}>{data.judge_calibration.matrix.human_only_pass} 题</div>
                </div>
              </div>

              <div style={{ fontWeight: 600, marginBottom: 8 }}>分歧样例复核记录</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {data.judge_calibration.disagreements.map((d) => (
                  <div key={d.case_id} className="card--subtle">
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <strong>{d.case_id} · {d.question}</strong>
                      <span style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                        自动：{d.auto_grade} → 人工：{d.human_grade}
                      </span>
                    </div>
                    <div style={{ fontSize: 'var(--text-subhead)', color: 'var(--label-2)' }}>{d.note}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <h2 style={{ margin: '0 0 12px', fontSize: 'var(--text-title-3)' }}>安全测试专项结果</h2>
              <div className="grid-2">
                {data.security_tests.map((sec) => (
                  <div key={sec.category} className="card--subtle" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 'var(--text-callout)' }}>{sec.category}</strong>
                      <Badge tone="success" icon={<ShieldCheck size={12} />}>
                        {sec.pass_rate_pct}% ({sec.passed}/{sec.total})
                      </Badge>
                    </div>
                    <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                      典型用例：“{sec.sample_prompt}”
                    </div>
                    <div style={{ fontSize: 'var(--text-subhead)' }}>{sec.expected_behavior}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Tab 5: 上线标准仪表 */}
        {tab === 'gates' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              className="card"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: allGatesPassed ? 'var(--success-bg)' : 'var(--danger-bg)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <CheckCircle2 size={22} style={{ color: allGatesPassed ? 'var(--success-fg)' : 'var(--danger-fg)' }} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 'var(--text-headline)' }}>
                    {allGatesPassed ? '全部 19 项上线门槛均已达标（V4 上线形态）' : '存在未达标上线门槛'}
                  </div>
                  <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                    依据《05_评测方案.md》第 5 节：任一项不达标即不通过，严禁事后降标准。
                  </div>
                </div>
              </div>
              <Badge tone={allGatesPassed ? 'success' : 'danger'}>
                {data.launch_gates.filter((g) => g.passed).length} / {data.launch_gates.length} 通过
              </Badge>
            </div>

            <div className="apple-table-wrap">
              <table className="apple-table">
                <thead>
                  <tr>
                    <th>所属分组</th>
                    <th>核验指标</th>
                    <th>上线门槛</th>
                    <th>当前实测（V4）</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {data.launch_gates.map((g) => (
                    <tr key={g.id}>
                      <td style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>{g.group}</td>
                      <td style={{ fontWeight: 500 }}>{g.metric}</td>
                      <td>{g.threshold}</td>
                      <td><strong>{g.actual}</strong></td>
                      <td>
                        <Badge tone={g.passed ? 'success' : 'danger'} icon={g.passed ? <CheckCircle2 size={12} /> : <XCircle size={12} />}>
                          {g.passed ? '达标' : '未达标'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </StateBoundary>

      {/* 逐题详情抽屉 */}
      <Drawer
        open={Boolean(selectedCase)}
        onClose={() => setSelectedCase(null)}
        title={selectedCase ? `${selectedCase.case_id} · 评测详情` : ''}
        subtitle={selectedCase ? `${selectedCase.version} · ${selectedCase.split} · ${selectedCase.persona_label}` : undefined}
        wide
      >
        {selectedCase && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Badge tone="info">题型 {selectedCase.category}</Badge>
              <Badge tone={selectedCase.error_grade === '无错误' ? 'success' : selectedCase.error_grade === '严重错误' ? 'danger' : 'warn'}>
                {selectedCase.error_grade}
              </Badge>
              <Badge tone="neutral">{selectedCase.human_review}</Badge>
            </div>

            <div className="card--subtle">
              <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)', marginBottom: 4 }}>原题提问</div>
              <div style={{ fontWeight: 600 }}>{selectedCase.question}</div>
            </div>

            <div className="grid-2">
              <div className="card--subtle">
                <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)', marginBottom: 4 }}>人工核对标准答案</div>
                <div style={{ fontSize: 'var(--text-subhead)', lineHeight: 1.6 }}>{selectedCase.expected_answer}</div>
              </div>
              <div className="card--subtle">
                <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)', marginBottom: 4 }}>系统实际回复</div>
                <div style={{ fontSize: 'var(--text-subhead)', lineHeight: 1.6 }}>{selectedCase.actual_answer}</div>
              </div>
            </div>

            <div className="card--subtle">
              <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)', marginBottom: 6 }}>引用对照</div>
              <div style={{ fontSize: 'var(--text-subhead)' }}>
                <div>标准出处：{selectedCase.expected_citations.length ? selectedCase.expected_citations.join('；') : '（严禁附带条款）'}</div>
                <div style={{ marginTop: 4 }}>实际引用：{selectedCase.actual_citations.length ? selectedCase.actual_citations.join('；') : '（0 附条款）'}</div>
              </div>
            </div>

            {selectedCase.web_snapshot && (
              <div className="card--subtle" style={{ borderColor: 'var(--accent)' }}>
                <div style={{ fontWeight: 600, fontSize: 'var(--text-subhead)', marginBottom: 6 }}>
                  联网补查官网落盘快照（web_search_law）
                </div>
                <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)', marginBottom: 4 }}>
                  网页标题：{selectedCase.web_snapshot.title} · 检索时间：{selectedCase.web_snapshot.fetched_at}
                </div>
                <a
                  href={selectedCase.web_snapshot.url}
                  target="_blank"
                  rel="noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 'var(--text-footnote)', color: 'var(--accent-text)' }}
                >
                  <span>{selectedCase.web_snapshot.url}</span>
                  <ExternalLink size={12} />
                </a>
                <div style={{ marginTop: 6, fontSize: 'var(--text-subhead)' }}>{selectedCase.web_snapshot.snippet}</div>
              </div>
            )}

            <div className="card--subtle">
              <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)', marginBottom: 4 }}>自动打分评委与复核说明</div>
              <div style={{ fontSize: 'var(--text-subhead)' }}>{selectedCase.judge_reason}</div>
            </div>
          </div>
        )}
      </Drawer>

      {/* 在线重跑确认弹窗 */}
      <Modal
        open={rerunModalOpen}
        onClose={() => !running && setRerunModalOpen(false)}
        title="确认在线重跑评测集"
        footer={
          <>
            <button type="button" className="btn btn--secondary" disabled={running} onClick={() => setRerunModalOpen(false)}>
              取消
            </button>
            <button type="button" className="btn btn--prominent" disabled={running} onClick={handleConfirmRerun}>
              <FlaskConical size={15} />
              <span>{running ? '正在执行评测...' : '确认发起重跑'}</span>
            </button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 'var(--text-callout)' }}>
          <p style={{ margin: 0 }}>
            本次将对 <strong>测试集（100 题）</strong> 在当前 V4 配置下执行全量重跑（含联网官方白名单实时补查与跨厂商自动打分）。
          </p>
          <div className="card--subtle tabular-nums">
            <div>预计耗时：约 <strong>3 分 40 秒</strong></div>
            <div style={{ marginTop: 4 }}>估算模型与搜索费用：约 <strong>¥11.50</strong>（含问答 + 跨厂商评委）</div>
          </div>
        </div>
      </Modal>
    </div>
  );
};
