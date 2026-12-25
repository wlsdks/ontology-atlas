import { useDayWords } from '@/shared/lib/organization/use-day-words';
import type { OverviewClaim, OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { holderOf } from '../model/standing-answers';
import { useClaimAge } from '../model/use-claim-age';
import { BasisMark } from './basis-mark';
import { ClaimSource } from './ClaimSource';

/** One claim: its basis mark, the speaker and their holder, the date and its age, the quote, and its source. */
export function ClaimLine({ claim, documents, titleOf }: {
  claim: OverviewClaim;
  documents: ReadonlyMap<string, OverviewDocument>;
  titleOf: (slug: string) => string;
}) {
  const dayWords = useDayWords();
  const age = useClaimAge()(claim.when);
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
        <span data-testid="organization-claim-when" className="tabular-nums">{dayWords(claim.when)}{age ? ` · ${age}` : ''}</span>
      </div>
      <p data-testid="organization-claim-quote" className="break-words text-body text-[color:var(--color-text-secondary)]">
        “{claim.quote}”
      </p>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 text-label">
        <ClaimSource claim={claim} />
      </div>
    </li>
  );
}
