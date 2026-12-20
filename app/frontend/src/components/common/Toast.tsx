import React from 'react';
import { CheckCircle2, Info, AlertTriangle } from 'lucide-react';

export interface ToastItem {
  id: number;
  message: string;
  tone?: 'info' | 'success' | 'warn';
}

export const Toast: React.FC<{ toast: ToastItem | null }> = ({ toast }) => {
  if (!toast) return null;
  const Icon =
    toast.tone === 'success' ? CheckCircle2 : toast.tone === 'warn' ? AlertTriangle : Info;
  const iconColor =
    toast.tone === 'success'
      ? 'var(--success-fg)'
      : toast.tone === 'warn'
        ? 'var(--warn-fg)'
        : 'var(--accent-text)';

  return (
    <div className="toast-banner glass" role="status" aria-live="polite">
      <Icon size={16} strokeWidth={2} style={{ color: iconColor }} />
      <span>{toast.message}</span>
    </div>
  );
};
