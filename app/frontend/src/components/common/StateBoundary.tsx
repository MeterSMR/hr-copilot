import React from 'react';
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';
import { ViewStateMode } from '../../types/contracts';

interface StateBoundaryProps {
  mode: ViewStateMode;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  errorTitle?: string;
  errorDescription?: string;
  onRetry?: () => void;
  children: React.ReactNode;
}

export const StateBoundary: React.FC<StateBoundaryProps> = ({
  mode,
  emptyTitle = '暂无数据',
  emptyDescription = '当前条件下没有可展示的记录，可调整筛选条件或稍后再试。',
  emptyActionLabel,
  onEmptyAction,
  errorTitle = '数据加载遇到问题',
  errorDescription = '连接本地服务超时或数据校验未通过，请重试或切换到回放模式。',
  onRetry,
  children,
}) => {
  if (mode === 'loading') {
    return (
      <div className="card" aria-busy="true" aria-label="正在加载">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="skeleton" style={{ height: 22, width: '34%' }} />
          <div className="skeleton" style={{ height: 14, width: '58%' }} />
          <div className="grid-3" style={{ marginTop: 8 }}>
            <div className="skeleton" style={{ height: 84 }} />
            <div className="skeleton" style={{ height: 84 }} />
            <div className="skeleton" style={{ height: 84 }} />
          </div>
          <div className="skeleton" style={{ height: 160, marginTop: 6 }} />
        </div>
      </div>
    );
  }

  if (mode === 'empty') {
    return (
      <div
        className="card"
        style={{
          padding: '56px 24px',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div
          style={{
            width: 48,
            height: 48,
            borderRadius: 14,
            background: 'var(--fill-2)',
            color: 'var(--label-2)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Inbox size={22} strokeWidth={1.75} />
        </div>
        <div style={{ fontSize: 'var(--text-title-3)', fontWeight: 600 }}>{emptyTitle}</div>
        <div style={{ maxWidth: 420, color: 'var(--label-2)', fontSize: 'var(--text-callout)' }}>
          {emptyDescription}
        </div>
        {emptyActionLabel && onEmptyAction && (
          <button type="button" className="btn btn--tinted" onClick={onEmptyAction} style={{ marginTop: 6 }}>
            {emptyActionLabel}
          </button>
        )}
      </div>
    );
  }

  if (mode === 'error') {
    return (
      <div
        className="card"
        style={{
          padding: '52px 24px',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div
          style={{
            width: 48,
            height: 48,
            borderRadius: 14,
            background: 'var(--danger-bg)',
            color: 'var(--danger-fg)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <AlertCircle size={22} strokeWidth={1.75} />
        </div>
        <div style={{ fontSize: 'var(--text-title-3)', fontWeight: 600 }}>{errorTitle}</div>
        <div style={{ maxWidth: 440, color: 'var(--label-2)', fontSize: 'var(--text-callout)' }}>
          {errorDescription}
        </div>
        {onRetry && (
          <button type="button" className="btn btn--prominent" onClick={onRetry} style={{ marginTop: 6 }}>
            <RefreshCw size={15} strokeWidth={1.75} />
            <span>重新加载</span>
          </button>
        )}
      </div>
    );
  }

  return <>{children}</>;
};
