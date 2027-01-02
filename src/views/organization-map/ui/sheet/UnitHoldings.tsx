import { Fragment } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui';
import { DocumentMark, type OrganizationMapDocument } from '@/widgets/organization-map';

import type { Holding } from '../../model/sheet/unit-holdings';
import { AccountLine } from './AccountLine';
import { Answers } from './SheetLists';

const NAME = controlClass({ shape: 'link', size: 'sm', hoverInk: 'strong', className: 'h-auto min-w-0 max-w-full justify-start whitespace-normal break-words p-0 text-left text-body leading-body' });

/** What a pressed unit holds, what needs an eye first. */
export function UnitHoldings({ holdings, late, relationLabel, arrivingLabel, onSelect }: {
  holdings: readonly Holding[];
  /** The due day and the days since, in words, of a promise past its day. */
  late: (slug: string) => string | null;
  relationLabel: (says: string) => string;
  /** A relation read from the end it arrives at. */
  arrivingLabel: (says: string) => string;
  onSelect: (slug: string) => void;
}) {
  const t = useTranslations('organization');
  const named = (document: OrganizationMapDocument, className: string) => (
    <button type="button" key={document.slug} data-testid="organization-sheet-holding-name" data-slug={document.slug} onClick={() => onSelect(document.slug)} className={cn(NAME, className)}>{document.title}</button>
  );
  return (
    <ul data-testid="organization-sheet-holdings" className="flex flex-col gap-4">
      {holdings.map(({ document, differing, lines }) => {
        const due = document.pastDue ? late(document.slug) : null;
        return (
          <li key={document.slug} className="flex gap-2">
            <DocumentMark type={document.type} size={18} sign={differing.length > 0 ? 'differs' : document.pastDue ? 'pastDue' : null} className="mt-px flex-none" />
            <div className="flex min-w-0 flex-1 flex-col items-start">
              <span className="sr-only">{t(`types.${document.type}`)}, </span>
              {named(document, 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]')}
              {differing.map(({ says, accounts }) => (
                <div key={says} className="flex min-w-0 max-w-full flex-col gap-2">
                  <p className="text-[color:var(--color-text-primary)]"><Answers accounts={accounts} /></p>
                  {accounts.map((account, at) => <AccountLine key={at} account={account} />)}
                </div>
              ))}
              {due || lines.length > 0 ? (
                <dl className={cn('flex w-full flex-col gap-0.5', differing.length > 0 ? 'mt-2' : 'mt-0.5')}>
                  {due ? <Line label={relationLabel('due')}><span className="py-0.5 text-[color:var(--organization-map-past-due)]">{due}</span></Line> : null}
                  {lines.map((line) => (
                    <Line key={`${line.says} ${line.isOutgoing}`} label={line.isOutgoing ? relationLabel(line.says) : arrivingLabel(line.says)}>
                      {line.ends.map(({ document: other, accounts }) => (
                        <Fragment key={other.slug}>
                          {named(other, 'text-[color:var(--color-text-secondary)]')}
                          {accounts ? <span className="text-[color:var(--color-text-tertiary)]"><Answers accounts={accounts} /></span> : null}
                        </Fragment>
                      ))}
                    </Line>
                  ))}
                </dl>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-22 flex-none break-words pt-0.5 text-[color:var(--color-text-tertiary)] [word-break:keep-all]">{label}</dt>
      <dd className="flex min-w-0 flex-1 flex-col items-start">{children}</dd>
    </div>
  );
}
