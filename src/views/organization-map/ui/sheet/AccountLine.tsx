import { useTranslations } from 'use-intl';

import type { Account } from '../../model/sheet/sheet-lists';
import { readableQuote } from '../../model/document-panel';

/** One account: whose answer, when and how it is known, over its words. `lead` stands for the answer. */
export function AccountLine({ account, lead }: { account: Account | null; lead?: string }) {
  const t = useTranslations('organization');
  const claim = account?.claim ?? null;
  const facts = [lead ?? account?.answer, claim?.when, claim ? t(claim.basis) : null].filter((fact): fact is string => Boolean(fact));
  return (
    <p className="min-w-0 max-w-full">
      <span className="block break-words tabular-nums text-[color:var(--color-text-tertiary)]">{facts.join(', ')}</span>
      {claim?.quote ? <q className="line-clamp-3 break-words text-[color:var(--color-text-secondary)]">{readableQuote(claim.quote)}</q> : null}
    </p>
  );
}
