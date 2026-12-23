import { useState } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';

import { cn } from '@/shared/lib/cn';
import { useSourceName } from '@/shared/lib/organization/use-source-name';
import type { OverviewClaim, OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { controlClass } from '@/shared/ui';

import { holderOf } from '../model/standing-answers';
import { BasisMark } from './basis-mark';
import { SourceQuoteDialog } from './SourceQuoteDialog';

/** The open dialog with the folder it reads from; mounted only while open, so a closed line reads no vault. */
function OpenSourceQuote({ source, quote, onClose }: { source: string; quote: string; onClose: () => void }) {
  const vault = useLocalVaultState('handle');
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  return <SourceQuoteDialog open onClose={onClose} rootPath={rootPath} source={source} quote={quote} />;
}

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** An age between one and two years is told in months: rounded to years, a year and a half would read as two. */
const ageIn = (when: Date, now: Date) => {
  const ageMs = now.getTime() - when.getTime();
  return ageMs >= YEAR_MS && ageMs < 2 * YEAR_MS ? { now, unit: 'month' as const } : { now };
};

/** One claim: its basis mark, the speaker and their holder, the date and its age, the quote, and its source. */
export function ClaimLine({ claim, documents, titleOf }: {
  claim: OverviewClaim;
  documents: ReadonlyMap<string, OverviewDocument>;
  titleOf: (slug: string) => string;
}) {
  const t = useTranslations('organization');
  const format = useFormatter();
  const when = new Date(`${claim.when}T00:00:00`);
  const age = Number.isNaN(when.getTime()) ? null : format.relativeTime(when, ageIn(when, new Date()));
  const holder = claim.by ? holderOf(documents, claim.by) : '';
  const source = useSourceName()(claim.source);
  const [sourceOpen, setSourceOpen] = useState(false);
  return (
    <li data-testid="organization-claim" data-basis={claim.basis} className="flex min-w-0 flex-col gap-0.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-label text-[color:var(--color-text-tertiary)]">
        <BasisMark basis={claim.basis} />
        {claim.by ? (
          <span data-testid="organization-claim-speaker" className="text-[color:var(--color-text-secondary)]">
            {titleOf(claim.by)}{holder ? ` · ${holder}` : ''}
          </span>
        ) : null}
        <span data-testid="organization-claim-when" className="tabular-nums">{claim.when}{age ? ` · ${age}` : ''}</span>
      </div>
      <p data-testid="organization-claim-quote" className="break-words text-body text-[color:var(--color-text-secondary)]">
        “{claim.quote}”
      </p>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 text-label">
        <button
          type="button"
          data-testid="organization-claim-source"
          title={claim.source}
          aria-haspopup="dialog"
          onClick={() => setSourceOpen(true)}
          className={cn(controlClass({ shape: 'link', size: 'md', tone: 'accent' }), source.file && 'font-mono')}
        >
          {source.name}
        </button>
        {claim.quoteChecked ? null : (
          <span data-testid="organization-claim-unchecked" className="text-[color:var(--color-status-warning)]">{t('quoteUnchecked')}</span>
        )}
      </div>
      {sourceOpen ? <OpenSourceQuote source={claim.source} quote={claim.quote} onClose={() => setSourceOpen(false)} /> : null}
    </li>
  );
}
