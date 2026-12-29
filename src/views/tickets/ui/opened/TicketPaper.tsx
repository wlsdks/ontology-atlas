import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { MustNot, OpenedTicket } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';
import { PaperTicket } from '@/shared/ui/paper-ticket/paper-ticket';

import { largestFirst, sizeOf } from '../../model/place-size';
import { endedUnmergedAt, isWorkedOn } from '../../model/ticket-groups';
import { placeKey, ticketParts, type Condition } from '../../model/ticket-parts';
import { PlaceRows } from '../PlaceRows';
import { ByAgent, ResultMark } from '../TicketMarks';
import type { TicketWords } from '../use-ticket-words';

const TERTIARY = 'text-[color:var(--color-text-tertiary)]';
const QUIET = cn('text-body leading-body', TERTIARY);
const CODE = 'font-mono text-body';

function Head({ name, isLoud = false, children }: { name: string; isLoud?: boolean; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2.5">
      <h3 className={cn('text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]', isLoud && 'text-[color:var(--color-status-warning)]')}>{name}</h3>
      <span className={cn('flex flex-1 flex-wrap gap-x-2.5 text-body tabular-nums', TERTIARY)}>{children}</span>
    </div>
  );
}

function Marked({ result, children }: { result: Parameters<typeof ResultMark>[0]['result']; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[1rem_minmax(0,1fr)] gap-x-2.5 break-words py-1.5 text-body-lg leading-body-lg">
      <ResultMark result={result} />
      <div>{children}</div>
    </li>
  );
}

function ConditionLine({ condition: { text, result, how, by, changedSince } }: { condition: Condition }) {
  const t = useTranslations('tickets.result');
  const isPlain = result === 'open' || result === 'met';
  return (
    <Marked result={result}>
      <AuthoredText text={text} codeClassName={CODE} />
      {isPlain ? <span className="sr-only"> {t(result)}</span> : null}
      {how || by || !isPlain ? (
        <span className={cn('block', QUIET)}>
          {isPlain ? null : <span className={cn(result === 'not-met' && 'text-[color:var(--color-status-danger)]', result === 'not-checked' && 'text-[color:var(--color-text-primary)]')}>{t(result)}{how ? ' ' : null}</span>}
          {how ? <AuthoredText text={how} codeClassName="font-mono text-code" /> : null}
          <ByAgent agent={by} />
        </span>
      ) : null}
      {changedSince > 0 ? <span data-testid="ticket-changed-since" className="block text-body leading-body text-[color:var(--color-text-secondary)]">{t('changedSince', { count: changedSince })}</span> : null}
    </Marked>
  );
}

function PlaceToKeep({ kept, words }: { kept: Extract<MustNot, { kind: 'place' }>; words: TicketWords }) {
  const t = useTranslations('tickets');
  const { place, changed, widenedAt } = kept;
  const result = changed === null ? 'not-checked' : changed > 0 ? 'not-met' : widenedAt ? 'joined' : 'met';
  const says = changed === null ? t('gitDidNot') : changed > 0 ? t('someChanged', { count: changed }) : widenedAt ? t('takenIn', { time: words.clock(widenedAt) }) : null;
  return (
    <Marked result={result}>
      {words.place(place)}
      {says ? <span className={cn('block', QUIET, result === 'not-met' && 'text-[color:var(--color-status-danger)]')}>{says}</span> : <span className="sr-only"> {t('noneChanged')}</span>}
    </Marked>
  );
}

/** As many names as one sentence carries. */
const IN_A_SENTENCE = 3;

/** Places of the scope that hold no changed file: a sentence of a few, a list of more. */
function StillPlaces({ sentence, head, names }: { sentence: 'scopeIs' | 'unchanged'; head: string; names: readonly string[] }) {
  const t = useTranslations('tickets');
  if (names.length <= IN_A_SENTENCE) return <p className={cn('mt-2', QUIET)}>{t(sentence, { places: names.join(', ') })}</p>;
  return (
    <div className={cn('mt-3', QUIET)}>
      <p>{head} <span className="tabular-nums">{names.length}</span></p>
      <ul className="mt-1 grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-x-6">
        {names.map((name) => <li key={name} title={name} className="truncate py-1 text-[color:var(--color-text-secondary)]">{name}</li>)}
      </ul>
    </div>
  );
}

/** The promise: when the work counts as done, and what stays as it is. */
function Promised({ conditions, mustNot, isEnded, words }: { conditions: readonly Condition[]; mustNot: readonly MustNot[]; isEnded: boolean; words: TicketWords }) {
  const t = useTranslations('tickets');
  const met = conditions.filter(({ result }) => result === 'met').length;
  const places = mustNot.filter((each) => each.kind === 'place');
  const kept = mustNot.filter((each) => each.kind === 'words');
  return (
    <div className="px-6 pb-5 pt-4.5">
      <Head name={t('doneWhen')}>{conditions.length > 0 ? <span className="ml-auto">{t('metOf', { met, of: conditions.length })}</span> : null}</Head>
      {conditions.length > 0 ? <ul className="mt-1.5">{conditions.map((condition) => <ConditionLine key={condition.text} condition={condition} />)}</ul> : <p className={cn('mt-1.5', QUIET)}>{t('noConditions')}</p>}
      {isEnded && conditions.length > 0 && conditions.every(({ result }) => result === 'open') ? <p className={cn('mt-1', QUIET)}>{t('resultsNever')}</p> : null}
      {mustNot.length > 0 ? (
        <div className="mt-3.5 border-t border-[color:var(--color-border-soft)] pt-3.5">
          <Head name={t(places.length > 0 ? 'mustNotPlaces' : 'mustNotWords')} />
          <ul className="mt-1.5">
            {places.map((each) => <PlaceToKeep key={placeKey(each.place)} kept={each} words={words} />)}
            {kept.map((each) => <Marked key={each.words} result="said-met"><AuthoredText text={each.words} codeClassName={CODE} /></Marked>)}
          </ul>
          {kept.length > 0 ? <p className={cn('mt-1', QUIET)}>{t('gitCannot')}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function Result({ ticket, isEnded, words }: { ticket: OpenedTicket; isEnded: boolean; words: TicketWords }) {
  const t = useTranslations('tickets');
  const { row, changes } = ticket;
  const { places, outside } = ticketParts(ticket);
  const isLive = isWorkedOn(row);
  const all = [...places, ...outside].flatMap(({ files }) => files ?? []);
  const { added, removed } = sizeOf(all);
  const notCommitted = all.filter(({ isCommitted }) => !isCommitted).length;
  /** `false`: what the scope holds cannot be told, so nothing may read as outside of it. */
  const isCompared = changes.kind === 'read' && changes.outside !== null;
  const changed = largestFirst(places.flatMap(({ place, files, added: later }) => (files?.length ? [{
    key: placeKey(place),
    name: words.place(place),
    isPath: place.kind === 'path',
    files,
    note: later || !words.isOnMap(place) ? (
      <>
        {words.isOnMap(place) ? null : <span className="block">{t('notOnMapHere')}</span>}
        {later ? <>{t('widenedAt', { time: words.clock(later.widenedAt) })}. {later.why}<ByAgent agent={later.by} /></> : null}
      </>
    ) : null,
  }] : [])));
  const still = places.filter(({ files }) => !files?.length);
  const names = (set: typeof still) => set.map(({ place }) => words.place(place));
  const known = still.filter(({ place }) => words.isOnMap(place));
  // One whose files changed says so in its own row.
  const offMap = still.filter(({ place }) => !words.isOnMap(place));
  return (
    <div className="pb-5 pl-7.5 pr-7 pt-4.5">
      <Head name={t('placesChanged')}>
        {changes.kind !== 'read' ? t('changedNotKnown') : all.length === 0 ? t(isEnded ? 'changedNoneAtAll' : 'changedNone') : (
          <>
            <span>{t('files', { count: all.length })}</span>
            <span>{t('lines', { added: added.toLocaleString('en'), removed: removed.toLocaleString('en') })}</span>
            {notCommitted > 0 ? <span>{t('notCommitted', { count: notCommitted })}</span> : null}
          </>
        )}
      </Head>
      {changed.length > 0 ? <div className="mt-1.5"><PlaceRows label={t('placesChanged')} places={changed} isLive={isLive} /></div> : null}
      {known.length > 0 ? <StillPlaces sentence={all.length === 0 ? 'scopeIs' : 'unchanged'} head={t(all.length === 0 ? 'scope' : 'stillPlaces')} names={names(known)} /> : null}
      {offMap.length > 0 ? <p className={cn('mt-2', QUIET)}>{t('notOnMap', { places: names(offMap).join(', ') })}</p> : null}
      {places.length === 0 ? <p className={cn('mt-2', QUIET)}>{t('noScope')}</p> : null}
      {outside.length > 0 ? (
        <div className="mt-5">
          <Head name={t(isCompared ? 'outside' : 'notCompared')} isLoud={isCompared}>
            <span>{t('files', { count: sizeOf(outside.flatMap(({ files }) => files)).files })}</span>
            {isCompared ? <span>{t('outsideWhy')}</span> : null}
          </Head>
          <div className="mt-1.5">
            <PlaceRows label={t(isCompared ? 'outside' : 'notCompared')} places={largestFirst(outside.map(({ place, files }) => ({ key: placeKey(place), name: words.place(place), isPath: place.kind === 'folder', files })))} isLive={isLive} isLoud={isCompared} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** What was promised on the stub, and on the body where the work went, a place in a row. */
export function TicketPaper({ ticket, isTearing, words }: { ticket: OpenedTicket; isTearing: boolean; words: TicketWords }) {
  const { row } = ticket;
  const isMerged = row.state === 'merged';
  /** Its agent wrote its last word, merged or not. */
  const isEnded = isMerged || endedUnmergedAt(row) !== null;
  const { conditions, mustNot } = ticketParts(ticket);
  return (
    <PaperTicket
      testId="ticket-paper"
      isTorn={isMerged}
      isTearing={isTearing}
      className="mt-4.5 @wide/page:[--ticket-stub-w:344px]"
      stub={<Promised conditions={conditions} mustNot={mustNot} isEnded={isEnded} words={words} />}
      body={<Result ticket={ticket} isEnded={isEnded} words={words} />}
    />
  );
}
