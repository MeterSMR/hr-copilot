import React from 'react';

export type BadgeTone = 'info' | 'success' | 'warn' | 'danger' | 'neutral';

interface BadgeProps {
  tone?: BadgeTone;
  icon?: React.ReactNode;
  children: React.ReactNode;
}

export const Badge: React.FC<BadgeProps> = ({ tone = 'neutral', icon, children }) => {
  return (
    <span className={`badge badge--${tone}`}>
      {icon}
      <span>{children}</span>
    </span>
  );
};
