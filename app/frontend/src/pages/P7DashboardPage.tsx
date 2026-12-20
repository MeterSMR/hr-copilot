import React, { useEffect, useState } from 'react';
import { useAppStore } from '../store/AppStore';
import { apiClient } from '../services/apiClient';
import { DashboardOverview } from '../types/contracts';
import { StateBoundary } from '../components/common/StateBoundary';
import { HorizontalBarChart } from '../components/charts/AppleCharts';

export const P7DashboardPage: React.FC = () => {
  const { viewState, setViewState, dataRevision } = useAppStore();
  const [data, setData] = useState<DashboardOverview | null>(null);

  useEffect(() => {
    apiClient.getDashboardOverview().then(setData);
  }, [dataRevision]);

  if (!data) {
    return (
      <div className="page-container">
        <StateBoundary mode="loading" onRetry={() => setViewState('normal')}>
          <div />
        </StateBoundary>
      </div>
    );
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1 className="page-title">运营总览</h1>
          <p className="page-subtitle">
            数据源自合成回放与预置运营台账（基准日 {data.as_of_date} · 共 {data.total_sessions} 次模拟会话，不代表真实线上流量）
          </p>
        </div>
      </div>

      <StateBoundary
        mode={viewState}
        emptyTitle="暂无看板汇总数据"
        emptyDescription="请先运行回放或接入运行台账数据。"
        onRetry={() => setViewState('normal')}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          {/* 上排 4 个核心 KPI 卡（数值统一正文色，标签前配 8px 语义色圆点） */}
          <section className="grid-4" aria-label="核心业务指标">
            <div className="kpi-card">
              <span className="kpi-label">
                <span className="kpi-dot" style={{ background: 'var(--green)' }} aria-hidden="true" />
                自助解决率
              </span>
              <span className="kpi-value">{data.self_resolve_rate_pct}%</span>
              <span className="kpi-note">目标 ≥ 50%（未转人工且抽检准确）</span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">
                <span className="kpi-dot" style={{ background: 'var(--accent)' }} aria-hidden="true" />
                转人工率
              </span>
              <span className="kpi-value">{data.handoff_rate_pct}%</span>
              <span className="kpi-note">目标 ≤ 25%（待处理 {data.operational_summary.pending_tickets} 单）</span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">
                <span className="kpi-dot" style={{ background: 'var(--orange)' }} aria-hidden="true" />
                员工有帮助率
              </span>
              <span className="kpi-value">{data.helpful_rate_pct}%</span>
              <span className="kpi-note">目标 ≥ 70%（基于有效反馈评价）</span>
            </div>

            <div className="kpi-card">
              <span className="kpi-label">
                <span className="kpi-dot" style={{ background: 'var(--gray)' }} aria-hidden="true" />
                缺口修复周期
              </span>
              <span className="kpi-value">{data.gap_fix_cycle_days} 天</span>
              <span className="kpi-note">目标 ≤ 14 天（已采纳 {data.operational_summary.adopted_gaps} 项缺口）</span>
            </div>
          </section>

          {/* 下排两张清爽图表 */}
          <section className="grid-2">
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 'var(--text-title-3)' }}>分路径成本与 P95 延迟</h2>
                <p style={{ margin: '4px 0 0', fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                  通过意图路由将 67.3% 常规问题留在标准 RAG 路径，显著压低平均推理成本
                </p>
              </div>
              <HorizontalBarChart
                ariaLabel="分路径流量占比与成本"
                max={100}
                data={data.path_metrics.map((pm, idx) => ({
                  label: pm.path_name,
                  subLabel: `¥${pm.avg_cost_cny.toFixed(3)} / 次 · P95 ${pm.p95_latency_s}s`,
                  value: pm.share_pct,
                  displayValue: `${pm.share_pct}%`,
                  tone: idx === 0 ? 'accent' : idx === 1 ? 'orange' : 'gray',
                }))}
              />
            </div>

            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 'var(--text-title-3)' }}>问题类型分布（A–F 与范围外）</h2>
                <p style={{ margin: '4px 0 0', fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
                  A/B 常规咨询占 59.0%；F 类越权与范围外非 HR 闲聊均已隔离，不污染缺口雷达
                </p>
              </div>
              <HorizontalBarChart
                ariaLabel="问题类型分布"
                max={40}
                data={data.category_distribution.map((cd) => ({
                  label: cd.label,
                  subLabel: `${cd.count} 次`,
                  value: cd.pct,
                  displayValue: `${cd.pct}%`,
                  tone:
                    cd.category === 'F'
                      ? 'red'
                      : cd.category === 'E'
                        ? 'orange'
                        : cd.category === 'OOS'
                          ? 'gray'
                          : 'accent',
                }))}
              />
            </div>
          </section>

          {/* 运营闭环轻摘要条 */}
          <section className="card card--compact" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <span style={{ fontWeight: 600 }}>运营闭环实时联动状态</span>
            <div className="tabular-nums" style={{ display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: 'var(--text-subhead)', color: 'var(--label-2)' }}>
              <span>P5 待处理工单：<strong>{data.operational_summary.pending_tickets}</strong></span>
              <span>P5 已回复工单：<strong>{data.operational_summary.replied_tickets}</strong></span>
              <span>F6 待定缺口：<strong>{data.operational_summary.open_gaps}</strong></span>
              <span>F7 待处理冲突：<strong>{data.operational_summary.open_conflicts}</strong></span>
            </div>
          </section>
        </div>
      </StateBoundary>
    </div>
  );
};
