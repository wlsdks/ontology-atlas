import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { OpenedTicket, TicketFile } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';
import { blockScale } from '@/shared/ui/paper-ticket/block-scale';
import { PaperTicket, type TicketLine } from '@/shared/ui/paper-ticket/paper-ticket';

import { endedUnmergedAt } from '../../model/ticket-groups';
import { placeKey, ticketLines, type Condition, type SetPlace } from '../../model/ticket-lines';
import { ChangedFiles, linesOf } from '../ChangedFiles';
import { ByAgent, ResultMark } from '../TicketMarks';
import type { TicketWords } from '../use-ticket-words';

const LINE = 'py-0.75 text-body-lg leading-body-lg break-words';
const LABEL = 'flex h-6 items-center text-body leading-body text-[color:var(--color-text-tertiary)]';
const TERTIARY = 'text-[color:var(--color-text-tertiary)]';
const LOUD = 'text-[color:var(--color-status-warning)]';

function Head({ name, time, children }: { name: string; time: string | null; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 text-body leading-body-lg text-[color:var(--color-text-tertiary)]">
      <h3 className="whitespace-nowrap text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</h3>
      <span className="whitespace-nowrap tabular-nums">{time}</span>
      <span className="ml-auto text-right text-[color:var(--color-text-secondary)]">{children}</span>
    </div>
  );
}

function Marked({ result, children, className }: { result: Condition['result']; children: ReactNode; className?: string }) {
  return (
    <div className={cn('grid min-h-7 grid-cols-[1rem_minmax(0,1fr)] gap-x-2.5', LINE, className)}>
      <ResultMark result={result} />
      <span>{children}</span>
    </div>
  );
}

function ConditionResult({ condition: { result, how, by } }: { condition: Condition }) {
  const t = useTranslations('tickets.result');
  if (result === 'open') return <Marked result="open"><span className="sr-only">{t('open')}</span></Marked>;
  const said = how && <AuthoredText text={how} codeClassName="font-mono text-body" />;
  if (result === 'met') return <Marked result="met"><span className="sr-only">{t('met')}. </span>{said}<ByAgent agent={by} /></Marked>;
  return (
    <Marked result={result} className={cn(result === 'not-checked' && 'font-[var(--font-weight-emphasis)]', result === 'said-met' && TERTIARY)}>
      {t(result)}
      {said ? <span className="font-normal text-[color:var(--color-text-secondary)]"> {said}</span> : null}
      <ByAgent agent={by} />
    </Marked>
  );
}

/** What was set at the start against what was done, line by line on one paper. */
export function TicketHalves({ ticket, isTearing, words }: { ticket: OpenedTicket; isTearing: boolean; words: TicketWords }) {
  const t = useTranslations('tickets');
  const { row, changes } = ticket;
  const { places, widened, outside, mustNot, conditions, resultsAt } = ticketLines(ticket);
  const isMerged = row.state === 'merged';
  const endedAt = endedUnmergedAt(row);
  /** Its agent wrote its last word, merged or not. */
  const isEnded = isMerged || endedAt !== null;
  const isTaken = row.state !== 'not-taken';
  const scale = blockScale((changes.kind === 'read' ? changes.places : []).map(({ files }) => ({ files: files.length, lines: files.reduce((sum, file) => sum + linesOf(file), 0) })));

  /** `null`: what the scope holds cannot be told, so nothing may read as inside or outside of it. */
  const outsideCount: number | null = changes.kind === 'read' ? changes.outside : 0;
  const isCompared = outsideCount !== null;
  const hasScope = places.length + widened.length > 0;

  const changed = (name: string, files: readonly TicketFile[] | null, isLoose = false) => {
    if (!files?.length) return <div className={cn(LINE, TERTIARY)}>{files ? t('noFile') : null}</div>;
    const isLoud = isLoose && isCompared;
    const lead = isLoose ? <span className={cn('mr-3 flex-none text-body-lg', isLoud ? cn('font-[var(--font-weight-emphasis)]', LOUD) : 'text-[color:var(--color-text-secondary)]')}>{name}</span> : null;
    return <ChangedFiles name={name} files={files} scale={scale} isLoud={isLoud} lead={lead} />;
  };
  const setLines = (set: readonly SetPlace[], key: string): TicketLine[] =>
    set.map(({ place, files }) => {
      const notOnMap = words.isOnMap(place) ? null : t('notOnMap');
      // Files that did change there are drawn whatever the map has.
      const saysInResult = notOnMap !== null && !files?.length;
      return {
        key: `${key} ${placeKey(place)}`,
        promise: <div className={LINE}>{words.place(place)}{notOnMap && !saysInResult ? <span className={cn('block text-body leading-body', TERTIARY)}>{notOnMap}</span> : null}</div>,
        result: saysInResult ? <div className={cn(LINE, TERTIARY)}>{notOnMap}</div> : changed(words.place(place), files),
      };
    });

  const summary =
    changes.kind !== 'read' ? t('changedNotKnown')
    : changes.total === 0 ? t(isEnded ? 'changedNoneAtAll' : 'changedNone')
    : outsideCount === null ? t(hasScope ? 'changedNotCompared' : 'changedNoScope', { count: changes.total })
    : outsideCount === 0 ? t('changed', { count: changes.total })
    : t.rich('changedOutside', { count: changes.total, outside: outsideCount, out: (part) => <span className={LOUD}>{part}</span> });
  const lastOf = (lines: TicketLine[], ends: TicketLine['ends']): TicketLine[] => lines.map((line, at) => (at === lines.length - 1 ? { ...line, ends } : line));
  const hasPlacesToKeep = mustNot.some(({ kind }) => kind === 'place');

  const lines: TicketLine[] = [
    {
      key: 'head',
      starts: 'ticket',
      promise: <Head name={t('set')} time={row.beganAt && words.clock(row.beganAt)} />,
      result: <Head name={t(isEnded ? 'done' : 'soFar')} time={isMerged ? row.landedAt && t('mergedAt', { time: words.clock(row.landedAt) }) : endedAt ? t('endedAt', { time: words.clock(endedAt) }) : words.clock(row.lastWordAt)}>{summary}</Head>,
    },
    ...lastOf(
      [
        { key: 'scope', promise: <h4 className={LABEL}>{t('scope')}</h4>, result: changes.kind === 'read' && changes.total > 0 ? <p className={LABEL}>{t(scale.sharePercent > 0 ? 'blocksLong' : 'blocks')}</p> : null },
        ...(hasScope || !isTaken ? [] : [{ key: 'no-scope', promise: <div className={cn(LINE, TERTIARY)}>{t('noScope')}</div> }]),
        ...setLines(places, 'set'),
        ...widened.flatMap(({ widenedAt, by, why, places: added }): TicketLine[] => [
          { key: `widened ${widenedAt} ${why}`, starts: 'part', promise: <h4 className={LABEL}>{t('widenedAt', { time: words.clock(widenedAt) })}</h4>, result: <p className="min-h-6 pt-0.5 text-body leading-body text-[color:var(--color-text-secondary)]">{why}<ByAgent agent={by} /></p> },
          ...setLines(added, `widened ${widenedAt}`),
        ]),
        ...(outside.length > 0 ? [{ key: 'outside', starts: 'part' as const, promise: <h4 className={LABEL}>{t(isCompared ? 'outside' : 'notCompared')}</h4>, result: isCompared ? <p className={LABEL}>{t('outsideWhy')}</p> : null }] : []),
        ...outside.map(({ place, files }) => ({ key: `outside ${placeKey(place)}`, result: changed(words.place(place), files, true) })),
      ],
      'part',
    ),
    ...(mustNot.length > 0
      ? lastOf(
          [
            { key: 'must-not', starts: 'ruled' as const, promise: <h4 className={LABEL}>{t(hasPlacesToKeep ? 'mustNotPlaces' : 'mustNotWords')}</h4>, result: hasPlacesToKeep ? <p className={LABEL}>{t('checkedInGit')}</p> : null },
            ...mustNot.map((each) => ({
              key: `must-not ${each.kind === 'words' ? each.words : placeKey(each.place)}`,
              promise: <div className={LINE}>{each.kind === 'words' ? <AuthoredText text={each.words} codeClassName="font-mono text-body" /> : words.place(each.place)}</div>,
              result:
                each.kind === 'words' ? <div className={cn(LINE, TERTIARY)}>{t('gitCannot')}</div>
                : each.changed === null ? <div className={cn(LINE, TERTIARY)}>{t('gitDidNot')}</div>
                : each.changed === 0 ? <Marked result="met">{t('noneChanged')}</Marked>
                : <Marked result="not-met">{t('someChanged', { count: each.changed })}</Marked>,
            })),
          ],
          'part',
        )
      : []),
    ...(conditions.length > 0
      ? [
          { key: 'done-when', starts: 'ruled' as const, promise: <h4 className={LABEL}>{t('doneWhen')}</h4>, result: <p className={LABEL}>{resultsAt ? t('resultsAt', { time: words.clock(resultsAt) }) : t(isEnded ? 'resultsNever' : 'resultsLater')}</p> },
          ...conditions.map((condition) => ({ key: `done-when ${condition.text}`, promise: <div className={LINE}><AuthoredText text={condition.text} codeClassName="font-mono text-body" /></div>, result: <ConditionResult condition={condition} /> })),
        ]
      : []),
  ];
  return <PaperTicket testId="ticket-paper" lines={lastOf(lines, 'ticket')} isTorn={isMerged} isTearing={isTearing} className="mt-4.5" />;
}
