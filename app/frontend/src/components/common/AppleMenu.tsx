import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface AppleMenuOption {
  value: string;
  label: string;
  sublabel?: string;
  group?: string;
  badgeText?: string;
}

interface AppleMenuProps {
  value: string;
  options: AppleMenuOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  icon?: React.ReactNode;
  triggerLabel?: string;
  avatarText?: string;
  iconOnly?: boolean;
  groupLabels?: Record<string, string>;
}

export const AppleMenu: React.FC<AppleMenuProps> = ({
  value,
  options,
  onChange,
  ariaLabel,
  icon,
  triggerLabel,
  avatarText,
  iconOnly = false,
  groupLabels = {},
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const current = options.find((o) => o.value === value);

  // Group options preserving order
  const groups: Array<{ key: string; title?: string; items: AppleMenuOption[] }> = [];
  for (const opt of options) {
    const key = opt.group ?? '_default';
    let grp = groups.find((g) => g.key === key);
    if (!grp) {
      grp = { key, title: groupLabels[key], items: [] };
      groups.push(grp);
    }
    grp.items.push(opt);
  }

  return (
    <div ref={wrapRef} className="apple-menu-wrap">
      <button
        type="button"
        className={`apple-menu-trigger ${iconOnly ? 'apple-menu-trigger--icon' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={ariaLabel}
        onClick={() => setOpen((v) => !v)}
      >
        {avatarText && <span className="apple-menu-avatar">{avatarText}</span>}
        {icon}
        {!iconOnly && <span>{triggerLabel ?? current?.label}</span>}
        {!iconOnly && <ChevronDown size={14} style={{ color: 'var(--label-2)' }} />}
      </button>

      {open && (
        <div className="apple-menu-popover glass" role="listbox" aria-label={ariaLabel}>
          {groups.map((grp, gIdx) => (
            <div key={grp.key}>
              {gIdx > 0 && <div className="apple-menu-divider" />}
              {grp.title && <div className="apple-menu-group-label">{grp.title}</div>}
              {grp.items.map((opt) => {
                const selected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className="apple-menu-item"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 'var(--text-callout)', fontWeight: selected ? 600 : 400 }}>
                        <span>{opt.label}</span>
                        {opt.badgeText && (
                          <span className="badge badge--info" style={{ fontSize: 11, padding: '1px 6px' }}>
                            {opt.badgeText}
                          </span>
                        )}
                      </div>
                      {opt.sublabel && (
                        <div style={{ fontSize: 'var(--text-caption-1)', color: 'var(--label-2)', marginTop: 2 }}>
                          {opt.sublabel}
                        </div>
                      )}
                    </div>
                    {selected && <Check size={15} strokeWidth={2.2} style={{ color: 'var(--accent-text)', flexShrink: 0 }} />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
