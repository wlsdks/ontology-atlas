import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { useTicketsRule } from '@/shared/lib/tickets/use-tickets-rule';
import { Button } from '@/shared/ui';
import { textPressClass, TextPress } from '@/shared/ui/controls/text-press';
import { Link } from '@/shared/ui/routing/link';
import { PaperTicket } from '@/shared/ui/paper-ticket/paper-ticket';
import { useToast } from '@/shared/ui/toast/toast';

import { useReadsConnected } from '../../model/use-reads-connected';
import { OpenedHead } from '../opened/OpenedHead';

const HOLDS = ['asked', 'scope', 'mustNot', 'doneWhen', 'left'] as const;
const CAP = 'text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]';
const SECONDARY = 'text-[color:var(--color-text-secondary)]';

/** No ticket yet: what one holds, and the rule that has the agents of this project write them. */
export function FirstScreen({ root, withoutTicket, onWrite, onWithoutTicket }: { root: string; withoutTicket: number; onWrite: () => void; onWithoutTicket: () => void }) {
  const t = useTranslations('tickets.first');
  return (
    <div data-testid="tickets-empty" className="m-auto w-full max-w-[67.5rem] pb-10">
      <OpenedHead title={t('title')} lede={t('lede')} />
      <PaperTicket
        testId="tickets-first"
        className="mt-4.5 [--ticket-stub-w:min(400px,42%)]"
        isTorn={false}
        isTearing={false}
        lines={[
          {
            key: 'first',
            starts: 'ticket',
            ends: 'ticket',
            promise: (
              <>
                <h3 className={`${CAP} mb-2.5`}>{t('holds')}</h3>
                <dl>
                  {HOLDS.map((part) => (
                    <div key={part} className="grid grid-cols-[minmax(0,7.75rem)_minmax(0,1fr)] gap-x-2 border-t border-[color:var(--color-border-soft)] py-2.5">
                      <dt className="text-body-lg leading-body-lg">{t(`parts.${part}`)}</dt>
                      <dd className="text-body leading-body-lg text-[color:var(--color-text-tertiary)]">{t(`says.${part}`)}</dd>
                    </div>
                  ))}
                </dl>
              </>
            ),
            result: <Rule root={root} onWrite={onWrite} />,
          },
        ]}
      />
      {withoutTicket > 0 ? <p className={`mt-6 text-body-lg leading-body-lg ${SECONDARY}`}>{t.rich('without', { count: withoutTicket, see: () => <TextPress data-testid="tickets-first-without" onClick={onWithoutTicket} className="ml-1.5 inline-flex">{t('seeWithout')}</TextPress> })}</p> : null}
    </div>
  );
}

function Rule({ root, onWrite }: { root: string; onWrite: () => void }) {
  const t = useTranslations('tickets.first');
  const toast = useToast();
  const { rule, add } = useTicketsRule(root);
  const [isAdding, setAdding] = useState(false);
  const [refused, setRefused] = useState<'file-changed' | 'failed' | null>(null);
  const press = async () => {
    setAdding(true);
    const came = await add();
    setAdding(false);
    setRefused(came === 'added' ? null : came);
    if (came === 'added' && rule?.kind === 'read') toast.show(t('added', { file: joined(rule.files) }), 'success');
  };
  // At most two: AGENTS.md, and CLAUDE.md where it does not import that one.
  const joined = ([first = '', second]: string[]) => (second === undefined ? first : t.markup('both', { first: () => first, second: () => second }));
  const path = (name: string) => <span className="font-mono text-body">{name}</span>;
  const file = ([first = '', second]: string[]) => () => (second === undefined ? path(first) : t.rich('both', { first: () => path(first), second: () => path(second) }));
  const write = <Button variant="ghost" data-testid="tickets-first-write" onClick={onWrite}>{t('write')}</Button>;
  return (
    <div className="flex h-full flex-col">
      <h3 className={CAP}>{t('add')}</h3>
      {rule?.kind === 'read' && rule.files.length > 0 ? (
        <>
          <p className={`mb-3.5 mt-1 text-body-lg leading-body-lg ${SECONDARY}`}>{t.rich(rule.isNew ? 'addsNew' : 'adds', { file: file(rule.files) })}{rule.havingIt.length > 0 ? <> {t.rich('have', { file: file(rule.havingIt) })}</> : null}</p>
          <pre data-testid="tickets-rule-text" tabIndex={0} aria-label={t('text')} className="atlas-scroll-quiet max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] px-4 py-3 font-mono text-code leading-code outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]">{rule.text.trimEnd()}</pre>
          <p className="mt-3 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('isARequest')}</p>
          {refused ? <p role="alert" className="mt-2 text-body leading-body text-[color:var(--color-danger-text)]">{t(refused, { file: joined(rule.files) })}</p> : null}
          <div className="mt-auto flex flex-wrap gap-2 pt-5">
            <Button data-testid="tickets-rule-add" busy={isAdding} busyLabel={t('adding')} onClick={() => void press()}>{t('addTo', { file: joined(rule.files) })}</Button>
            {write}
          </div>
          <NeedsAtlas root={root} />
        </>
      ) : rule ? (
        <>
          <p data-testid="tickets-rule-says" className={`mt-1 text-body-lg leading-body-lg ${SECONDARY}`}>{rule.kind === 'unread' ? t('ruleUnread') : rule.kind === 'read' ? t.rich('already', { file: file(rule.havingIt) }) : t.rich('fileUnread', { file: file([rule.file]) })}</p>
          <div className="mt-auto flex gap-2 pt-5"><Button variant="outline" data-testid="tickets-first-write" onClick={onWrite}>{t('write')}</Button></div>
          <NeedsAtlas root={root} />
        </>
      ) : null}
    </div>
  );
}

/** The rule asks for tickets, and only an agent that has Atlas's tools can write one. Silent where such a connection is read. */
function NeedsAtlas({ root }: { root: string }) {
  const t = useTranslations('tickets.first');
  if (useReadsConnected(root) !== false) return null;
  return (
    <p data-testid="tickets-needs-atlas" className="mt-3 text-body leading-body text-[color:var(--color-text-tertiary)]">
      {t('needsAtlas')} <Link to="/$locale/agents/" search={{ tab: 'mcp' }} className={textPressClass({ className: 'ml-1 inline-flex' })}>{t('connect')}</Link>
    </p>
  );
}
