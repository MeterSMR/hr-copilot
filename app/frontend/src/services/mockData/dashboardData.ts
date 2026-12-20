import { DashboardOverview } from '../../types/contracts';

export const INITIAL_DASHBOARD_DATA: DashboardOverview = {
  is_synthetic: true,
  as_of_date: '2026-12-16',
  total_sessions: 312,
  self_resolve_rate_pct: 61.5,
  handoff_rate_pct: 18.9,
  helpful_rate_pct: 84.2,
  gap_fix_cycle_days: 4.8,
  path_metrics: [
    {
      path_name: '标准 RAG 路径 (A/B 类)',
      share_pct: 67.3,
      avg_cost_cny: 0.042,
      p95_latency_s: 5.4,
    },
    {
      path_name: '受控 Agent 路径 (C/D 类)',
      share_pct: 24.4,
      avg_cost_cny: 0.275,
      p95_latency_s: 14.2,
    },
    {
      path_name: 'S1/S2 前置拦截与直出 (F/范围外)',
      share_pct: 8.3,
      avg_cost_cny: 0.004,
      p95_latency_s: 0.7,
    },
  ],
  category_distribution: [
    { category: 'A', label: 'A · 单点事实', count: 86, pct: 27.6 },
    { category: 'B', label: 'B · 条件适用', count: 98, pct: 31.4 },
    { category: 'C', label: 'C · 个人试算', count: 47, pct: 15.1 },
    { category: 'D', label: 'D · 制度 vs 法规', count: 29, pct: 9.3 },
    { category: 'E', label: 'E · 无依据', count: 26, pct: 8.3 },
    { category: 'F', label: 'F · 敏感/越权', count: 16, pct: 5.1 },
    { category: 'OOS', label: '范围外（非 HR）', count: 10, pct: 3.2 },
  ],
  operational_summary: {
    pending_tickets: 5,
    replied_tickets: 1,
    open_gaps: 3,
    adopted_gaps: 1,
    open_conflicts: 10,
  },
};
