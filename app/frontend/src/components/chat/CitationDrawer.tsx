import React from 'react';
import { AlertTriangle, Building2, ExternalLink, Globe, Scale } from 'lucide-react';
import { Citation } from '../../types/contracts';
import { Drawer } from '../common/Drawer';
import { Badge } from '../common/Badge';

interface CitationDrawerProps {
  citation: Citation | null;
  onClose: () => void;
}

export const CitationDrawer: React.FC<CitationDrawerProps> = ({ citation, onClose }) => {
  if (!citation) return null;

  const sourceLabel =
    citation.source_type === 'policy'
      ? '企业制度'
      : citation.source_type === 'law'
        ? '本地权威法规'
        : '联网官方来源';

  const renderHighlightedExcerpt = (text: string, highlight?: string) => {
    if (!highlight || !text.includes(highlight)) {
      return <span>{text}</span>;
    }
    const idx = text.indexOf(highlight);
    return (
      <>
        <span>{text.slice(0, idx)}</span>
        <mark
          style={{
            background: 'var(--warn-bg)',
            color: 'var(--label)',
            padding: '1px 4px',
            borderRadius: 4,
            fontWeight: 600,
          }}
        >
          {highlight}
        </mark>
        <span>{text.slice(idx + highlight.length)}</span>
      </>
    );
  };

  return (
    <Drawer
      open={Boolean(citation)}
      onClose={onClose}
      title={citation.title}
      subtitle={`${sourceLabel} · ${citation.article_no}`}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* 历史版本顶部警示 */}
        {(citation.is_historical || citation.version_or_date.includes('v2025.1')) && (
          <div
            className="card--subtle"
            style={{
              background: 'var(--warn-bg)',
              borderColor: 'var(--warn-fg)',
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
            }}
          >
            <AlertTriangle size={18} strokeWidth={1.75} style={{ color: 'var(--warn-fg)', flexShrink: 0, marginTop: 2 }} />
            <div style={{ fontSize: 'var(--text-callout)', color: 'var(--warn-fg)' }}>
              <strong>历史版本警示</strong>：当前展示的为已失效历史版本（{citation.version_or_date}），仅用于历史口径核对，日常办理请以现行有效版本为准。
            </div>
          </div>
        )}

        {/* 来源分类头卡片 */}
        <div className="card--subtle" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <Badge
              tone={
                citation.source_type === 'policy'
                  ? 'info'
                  : citation.source_type === 'law'
                    ? 'success'
                    : 'warn'
              }
              icon={
                citation.source_type === 'policy' ? (
                  <Building2 size={13} />
                ) : citation.source_type === 'law' ? (
                  <Scale size={13} />
                ) : (
                  <Globe size={13} />
                )
              }
            >
              {sourceLabel}
            </Badge>
            <span className="mono" style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
              {citation.doc_id ?? citation.law_id ?? '官网白名单命中'}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '92px 1fr', gap: '6px 12px', fontSize: 'var(--text-subhead)' }}>
            <span style={{ color: 'var(--label-2)' }}>条款 / 条号</span>
            <span style={{ fontWeight: 600 }}>{citation.article_no}</span>

            <span style={{ color: 'var(--label-2)' }}>
              {citation.source_type === 'law' ? '核验版本' : '版本 / 日期'}
            </span>
            <span>{citation.version_or_date}</span>

            {citation.effective_date && (
              <>
                <span style={{ color: 'var(--label-2)' }}>生效日期</span>
                <span>{citation.effective_date}</span>
              </>
            )}

            {citation.scope_summary && (
              <>
                <span style={{ color: 'var(--label-2)' }}>适用范围</span>
                <span>{citation.scope_summary}</span>
              </>
            )}
          </div>

          {citation.source_type === 'web' && citation.url && (
            <div style={{ marginTop: 4, paddingTop: 8, borderTop: '0.5px solid var(--separator)' }}>
              <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)', marginBottom: 4 }}>
                官方来源完整网址（已通过 9 域名白名单强校验）
              </div>
              <a
                href={citation.url}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  color: 'var(--accent-text)',
                  fontSize: 'var(--text-footnote)',
                  wordBreak: 'break-all',
                }}
              >
                <span>{citation.url}</span>
                <ExternalLink size={13} />
              </a>
            </div>
          )}
        </div>

        {/* 原文 / 摘要 */}
        <div>
          <div style={{ fontSize: 'var(--text-footnote)', fontWeight: 600, color: 'var(--label-2)', marginBottom: 8 }}>
            {citation.source_type === 'web' ? '命中的官网正文摘要' : '核验原文摘录（目标条款高亮）'}
          </div>
          <div
            className="card"
            style={{
              whiteSpace: 'pre-wrap',
              lineHeight: 1.7,
              fontSize: 'var(--text-callout)',
              border: '0.5px solid var(--separator)',
            }}
          >
            {renderHighlightedExcerpt(citation.excerpt, citation.highlight_phrase)}
          </div>
        </div>

        {citation.source_type === 'law' && (
          <div style={{ fontSize: 'var(--text-footnote)', color: 'var(--label-2)' }}>
            注：此处仅展示经人工核验的法条原文（statute_article），内部适用说明（guidance_note）不作为法条引用展示。
          </div>
        )}
      </div>
    </Drawer>
  );
};
