import { useTranslations } from 'use-intl';

import type { Account } from '../../model/sheet/sheet-lists';
import { readableQuote } from '../../model/document-panel';

/** One account: whose answer, when and how it is known, over its words. `lead` stands over them instead of the answer. */
export function AccountLine({ account, lead }: { account: Account | null; lead?: string }) {
  const t = useTranslations('organization');
  const claim = account?.claim ?? null;
  const facts = [lead ? null : account?.answer, claim ? t('map.sheet.known', { basis: claim.basis, date: claim.when }) : null].filter((fact): fact is string => Boolean(fact));
  return (
    <p className="min-w-0 max-w-full">
      {lead ? <span className="block break-words tabular-nums text-[color:var(--color-text-secondary)]">{lead}</span> : null}
      <span className="block break-words tabular-nums text-[color:var(--color-text-tertiary)]">{facts.join(', ')}</span>
      {claim?.quote ? <q className="line-clamp-3 break-words text-[color:var(--color-text-secondary)]">{readableQuote(claim.quote)}</q> : null}
    </p>
  );
}
