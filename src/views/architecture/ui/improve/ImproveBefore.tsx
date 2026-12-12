import { useId, type ReactNode } from 'react';

import { HARNESS_IMPROVE_KINDS } from '@/shared/lib/harness-improve/tauri-harness-improve';

import { ImproveFirstCheckNotice } from './ImproveFirstCheckNotice';
import type { ImproveT } from './improve-text';

const PROSE = 'max-w-[var(--measure-prose)] text-body text-[color:var(--color-text-secondary)]';

/** The five patterns a check raises a proposal from, and the bar a pattern must clear. */
export function ImproveLooksFor({ t }: { t: ImproveT }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} data-testid="harness-improve-looks-for" className="flex flex-col gap-2">
      <h3 id={titleId} className="text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]">
        {t('before.looksFor')}
      </h3>
      <ul className="flex flex-col gap-1.5">
        {HARNESS_IMPROVE_KINDS.map((kind) => (
          <li key={kind} data-kind={kind} className="flex gap-2.5 text-body text-[color:var(--color-text-primary)]">
            <span aria-hidden className="mt-[0.6em] size-1 flex-none rounded-full bg-[color:var(--color-text-tertiary)]" />
            <span className="min-w-0">{t(`kinds.${kind}.trigger`)}</span>
          </li>
        ))}
      </ul>
      <p className="max-w-[var(--measure-prose)] text-label text-[color:var(--color-text-tertiary)]">{t('before.looksForNote')}</p>
    </section>
  );
}

/**
 * Before the first check ends: what happens next, the first-check notice (whose render lets the
 * first check start), Check now and the interval, then what a check looks for.
 */
export function ImproveBefore({
  status,
  onNoticeRendered,
  t,
}: {
  status: ReactNode;
  onNoticeRendered: (() => void) | null;
  t: ImproveT;
}) {
  return (
    <div data-testid="harness-improve-before" className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <p className={PROSE}>{t('before.body')}</p>
        <ImproveFirstCheckNotice onRendered={onNoticeRendered} />
        {status}
      </div>
      <ImproveLooksFor t={t} />
    </div>
  );
}
