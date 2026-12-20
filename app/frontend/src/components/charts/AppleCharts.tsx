import React from 'react';

export interface BarDatum {
  label: string;
  value: number;
  displayValue: string;
  subLabel?: string;
  tone?: 'accent' | 'green' | 'orange' | 'red' | 'gray';
}

const TONE_FILL: Record<NonNullable<BarDatum['tone']>, string> = {
  accent: 'var(--accent-fill)',
  green: 'var(--success-fg)',
  orange: 'var(--warn-fg)',
  red: 'var(--danger-fg)',
  gray: 'var(--gray)',
};

export const HorizontalBarChart: React.FC<{
  data: BarDatum[];
  max?: number;
  ariaLabel: string;
}> = ({ data, max, ariaLabel }) => {
  const maxVal = max ?? Math.max(...data.map((d) => d.value), 1);

  return (
    <div role="img" aria-label={ariaLabel} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {data.map((item) => {
        const pct = Math.max(2, Math.min(100, (item.value / maxVal) * 100));
        const fill = TONE_FILL[item.tone ?? 'accent'];
        return (
          <div key={item.label} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <span style={{ fontSize: 'var(--text-callout)', fontWeight: 500 }}>
                  {item.label}
                </span>
                {item.subLabel && (
                  <span style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)', fontWeight: 400 }}>
                    {item.subLabel}
                  </span>
                )}
              </div>
              <span className="tabular-nums" style={{ fontSize: 'var(--text-callout)', fontWeight: 600, flexShrink: 0 }}>
                {item.displayValue}
              </span>
            </div>
            <div
              style={{
                height: 8,
                borderRadius: 999,
                background: 'var(--fill-2)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${pct}%`,
                  height: '100%',
                  borderRadius: 999,
                  background: fill,
                  transition: 'width 0.35s var(--ease-sheet)',
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

export interface GroupedBarItem {
  label: string;
  primaryValue: number;
  primaryText: string;
  secondaryValue: number;
  secondaryText: string;
}

export const VerticalComparisonChart: React.FC<{
  items: GroupedBarItem[];
  primaryName: string;
  secondaryName: string;
  max?: number;
  height?: number;
}> = ({ items, primaryName, secondaryName, max = 100, height = 190 }) => {
  const width = 560;
  const padX = 36;
  const padTop = 22;
  const padBottom = 34;
  const chartH = height - padTop - padBottom;
  const groupW = (width - padX * 2) / Math.max(items.length, 1);
  const barW = Math.min(24, Math.max(12, groupW * 0.28));

  return (
    <div>
      <div style={{ display: 'flex', gap: 18, marginBottom: 10, fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 3, background: 'var(--accent-fill)', display: 'inline-block' }} />
          {primaryName}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 3, background: 'var(--success-fg)', display: 'inline-block' }} />
          {secondaryName}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
        role="img"
        aria-label={`${primaryName}与${secondaryName}对比图`}
      >
        {[0, 0.5, 1].map((ratio) => {
          const y = padTop + chartH * (1 - ratio);
          return (
            <g key={ratio}>
              <line
                x1={padX}
                x2={width - padX + 10}
                y1={y}
                y2={y}
                stroke="var(--separator)"
                strokeWidth={0.75}
                strokeDasharray={ratio === 0 ? undefined : '3 3'}
              />
              <text
                x={padX - 8}
                y={y + 4}
                textAnchor="end"
                fontSize={10}
                fill="var(--label-2)"
                className="tabular-nums"
              >
                {Math.round(max * ratio)}
              </text>
            </g>
          );
        })}
        {items.map((it, idx) => {
          const cx = padX + idx * groupW + groupW / 2;
          const h1 = (Math.min(max, Math.max(0, it.primaryValue)) / max) * chartH;
          const h2 = (Math.min(max, Math.max(0, it.secondaryValue)) / max) * chartH;
          const x1 = cx - barW - 3;
          const x2 = cx + 3;
          const y1 = padTop + chartH - h1;
          const y2 = padTop + chartH - h2;
          return (
            <g key={it.label}>
              <rect x={x1} y={y1} width={barW} height={Math.max(2, h1)} rx={5} fill="var(--accent-fill)" />
              <text x={x1 + barW / 2} y={y1 - 5} textAnchor="middle" fontSize={10} fontWeight={600} fill="var(--label)" className="tabular-nums">
                {it.primaryText}
              </text>
              <rect x={x2} y={y2} width={barW} height={Math.max(2, h2)} rx={5} fill="var(--success-fg)" />
              <text x={x2 + barW / 2} y={y2 - 5} textAnchor="middle" fontSize={10} fontWeight={600} fill="var(--label)" className="tabular-nums">
                {it.secondaryText}
              </text>
              <text x={cx} y={height - 10} textAnchor="middle" fontSize={11} fontWeight={500} fill="var(--label-2)">
                {it.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
