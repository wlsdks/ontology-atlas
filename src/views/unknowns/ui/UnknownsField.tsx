import type { CSSProperties, KeyboardEvent, Ref } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { OntologyMapKindGlyph } from '@/shared/ui';

import type { FieldRow } from '../model/unknowns-field';
import { statementKey } from '../model/settle-batch';
import { unknownKey } from '../model/unknown-figures';
import { StateMark } from './state-marks';
import styles from './unknowns-pipeline.module.css';

/** How one dot is drawn: the next turn's input, in flight, set aside by the last turn, or waiting. */
export type DotState = 'batch' | 'flying' | 'aside' | 'waiting';

/** A dashed domain glyph for the concepts no domain holds. */
function NoDomainGlyph() {
  return (
    <svg aria-hidden width={12} height={12} viewBox="0 0 12 12" className="flex-none text-[color:var(--color-text-quaternary)]">
      <rect x="1" y="3" width="10" height="6" rx="1.4" fill="none" stroke="currentColor" strokeDasharray="1.6 1.4" />
    </svg>
  );
}

/** Arrow keys walk the clusters in reading order, so the field is one tab stop. */
function moveAcrossClusters(event: KeyboardEvent<HTMLDivElement>) {
  const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
  if (step === 0) return;
  const clusters = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-cluster]')];
  const at = clusters.indexOf(document.activeElement as HTMLButtonElement);
  const next = clusters[Math.min(clusters.length - 1, Math.max(0, at + step))];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

/**
 * Every Not read yet line as a dot, one row per domain and one cluster per concept, so how much is
 * unknown and where reads as length. The next turn's lines are filled in the accent; pressing a
 * cluster puts that concept first in the next turn.
 */
export function UnknownsField({
  rows,
  count,
  listed,
  onPickFigure,
  selectedSlug,
  dotState,
  domainTitle,
  conceptTitle,
  onPickConcept,
  domainsRef,
}: {
  rows: readonly FieldRow[];
  count: number;
  /** The list below shows this figure's lines. */
  listed: boolean;
  onPickFigure: () => void;
  selectedSlug: string | null;
  dotState: (key: string, statement: string) => DotState;
  domainTitle: (domain: string) => string;
  conceptTitle: (slug: string) => string;
  onPickConcept: (slug: string) => void;
  domainsRef: Ref<HTMLDivElement>;
}) {
  const t = useTranslations('unknowns');
  const focusSlug = selectedSlug ?? rows[0]?.clusters[0]?.slug ?? null;
  return (
    <div className="min-w-0" data-testid="unknowns-field">
      <button
        type="button"
        data-testid="unknowns-figure-unread"
        data-count={count}
        aria-pressed={listed}
        onClick={onPickFigure}
        className={styles.fieldHead}
      >
        <StateMark shape="hollow" size={14} className="self-center" />
        <span className="text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('figureUnread')}</span>
        <span className="font-mono text-display leading-display font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">{count}</span>
        {listed && count > 0 ? <span className="ml-1 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('listed')}</span> : null}
      </button>
      <div ref={domainsRef} role="group" aria-label={t('figureUnread')} className={styles.domains} onKeyDown={moveAcrossClusters}>
        {rows.map((row, order) => (
          <div
            key={row.domain ?? ''}
            data-testid="unknowns-field-domain"
            data-domain={row.domain ?? ''}
            className={styles.domainRow}
            style={{ '--row-order': order } as CSSProperties}
          >
            <p className={cn(styles.domainName, 'text-label leading-label text-[color:var(--color-text-tertiary)]')}>
              {row.domain ? <OntologyMapKindGlyph kind="domain" size={12} className="flex-none" /> : <NoDomainGlyph />}
              <span className="min-w-0 truncate">{row.domain ? domainTitle(row.domain) : t('noDomain')}</span>
              <span className="ml-auto flex-none font-mono tabular-nums text-[color:var(--color-text-quaternary)]">{row.lines}</span>
            </p>
            <div className={styles.clusters}>
              {row.clusters.map((cluster) => {
                const label = t('clusterLines', { concept: conceptTitle(cluster.slug), count: cluster.rows.length });
                return (
                  <button
                    key={cluster.slug}
                    type="button"
                    data-cluster={cluster.slug}
                    data-testid="unknowns-cluster"
                    aria-pressed={cluster.slug === selectedSlug}
                    aria-label={label}
                    title={label}
                    tabIndex={cluster.slug === focusSlug ? 0 : -1}
                    onClick={() => onPickConcept(cluster.slug)}
                    className={styles.cluster}
                  >
                    {cluster.rows.map((line) => (
                      <span key={unknownKey(line)} data-dot={dotState(unknownKey(line), statementKey(line))} className={styles.dot} />
                    ))}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

