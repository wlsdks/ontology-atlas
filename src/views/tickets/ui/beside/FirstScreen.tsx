import { type MouseEvent, type ReactNode, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { TicketsRuleOutput } from '@/shared/contract/tickets';
import { firstPress } from '@/shared/lib/first-press';
import { useTicketsRule } from '@/shared/lib/tickets/use-tickets-rule';
import { Button, buttonVariants } from '@/shared/ui';
import { textPressClass, TextPress } from '@/shared/ui/controls/text-press';
import { Link } from '@/shared/ui/routing/link';
import { PaperTicket } from '@/shared/ui/paper-ticket/paper-ticket';
import { useToast } from '@/shared/ui/toast/toast';

import { useReadsConnected } from '../../model/use-reads-connected';
import { OpenedHead } from '../opened/OpenedHead';

const HOLDS = ['asked', 'scope', 'mustNot', 'doneWhen', 'left'] as const;
const CAP = 'text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]';
const LINES = 'atlas-scroll-quiet max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] px-4 py-3 font-mono text-code leading-code outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
const SECONDARY = 'text-[color:var(--color-text-secondary)]';

/** These stand where the press that added the rule was: the second press of a double click is not for them. */
const notOnSecondPress = (event: MouseEvent) => {
  if (event.detail > 1) event.preventDefault();
};

/** The names of one or two files: AGENTS.md, and CLAUDE.md where it does not import that one. */
function useFileNames() {
  const t = useTranslations('tickets.first');
  const path = (name: string) => <span className="font-mono text-body">{name}</span>;
  return {
    joined: ([first = '', second]: string[]): string => (second === undefined ? first : t.markup('both', { first: () => first, second: () => second })),
    file: ([first = '', second]: string[]) => (): ReactNode => (second === undefined ? path(first) : t.rich('both', { first: () => path(first), second: () => path(second) })),
  };
}

/** Names the one notice of the rule, so that an Undo on the page takes the offer of the notice with it. */
const RULE_OFFER = 'tickets-rule';
/** A file of the project changed, so its Undo stays as long as that of a ticket. */
const UNDO_STAYS_MS = 30_000;

/** Takes the rule out of the files again that the press added it to, and says what became of it. */
function useTakingBack(takeBack: ReturnType<typeof useTicketsRule>['takeBack']) {
  const t = useTranslations('tickets.first');
  const toast = useToast();
  const { joined } = useFileNames();
  const [isTaking, setTaking] = useState(false);
  const take = async (files: string[]) => {
    setTaking(true);
    const came = await takeBack();
    setTaking(false);
    if (came.kind !== 'taken-back') toast.show(t(`undo.${came.kind}`, { file: joined(files) }), 'error', undefined, { offer: RULE_OFFER });
    else if (came.left.length > 0) toast.show(t('undo.partly', { file: joined(came.from), left: joined(came.left) }), 'warning', undefined, { offer: RULE_OFFER });
    else toast.show(t('undo.done', { file: joined(came.from) }), 'success', undefined, { offer: RULE_OFFER });
  };
  return { isTaking, take: (files: string[]) => void take(files) };
}

/** No ticket yet: what one holds, and the rule that has the agents of this project write them. */
export function FirstScreen({ root, withoutTicket, onWrite, onWithoutTicket }: { root: string; withoutTicket: number; onWrite: () => void; onWithoutTicket: () => void }) {
  const t = useTranslations('tickets.first');
  const read = useTicketsRule(root);
  const { isTaking, take } = useTakingBack(read.takeBack);
  const isThere = read.rule?.kind === 'read' && read.rule.files.length === 0;
  return (
    <div data-testid="tickets-empty" className="m-auto w-full max-w-[67.5rem] pb-10">
      <OpenedHead title={t('title')} lede={t(isThere ? 'there.lede' : 'lede')} />
      <PaperTicket
        testId="tickets-first"
        className="mt-4.5 [--ticket-stub-w:min(400px,42%)]"
        isTorn={false}
        stub={
          <div className="px-6 pb-5 pt-4.5">
            <h3 className={`${CAP} mb-2.5`}>{t('holds')}</h3>
            <dl>
              {HOLDS.map((part) => (
                <div key={part} className="grid grid-cols-[minmax(0,7.75rem)_minmax(0,1fr)] gap-x-2 border-t border-[color:var(--color-border-soft)] py-2.5">
                  <dt className="text-body-lg leading-body-lg">{t(`parts.${part}`)}</dt>
                  <dd className="text-body leading-body-lg text-[color:var(--color-text-tertiary)]">{t(`says.${part}`)}</dd>
                </div>
              ))}
            </dl>
          </div>
        }
        body={<div className="h-full pb-5 pl-7.5 pr-7 pt-4.5">{read.rule?.kind === 'read' && isThere ? <RuleThere root={root} rule={read.rule} isTaking={isTaking} onTakeBack={take} onWrite={onWrite} /> : <Rule root={root} read={read} onTakeBack={take} onWrite={onWrite} />}</div>}
      />
      {withoutTicket > 0 ? <p className={`mt-6 text-body-lg leading-body-lg ${SECONDARY}`}>{t.rich('without', { count: withoutTicket, see: () => <TextPress data-testid="tickets-first-without" onClick={onWithoutTicket} className="ml-1.5 inline-flex">{t('seeWithout')}</TextPress> })}</p> : null}
    </div>
  );
}

/** The rule is there, so what is left is a task, or first the connection its agent writes with. */
function RuleThere({ root, rule, isTaking, onTakeBack, onWrite }: { root: string; rule: Extract<TicketsRuleOutput, { kind: 'read' }>; isTaking: boolean; onTakeBack: (files: string[]) => void; onWrite: () => void }) {
  const t = useTranslations('tickets.first');
  const { file } = useFileNames();
  const connected = useReadsConnected(root);
  return (
    <div className="flex h-full flex-col">
      <h3 data-testid="tickets-rule-says" className={`${CAP} mb-3.5`}>{t.rich('there.title', { file: file(rule.havingIt) })}</h3>
      {rule.linesThere === null ? null : <pre data-testid="tickets-rule-there" tabIndex={0} aria-label={t('there.text')} className={LINES}>{rule.linesThere}</pre>}
      {connected === null ? null : <p data-testid={connected ? undefined : 'tickets-needs-atlas'} className={`mt-3.5 text-body-lg leading-body-lg ${SECONDARY}`}>{t(connected ? 'there.ready' : 'there.unconnected')}</p>}
      <div className="mt-auto flex flex-wrap gap-2 pt-5">
        {connected === true ? <Link to="/$locale/work-status/" search={{ task: 'new' }} onClick={notOnSecondPress} className={buttonVariants()}>{t('there.start')}</Link> : null}
        {connected === false ? <Link to="/$locale/agents/" search={{ tab: 'mcp' }} onClick={notOnSecondPress} className={buttonVariants()}>{t('there.connect')}</Link> : null}
        <Button variant="ghost" data-testid="tickets-first-write" onClick={firstPress(onWrite)}>{t('write')}</Button>
        {rule.takesBackFrom.length > 0 ? <Button variant="ghost" data-testid="tickets-rule-take-back" busy={isTaking} busyLabel={t('undo.taking')} onClick={firstPress(() => onTakeBack(rule.takesBackFrom))}>{t('undo.press')}</Button> : null}
      </div>
    </div>
  );
}

function Rule({ root, read: { rule, add }, onTakeBack, onWrite }: { root: string; read: ReturnType<typeof useTicketsRule>; onTakeBack: (files: string[]) => void; onWrite: () => void }) {
  const t = useTranslations('tickets.first');
  const toast = useToast();
  const { joined, file } = useFileNames();
  const [isAdding, setAdding] = useState(false);
  const [refused, setRefused] = useState<'file-changed' | 'failed' | null>(null);
  const press = async () => {
    setAdding(true);
    const came = await add();
    setAdding(false);
    setRefused(came === 'added' ? null : came);
    if (came !== 'added' || rule?.kind !== 'read') return;
    const { files } = rule;
    toast.show(t('added', { file: joined(files) }), 'success', { label: t('undo.label'), onClick: () => onTakeBack(files), undoes: true }, { offer: RULE_OFFER, stayMs: UNDO_STAYS_MS });
  };
  const write = <Button variant="ghost" data-testid="tickets-first-write" onClick={onWrite}>{t('write')}</Button>;
  return (
    <div className="flex h-full flex-col">
      <h3 className={CAP}>{t('add')}</h3>
      {rule?.kind === 'read' && rule.files.length > 0 ? (
        <>
          <p className={`mb-3.5 mt-1 text-body-lg leading-body-lg ${SECONDARY}`}>{t.rich(rule.isNew ? 'addsNew' : 'adds', { file: file(rule.files) })}{rule.havingIt.length > 0 ? <> {t.rich('have', { file: file(rule.havingIt) })}</> : null}</p>
          <pre data-testid="tickets-rule-text" tabIndex={0} aria-label={t('text')} className={LINES}>{rule.text.trimEnd()}</pre>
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
          <p data-testid="tickets-rule-says" className={`mt-1 text-body-lg leading-body-lg ${SECONDARY}`}>{rule.kind === 'file-unread' ? t.rich('fileUnread', { file: file([rule.file]) }) : t('ruleUnread')}</p>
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
