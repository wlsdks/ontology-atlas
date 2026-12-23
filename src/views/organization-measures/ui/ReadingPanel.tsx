import { useEffect, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useSourceName } from '@/shared/lib/organization/use-source-name';
import type { MeasureReading } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { CloseButton, controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { BASIS_ICON } from '@/widgets/organization-measure';

const META = 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]';

/**
 * One reading opened from its dot or its row: the value, the day, how it is known and from whom,
 * the cases it rests on, the quote and its file, and the goal in Organization. Escape closes it.
 */
export function ReadingPanel({ reading, amount, date, goalSlug, takeFocus, onClose, handUndo }: {
  reading: MeasureReading;
  /** The value with the measure's unit. */
  amount: string;
  date: string;
  goalSlug: string;
  /** Opened from the keyboard: the panel takes the focus, so Tab walks it next. */
  takeFocus: boolean;
  onClose: () => void;
  /** This value is the last one added by hand on this page: its Undo. */
  handUndo?: () => void;
}) {
  const t = useTranslations('organization');
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    if (takeFocus) titleRef.current?.focus({ preventScroll: true });
  }, [takeFocus]);
  const Glyph = BASIS_ICON[reading.basis] ?? BASIS_ICON.written;
  const source = useSourceName()(reading.source);
  return (
    <section
      data-testid="measure-reading"
      aria-labelledby="measure-reading-title"
      className="flex min-w-0 flex-col gap-3 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-4 py-3"
    >
      <header className="flex min-w-0 items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3
            ref={titleRef}
            id="measure-reading-title"
            tabIndex={-1}
            data-testid="measure-reading-value"
            className="text-body-lg leading-body-lg tabular-nums outline-hidden font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
          >
            {amount}
          </h3>
          <p className={META}>
            <span data-testid="measure-reading-when">{date}</span>
            <span data-testid="measure-reading-basis" data-basis={reading.basis} className="inline-flex items-center gap-1.5">
              <Glyph size={12} strokeWidth={1.75} aria-hidden />
              {t(reading.basis)}
            </span>
            {reading.byTitle ?? reading.by ? <span data-testid="measure-reading-by" className="text-[color:var(--color-text-secondary)]">{reading.byTitle ?? reading.by}</span> : null}
            {reading.sample !== null ? <span data-testid="measure-reading-sample">{t('measures.sample', { n: reading.sample })}</span> : null}
            {reading.baseline ? <span>{t('measures.baseline')}</span> : null}
          </p>
        </div>
        <CloseButton label={t('close')} onClick={onClose} data-testid="measure-reading-close" />
      </header>
      {handUndo ? (
        <p data-testid="measure-reading-hand-line" className="flex flex-wrap items-center gap-x-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
          <span>{t('measures.addValue.handLine')}</span>
          <span aria-hidden>·</span>
          <button type="button" data-testid="measure-reading-hand-undo" onClick={handUndo} className={controlClass({ shape: 'link', size: 'sm', tone: 'accent' })}>
            {t('undo')}
          </button>
        </p>
      ) : null}
      <blockquote data-testid="measure-reading-quote" className="m-0 break-words text-body leading-body text-[color:var(--color-text-secondary)]">
        “{reading.quote}”
      </blockquote>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span data-testid="measure-reading-source" title={reading.source} className={cn('min-w-0 truncate text-label leading-label text-[color:var(--color-text-tertiary)]', source.file && 'font-mono')}>
          {source.name}
        </span>
        <Link
          to="/$locale/organization/"
          search={{ view: 'list', document: goalSlug }}
          data-testid="measure-reading-open-in-organization"
          className={controlClass({ shape: 'link', size: 'md', tone: 'accent' })}
        >
          {t('map.openInOrganization')}
        </Link>
      </div>
    </section>
  );
}
