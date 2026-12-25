import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { OverviewAnswer, OverviewClaim } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Button, controlClass } from '@/shared/ui';
import { ClaimSource, StepMark } from '@/widgets/organization-claim';

import type { Band, DifferRow, KnownRow, QuestionRow } from '../../model/work-bands';
import { AnswersCompared } from './AnswersCompared';
import type { BandWords } from './use-band-words';

/** Closed rows of one kind drawn before the rest fold, and what is known. */
const ROWS_SHOWN = 3;
const KNOWN_SHOWN = 4;

const VALUE = controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong', className: 'min-w-0 text-left text-body-lg leading-body-lg wrap-anywhere' });
const MORE = controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong', className: 'text-left tabular-nums' });
const BESIDE = 'min-w-0 wrap-anywhere text-body leading-body-lg text-[color:var(--color-text-tertiary)]';

export function PastDueDot() {
  return <span aria-hidden className="size-1.5 flex-none rounded-full bg-[color:var(--color-organization-past-due)]" />;
}

/** What a band's rows do; the page does it, and keeps which parts a person opened. */
export interface BandActs {
  isOpen: (part: string) => boolean;
  toggle: (part: string) => void;
  blockedReason: string | null;
  canRecord: boolean;
  onRule: (slug: string, says: string, answer: OverviewAnswer) => void;
  onRecordOutcome: (slug: string) => void;
  /** Opens a document among the records, at one of its relations or at its questions. */
  onOpen: (slug: string, says?: string) => void;
}

export const comparePart = (key: string) => `compare:${key}`;

interface RowProps {
  kind: string;
  id: string;
  label?: string;
  mark?: ReactNode;
  value: ReactNode;
  beside?: ReactNode;
  onOpen?: () => void;
  source?: OverviewClaim | null;
  act?: ReactNode;
  /** The label's column belongs to the band's name here. */
  isBare?: boolean;
}

/** `label | value, and what stands beside it in grey | its source or its press`. */
function Row({ kind, id, label, mark, value, beside, onOpen, source, act, isBare }: RowProps) {
  return (
    <div
      data-testid="organization-band-row"
      data-kind={kind}
      data-key={id}
      className={cn(
        'grid min-h-9 items-center gap-x-0 border-b border-[color:var(--color-divider)] py-0.5 last:border-b-0',
        isBare ? 'grid-cols-[minmax(0,1fr)_auto]' : 'grid-cols-[9rem_minmax(0,1fr)_auto] @max-[60rem]/bands:grid-cols-[7.5rem_minmax(0,1fr)_auto]',
      )}
    >
      {isBare ? null : <span className="min-w-0 py-1 pr-3 text-body leading-body text-pretty wrap-anywhere text-[color:var(--color-text-tertiary)]">{label}</span>}
      <div className="flex min-w-0 items-start gap-2 py-0.5">
        {mark ? <span className="flex h-6 flex-none items-center">{mark}</span> : null}
        <span className="flex min-w-0 flex-wrap items-center gap-x-2">
          {onOpen ? <button type="button" onClick={onOpen} className={VALUE}>{value}</button> : <span className="min-w-0 py-px text-body-lg leading-body-lg text-pretty wrap-anywhere text-[color:var(--color-text-secondary)]">{value}</span>}
          {beside ? <span className={BESIDE}>{beside}</span> : null}
        </span>
      </div>
      {act ? <div className="flex flex-none items-center pl-6">{act}</div>
        : source ? <div className="flex min-w-0 max-w-64 flex-wrap items-center justify-end gap-x-2 pl-6 text-right text-label @max-[60rem]/bands:hidden"><ClaimSource claim={source} look="quiet" className="text-right" /></div> : null}
    </div>
  );
}

/** The right side of a band: what must be decided first, then what is known, then what to ask. */
export function BandRows({ band, words, acts }: { band: Band; words: BandWords; acts: BandActs }) {
  const t = useTranslations('organization');
  const { slug: own } = band;
  const alsoIn = (slug: string) => {
    const others = band.alsoIn.get(slug);
    return others ? t('band.alsoIn', { title: words.list(others.map(words.titleOf)) }) : null;
  };
  const beside = (slug: string, ...parts: (string | null)[]) => {
    const said = [...parts, alsoIn(slug)].filter((part): part is string => Boolean(part));
    return said.length > 0 ? words.list(said) : undefined;
  };
  const moreRow = (part: string, words_: string) => (
    <Row key={part} kind="more" id={part} label="" value={<button type="button" aria-expanded={acts.isOpen(part)} data-testid="organization-band-more" onClick={() => acts.toggle(part)} className={MORE}>{acts.isOpen(part) ? t('start.showFewer') : words_}</button>} />
  );
  /** The first rows of one kind, then the press for the rest in place. */
  const folded = <T,>(kind: string, rows: readonly T[], draw: (row: T) => ReactNode, shown = ROWS_SHOWN) => {
    const part = `more:${kind}:${own}`;
    if (rows.length <= shown) return rows.map(draw);
    const rest = rows.length - shown;
    return [...(acts.isOpen(part) ? rows : rows.slice(0, shown)).map(draw), moreRow(part, kind === 'known' ? t('band.moreKnown', { count: rest }) : t('band.more', { count: rest }))];
  };

  const known = ({ key, slug, says }: KnownRow) => {
    const isDecision = band.isWork && slug !== own && (says === 'outcome' || says === 'threshold');
    const decider = isDecision ? words.standing(slug, 'decided_by') : '';
    return (
      <Row
        key={key}
        kind="known"
        id={key}
        label={isDecision ? words.titleOf(slug) : words.subject(slug, says, own)}
        value={words.standing(slug, says)}
        beside={beside(slug, decider ? t('band.decidedBy', { who: decider }) : null)}
        onOpen={() => acts.onOpen(slug, says)}
        source={words.newest(slug, says)}
      />
    );
  };
  const closedDiffer = ({ key, slug, says }: DifferRow) => (
    <Row
      key={key}
      kind="differ"
      id={key}
      label={t('chips.differ')}
      mark={<StepMark step="differ" />}
      value={words.subject(slug, says, own)}
      beside={beside(slug, words.standing(slug, says))}
      onOpen={() => acts.onOpen(slug, says)}
      act={<Button size="xs" variant="outline" data-testid="organization-compare-open" aria-label={words.list([words.subject(slug, says, own), t('compare.open')])} onClick={() => acts.toggle(comparePart(key))}>{t('compare.open')}</Button>}
    />
  );

  // Comparisons cut the body from edge to edge; the rows between them share one padded column.
  const blocks: ReactNode[] = [];
  let rows: ReactNode[] = [];
  const flush = () => {
    if (rows.length > 0) blocks.push(<div key={`rows-${blocks.length}`} className="px-6 pt-2 pb-1.5 @min-[60rem]/bands:pr-10">{rows}</div>);
    rows = [];
  };
  const closed = band.differs.filter((row) => row.kind === 'differ' && !acts.isOpen(comparePart(row.key)));
  const differsPart = `more:differ:${own}`;
  const folds = closed.length > ROWS_SHOWN;
  const hidden = new Set(folds && !acts.isOpen(differsPart) ? closed.slice(ROWS_SHOWN) : []);
  for (const row of band.differs) {
    if (hidden.has(row)) continue;
    if (row.kind === 'known') rows.push(known(row));
    else if (!acts.isOpen(comparePart(row.key))) rows.push(closedDiffer(row));
    else {
      const { slug, says, key } = row;
      flush();
      blocks.push(
        <AnswersCompared
          key={key}
          slug={slug}
          says={says}
          subject={words.subject(slug, says, own)}
          answers={words.answers(slug, says)}
          words={words}
          blockedReason={acts.blockedReason}
          isEarlierShown={(part) => acts.isOpen(`earlier:${key}:${part}`)}
          onToggleEarlier={(part) => acts.toggle(`earlier:${key}:${part}`)}
          onRule={(answer) => acts.onRule(slug, says, answer)}
          onOpen={acts.onOpen}
        />,
      );
    }
  }
  if (folds) rows.push(moreRow(differsPart, t('band.more', { count: closed.length - ROWS_SHOWN })));

  rows.push(...folded('pastDue', band.pastDue, (row) => {
    if (row.kind === 'known') return known(row);
    const { slug, due } = row;
    const isEither = words.answers(slug, 'due').length > 1;
    const wasDue = isEither ? t('band.wasDueEither') : t('band.wasDue', { date: words.day(due) });
    const promisedBy = words.standing(slug, 'promised_by');
    return (
      <Row
        key={row.key}
        kind="pastDue"
        id={row.key}
        label={t('pastDue')}
        mark={<PastDueDot />}
        value={slug === own ? wasDue : words.titleOf(slug)}
        beside={slug === own ? undefined : beside(slug, promisedBy ? t('band.promisedDue', { who: promisedBy, due: isEither ? 'either' : 'one', date: words.day(due) }) : wasDue)}
        onOpen={() => acts.onOpen(slug, 'due')}
        act={acts.canRecord ? (
          <Button size="xs" variant="outline" data-testid="organization-record-outcome" aria-haspopup="dialog" aria-label={words.list([words.titleOf(slug), t('promise.record')])} onClick={() => acts.onRecordOutcome(slug)}>
            {t('promise.record')}
          </Button>
        ) : null}
      />
    );
  }));
  rows.push(...folded('paper', band.paper, ({ key, slug, says, paper, now }) => (
    <Row key={key} kind="paper" id={key} label={t('paperOutOfDate')} value={words.subject(slug, says, own)} beside={beside(slug, t('band.paperNow', { paper: words.named(says, paper), now: words.list(now.map((value) => words.named(says, value))) }))} onOpen={() => acts.onOpen(slug, says)} source={words.newest(slug, says)} />
  )));
  rows.push(...folded('secondhand', band.secondhand, ({ key, slug, says, about, saidBy }) => {
    const stance = t('band.stance', { says, subject: words.titleOf(about) });
    return <Row key={key} kind="secondhand" id={key} label={t('secondhand')} value={slug === own ? stance : t('band.subject', { title: words.titleOf(slug), label: stance })} beside={beside(slug, t('band.saidBy', { who: words.list(saidBy.map(words.titleOf)) }))} onOpen={() => acts.onOpen(slug, says)} source={words.newest(slug, says)} />;
  }));
  rows.push(...folded('known', band.known, known, KNOWN_SHOWN));
  if (band.questions.length > 0) rows.push(<QuestionRows key="questions" part={`questions:${own}`} own={own} questions={band.questions} words={words} acts={acts} also={alsoIn} />);
  flush();
  return <>{blocks}</>;
}

/** What to ask, one line at first; the press at its end draws the rest in place. */
export function QuestionRows({ part, own, questions, words, acts, also, isBare }: {
  part: string;
  own: string | null;
  questions: readonly QuestionRow[];
  words: BandWords;
  acts: BandActs;
  also?: (slug: string) => string | null;
  isBare?: boolean;
}) {
  const t = useTranslations('organization');
  const isOpen = acts.isOpen(part);
  return (isOpen ? questions : questions.slice(0, 1)).map((row, index) => {
    const about = row.slug === own || (row.kind === 'question' && row.ask === row.slug) ? null : words.titleOf(row.slug);
    const ask = row.kind !== 'question' ? null : row.ask ? t('band.askWho', { who: words.titleOf(row.ask) }) : t('nobodyNamed');
    const said = [about, ask, also?.(row.slug) ?? null].filter((text): text is string => Boolean(text));
    return (
      <Row
        key={row.key}
        kind="question"
        id={row.key}
        label={index === 0 ? t('chips.toAsk') : ''}
        value={words.question(row)}
        beside={said.length > 0 ? words.list(said) : undefined}
        onOpen={() => acts.onOpen(row.slug, row.kind === 'missing' ? row.says : undefined)}
        isBare={isBare}
        act={index === 0 && questions.length > 1 ? (
          <button type="button" data-testid="organization-band-questions" aria-expanded={isOpen} onClick={() => acts.toggle(part)} className={MORE}>
            {isOpen ? t('start.showFewer') : t('band.moreQuestions', { count: questions.length })}
          </button>
        ) : undefined}
      />
    );
  });
}
