import { useFormatter, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { OverviewClaim, OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { holderOf } from '../model/organization-lists';
import { BasisMark } from './basis-mark';

const fileName = (path: string) => path.split('/').pop() ?? path;

/** One claim: its basis mark, the speaker and their holder, the date and its age, the quote, and its source. */
export function ClaimLine({ claim, documents, titleOf }: {
  claim: OverviewClaim;
  documents: ReadonlyMap<string, OverviewDocument>;
  titleOf: (slug: string) => string;
}) {
  const t = useTranslations('organization');
  const format = useFormatter();
  const when = new Date(`${claim.when}T00:00:00`);
  const age = Number.isNaN(when.getTime()) ? null : format.relativeTime(when, { now: new Date() });
  const holder = claim.by ? holderOf(documents, claim.by) : '';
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
        <Link
          to="/$locale/library/"
          search={{ tab: 'sources' }}
          data-testid="organization-claim-source"
          title={claim.source}
          className={cn(controlClass({ shape: 'link', size: 'md', tone: 'accent' }), 'font-mono')}
        >
          {fileName(claim.source)}
        </Link>
        {claim.quoteChecked ? null : (
          <span data-testid="organization-claim-unchecked" className="text-[color:var(--color-status-warning)]">{t('quoteUnchecked')}</span>
        )}
      </div>
    </li>
  );
}
