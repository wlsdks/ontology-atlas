import { Fragment } from 'react';
import { useTranslations } from 'use-intl';

import type { OpenedTicket } from '@/shared/contract/tickets';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';

import type { TicketWords } from '../use-ticket-words';

const PARTS = ['scope', 'mustNotPlaces', 'doneWhen'] as const;

/** The three things an agent sets as it begins: what is written of each, and a blank line where nothing is yet. */
export function SetOnStub({ ticket, words }: { ticket?: Pick<OpenedTicket, 'mayChange' | 'widened' | 'mustNot' | 'doneWhen'>; words: TicketWords }) {
  const t = useTranslations('tickets');
  const written: Record<(typeof PARTS)[number], string[]> = {
    scope: ticket ? [...ticket.mayChange, ...ticket.widened.flatMap(({ places }) => places)].map(words.place) : [],
    mustNotPlaces: ticket?.mustNot.map((each) => (each.kind === 'words' ? each.words : words.place(each.place))) ?? [],
    doneWhen: ticket?.doneWhen.map(({ text }) => text) ?? [],
  };
  return PARTS.map((part) => (
    <Fragment key={part}>
      <h4 className="mt-1.5 flex h-6 items-center text-body leading-body text-[color:var(--color-text-tertiary)]">{t(part)}</h4>
      {written[part].length > 0 ? (
        <ul className="pb-2">{written[part].map((text) => <li key={text} className="break-words py-0.75 text-body-lg leading-body-lg"><AuthoredText text={text} codeClassName="font-mono text-body" /></li>)}</ul>
      ) : (
        <div className="paper-ticket-blank mb-3.5 mt-4.25" />
      )}
    </Fragment>
  ));
}
