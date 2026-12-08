import { useState, type ReactNode } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type {
  OrganizationReport,
  ReportFinding,
  ReportHeard,
  ReportMeasureLine,
  ReportPull,
  ReportSide,
  ReportWritten,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { controlClass } from '@/shared/ui';
import { VerdictMark } from '@/widgets/organization-measure';

import { fileName, type ReportWords } from '../lib/organization-report-markdown';
import { RELATION_OF_HOLD } from '../model/holding-marks';
import { REPORT_SECTIONS, type ReportSectionName } from '../model/report-sections';
import { BasisMark, SourceQuoteDialog } from '@/widgets/organization-claim';
import { HoldGlyph } from './chart/hold-glyph';
import { MARK } from './chart/HoldingMarks';
import { StanceGlyph } from './chart/StanceMark';
import type { BriefLineTarget } from './MeetingBriefSections';
import { OrganizationTypeGlyph } from '@/shared/ui/marks/organization-type-glyph';
import { WindowedReportLines } from './WindowedReportLines';

/** Where a line of the report opens its document, and which line Back returns focus to. */
export interface ReportLineTarget extends BriefLineTarget {
  line: string;
}

const DIM = 'text-label leading-label text-[color:var(--color-text-tertiary)]';
const LINE = cn(controlClass({ shape: 'row', size: 'sm' }), 'min-w-0 flex-wrap gap-x-2 gap-y-0.5');
/** The unequal sign between two answers, in the colour the chart marks accounts that differ with. */
const DIFFERS = 'flex-none text-title leading-body font-[var(--font-weight-strong)] text-[color:var(--color-organization-tension)]';

function LineButton({ target, onOpen, children, className }: {
  target: ReportLineTarget;
  onOpen: (target: ReportLineTarget) => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      data-testid="organization-report-line-open"
      data-report-line-key={target.line}
      data-slug={target.slug}
      onClick={() => onOpen(target)}
      className={cn(LINE, className)}
    >
      {children}
    </button>
  );
}

/** A spoken or seen account: its mark, how many times and the latest day. Never a quote. */
function Heard({ basis, heard, words }: { basis: 'said' | 'seen'; heard: ReportHeard; words: ReportWords }) {
  return (
    <p data-testid="organization-report-heard" data-basis={basis} className="flex min-w-0 items-center gap-2 text-label leading-label tabular-nums text-[color:var(--color-text-secondary)]">
      <BasisMark basis={basis} size={13} />
      <span className="min-w-0">{basis === 'said' ? words.said(heard) : words.seen(heard)}</span>
    </p>
  );
}

/**
 * A written claim quoted: the customer's own words, its day and file. With a folder to read, the
 * file opens with the quote marked, as a claim's source does in Organization.
 */
function WrittenQuote({ written, rootPath }: { written: ReportWritten; rootPath: string | null }) {
  const t = useTranslations('organization');
  const [open, setOpen] = useState(false);
  const source = written.source;
  return (
    <blockquote data-testid="organization-report-quote" className="flex min-w-0 flex-col gap-1 border-l-2 border-[color:var(--color-border-strong)] pl-3">
      <p className="break-words text-body leading-body text-[color:var(--color-text-secondary)]">{written.quote}</p>
      <p className={cn('flex min-w-0 flex-wrap items-center gap-x-2', DIM)}>
        <BasisMark basis="written" size={12} />
        <span className="tabular-nums">{written.when}</span>
        {source === null ? null : rootPath === null ? (
          <span title={source} className="min-w-0 break-all">{fileName(source)}</span>
        ) : (
          <button
            type="button"
            data-testid="organization-report-quote-source"
            title={source}
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
            className={cn(controlClass({ shape: 'link', size: 'md', tone: 'accent' }), 'min-w-0 break-all text-label leading-label')}
          >
            {fileName(source)}
          </button>
        )}
        {written.quoteChecked ? null : <span className="text-[color:var(--color-status-warning)]">{t('quoteUnchecked')}</span>}
      </p>
      {open && source !== null ? <SourceQuoteDialog open onClose={() => setOpen(false)} rootPath={rootPath} source={source} quote={written.quote} /> : null}
    </blockquote>
  );
}

/** What an answer or a measure rests on: the written claims quoted, how many more, then the counted accounts. */
function Evidence({ evidence, words, rootPath }: {
  evidence: Pick<ReportSide, 'written' | 'writtenMore' | 'said' | 'seen'>;
  words: ReportWords;
  rootPath: string | null;
}) {
  return (
    <>
      {evidence.written.map((written, index) => <WrittenQuote key={`${written.source}\u0000${index}`} written={written} rootPath={rootPath} />)}
      {evidence.writtenMore > 0 ? <p className={DIM}>{words.writtenMore(evidence.writtenMore)}</p> : null}
      {evidence.said ? <Heard basis="said" heard={evidence.said} words={words} /> : null}
      {evidence.seen ? <Heard basis="seen" heard={evidence.seen} words={words} /> : null}
    </>
  );
}

/** One answer: its name, why it no longer stands, the customer's own documents quoted, then the counted accounts. */
function Side({ side, says, words }: { side: ReportSide; says: string; words: ReportWords }) {
  const retired = side.retired ? words.retired(side.retired) : null;
  return (
    <div data-testid="organization-report-side" data-retired={side.retired ?? undefined} className="flex min-w-0 flex-col gap-2">
      {side.answer === null ? (
        <p data-testid="organization-report-answer" data-withheld="true" className="min-w-0 break-words text-body leading-body text-[color:var(--color-text-tertiary)]">
          {words.answerWithheld}
        </p>
      ) : (
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          <span data-testid="organization-report-answer" className="min-w-0 break-words">{words.answerLabel(says, side.answer)}</span>
          {retired ? <span className={cn('font-normal', DIM)}>{retired}</span> : null}
        </p>
      )}
      <Evidence evidence={side} words={words} rootPath={null} />
    </div>
  );
}

/**
 * Two columns with the unequal sign between them, level with the answers; narrow, the first above
 * the second. `labelled` columns start with Paper and Practice, so the sign drops below the label.
 */
function TwoSides({ left, right, labelled }: { left: ReactNode; right: ReactNode; labelled: boolean }) {
  return (
    <div className="grid min-w-0 gap-x-6 gap-y-2 px-2 @[34rem]/report:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
      {left}
      <span aria-hidden className={cn(DIFFERS, labelled && '@[34rem]/report:mt-7')}>≠</span>
      {right}
    </div>
  );
}

function SideColumn({ label, testId, children }: { label: string | null; testId: string; children: ReactNode }) {
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col gap-3">
      {label ? <p className="text-label leading-label font-[var(--font-weight-strong)] text-[color:var(--color-text-tertiary)]">{label}</p> : null}
      {children}
    </div>
  );
}

function FindingHead({ finding, line, words, onOpen }: { finding: ReportFinding; line: string; words: ReportWords; onOpen: (target: ReportLineTarget) => void }) {
  return (
    <LineButton target={{ slug: finding.slug, relation: finding.says, questions: false, line }} onOpen={onOpen}>
      <span className="flex min-w-0 items-center gap-1.5">
        <OrganizationTypeGlyph type={finding.type} size={13} />
        <span className="min-w-0 break-words text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{finding.title}</span>
      </span>
      <span className="text-body leading-body text-[color:var(--color-text-tertiary)]">{words.relationLabel(finding.says)}</span>
    </LineButton>
  );
}

/** Where paper and practice differ: the document's answers on the left, what happens on the right. */
function PaperAndPractice({ finding, line, rowIndex, words, onOpen }: { finding: ReportFinding; line: string; rowIndex: number; words: ReportWords; onOpen: (target: ReportLineTarget) => void }) {
  return (
    <article data-testid="organization-report-line" data-report-line={line} data-row-index={rowIndex} className="flex min-w-0 flex-col gap-2">
      <FindingHead finding={finding} line={line} words={words} onOpen={onOpen} />
      <TwoSides
        labelled
        left={(
          <SideColumn label={words.paper} testId="organization-report-paper">
            {finding.paper.map((side, index) => <Side key={`${side.to ?? side.answer}\u0000${index}`} side={side} says={finding.says} words={words} />)}
          </SideColumn>
        )}
        right={(
          <SideColumn label={words.practice} testId="organization-report-practice">
            {finding.practice.map((side, index) => <Side key={`${side.to ?? side.answer}\u0000${index}`} side={side} says={finding.says} words={words} />)}
          </SideColumn>
        )}
      />
    </article>
  );
}

/** Where there is more than one answer: two side by side, more one under another, the unequal sign between. */
function MoreThanOneAnswer({ finding, line, rowIndex, words, onOpen }: { finding: ReportFinding; line: string; rowIndex: number; words: ReportWords; onOpen: (target: ReportLineTarget) => void }) {
  const sides = finding.practice.map((side, index) => <Side key={`${side.to ?? side.answer}\u0000${index}`} side={side} says={finding.says} words={words} />);
  return (
    <article data-testid="organization-report-line" data-report-line={line} data-row-index={rowIndex} className="flex min-w-0 flex-col gap-2">
      <FindingHead finding={finding} line={line} words={words} onOpen={onOpen} />
      {sides.length === 2 ? (
        <TwoSides labelled={false} left={sides[0]} right={sides[1]} />
      ) : (
        <div className="flex min-w-0 flex-col gap-2 px-2">
          {sides.map((side, index) => (
            <div key={index} className="flex min-w-0 flex-col gap-2">
              {index > 0 ? <span aria-hidden className={DIFFERS}>≠</span> : null}
              {side}
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

/** Who wants one goal of a pulling pair: named when a document says so, counted when only said. */
function Wanted({ names, spokenOnly, words }: { names: readonly { title: string }[]; spokenOnly: number; words: ReportWords }) {
  const named = names.length > 0 ? words.wantedBy(names.map((name) => name.title).join(', ')) : null;
  const counted = spokenOnly > 0 ? words.wantedSpokenOnly(spokenOnly, names.length === 0) : null;
  if (!named && !counted) return <span aria-hidden />;
  return (
    <div data-testid="organization-report-wanted" className="flex min-w-0 flex-col gap-1">
      {named ? (
        <p className="flex min-w-0 items-center gap-2 text-body leading-body text-[color:var(--color-text-primary)]">
          <StanceGlyph mark={{ stance: 'wants', secondhand: false }} />
          <span className="min-w-0 break-words">{named}</span>
        </p>
      ) : null}
      {counted ? (
        <p className="flex min-w-0 items-center gap-2 text-label leading-label text-[color:var(--color-text-secondary)]">
          <BasisMark basis="said" size={13} />
          <span className="min-w-0">{counted}</span>
        </p>
      ) : null}
    </div>
  );
}

/** A goal of a pulling pair, drawn as the chart draws a goal that pulls. */
function PulledGoal({ goal, line, onOpen }: { goal: { slug: string; title: string }; line: string; onOpen: (target: ReportLineTarget) => void }) {
  return (
    <button
      type="button"
      data-testid="organization-report-line-open"
      data-report-line-key={line}
      data-slug={goal.slug}
      onClick={() => onOpen({ slug: goal.slug, relation: 'pulls_against', questions: false, line })}
      className="atlas-touch-floor inline-flex min-h-7 min-w-0 max-w-full items-center rounded-chip border border-[color:var(--color-organization-tension-a42)] bg-[color:var(--color-organization-tension-a12)] px-2.5 text-body leading-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] hover:border-[color:var(--color-organization-tension)]"
    >
      <span className="min-w-0 break-words text-left">{goal.title}</span>
    </button>
  );
}

function GoalsPull({ pull, line, rowIndex, words, onOpen }: { pull: ReportPull; line: string; rowIndex: number; words: ReportWords; onOpen: (target: ReportLineTarget) => void }) {
  return (
    <article data-testid="organization-report-line" data-report-line={line} data-row-index={rowIndex} className="grid min-w-0 gap-x-4 gap-y-2 px-2 @[34rem]/report:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col items-start gap-2">
        <PulledGoal goal={pull.goal} line={line} onOpen={onOpen} />
        <Wanted names={pull.wantedBy} spokenOnly={pull.wantedBySpokenOnly} words={words} />
      </div>
      <ArrowLeftRight size={18} strokeWidth={2} aria-hidden className="mt-1.5 flex-none text-[color:var(--color-organization-tension)]" />
      <div className="flex min-w-0 flex-col items-start gap-2">
        <PulledGoal goal={pull.against} line={line} onOpen={onOpen} />
        <Wanted names={pull.againstWantedBy} spokenOnly={pull.againstWantedBySpokenOnly} words={words} />
      </div>
    </article>
  );
}

/** One section: its title with how many lines it holds, then the lines. */
function Section({ name, count, words, children }: { name: ReportSectionName; count: number; words: ReportWords; children: ReactNode }) {
  return (
    <section data-testid="organization-report-section" data-section={name} aria-labelledby={`organization-report-${name}`} className="flex min-w-0 flex-col gap-4">
      <h3 id={`organization-report-${name}`} className="flex items-baseline gap-2 border-b border-[color:var(--color-divider)] px-2 pb-2 text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
        <span className="min-w-0 break-words">{words.sections[name]}</span>
        <span data-testid="organization-report-section-count" className="text-body leading-body font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span>
      </h3>
      {children}
    </section>
  );
}

/**
 * A goal's measure: the goal and the measure's name open the goal in Organization; under them the
 * values from the baseline to the latest with the target, the verdict with its mark, and what the
 * line rests on, as an answer's evidence is shown.
 */
function MeasureLine({ measure, line, rowIndex, words, onOpen, rootPath }: { measure: ReportMeasureLine; line: string; rowIndex: number; words: ReportWords; onOpen: (target: ReportLineTarget) => void; rootPath: string | null }) {
  const said = words.measure(measure);
  return (
    <article data-testid="organization-report-line" data-report-line={line} data-row-index={rowIndex} data-verdict={measure.verdict} className="flex min-w-0 flex-col gap-2">
      <LineButton target={{ slug: measure.goal.slug, relation: '', questions: false, line }} onOpen={onOpen}>
        <span className="flex min-w-0 items-center gap-1.5">
          <OrganizationTypeGlyph type="goal" size={13} />
          <span className="min-w-0 break-words text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{measure.goal.title}</span>
        </span>
        <span data-testid="organization-report-measure-name" data-withheld={measure.name === null || undefined} className="text-body leading-body text-[color:var(--color-text-tertiary)]">{said.name}</span>
      </LineButton>
      <div className="flex min-w-0 flex-col gap-2 px-2">
        <p data-testid="organization-report-measure-values" className="flex min-w-0 flex-col text-body leading-body tabular-nums text-[color:var(--color-text-primary)]">
          <span className="min-w-0 break-words">{said.values}</span>
          {said.target ? <span className="min-w-0 break-words text-[color:var(--color-text-tertiary)]">{said.target}</span> : null}
        </p>
        <p data-testid="organization-report-measure-verdict" className="flex min-w-0 items-start gap-2 text-body leading-body text-[color:var(--color-text-secondary)]">
          <span className="flex h-[var(--leading-body)] flex-none items-center"><VerdictMark kind={measure.verdict} size={14} word={false} /></span>
          <span className="min-w-0 break-words">{said.verdict}</span>
        </p>
        <Evidence evidence={measure} words={words} rootPath={rootPath} />
      </div>
    </article>
  );
}

/** A line's height before it is measured, per section, as a 1440-wide window draws it. */
const LINE_ESTIMATE_PX: Record<ReportSectionName, number> = {
  measures: 150,
  paperAndPractice: 137,
  moreThanOneAnswer: 82,
  heldByNoOne: 32,
  goalsPull: 88,
  notKnown: 28,
  pastDue: 28,
};

/** What a section draws: its list's element and class, and its line at an index. */
function sectionList(report: OrganizationReport, name: ReportSectionName, words: ReportWords, onOpen: (target: ReportLineTarget) => void, rootPath: string | null): {
  list: 'div' | 'ul';
  className: string;
  renderLine: (index: number) => ReactNode;
} {
  const key = (index: number) => `${name}:${index}`;
  switch (name) {
    case 'measures':
      return {
        list: 'div',
        className: 'flex min-w-0 flex-col gap-8',
        renderLine: (index) => <MeasureLine key={key(index)} measure={report.measures[index]!} line={key(index)} rowIndex={index} words={words} onOpen={onOpen} rootPath={rootPath} />,
      };
    case 'paperAndPractice':
      return {
        list: 'div',
        className: 'flex min-w-0 flex-col gap-8',
        renderLine: (index) => <PaperAndPractice key={key(index)} finding={report.paperAndPractice[index]!} line={key(index)} rowIndex={index} words={words} onOpen={onOpen} />,
      };
    case 'moreThanOneAnswer':
      return {
        list: 'div',
        className: 'flex min-w-0 flex-col gap-8',
        renderLine: (index) => <MoreThanOneAnswer key={key(index)} finding={report.moreThanOneAnswer[index]!} line={key(index)} rowIndex={index} words={words} onOpen={onOpen} />,
      };
    case 'heldByNoOne':
      return {
        list: 'ul',
        className: 'flex min-w-0 flex-col',
        renderLine: (index) => {
          const holding = report.heldByNoOne[index]!;
          const relation = RELATION_OF_HOLD[holding.hold];
          return (
            <li key={key(index)} data-testid="organization-report-line" data-report-line={key(index)} data-row-index={index} className="min-w-0">
              <LineButton target={{ slug: holding.slug, relation, questions: false, line: key(index) }} onOpen={onOpen}>
                <span className={cn(MARK, 'h-6 border-dotted border-[color:var(--color-text-tertiary)] text-label leading-label text-[color:var(--color-text-primary)]')}>
                  <HoldGlyph hold={holding.hold} size={11} />
                  <span className="min-w-0 truncate">{holding.title}</span>
                </span>
                <span className="text-body leading-body text-[color:var(--color-text-tertiary)]">{words.relationLabel(relation)}</span>
              </LineButton>
            </li>
          );
        },
      };
    case 'goalsPull':
      return {
        list: 'div',
        className: 'flex min-w-0 flex-col gap-6',
        renderLine: (index) => <GoalsPull key={key(index)} pull={report.goalsPull[index]!} line={key(index)} rowIndex={index} words={words} onOpen={onOpen} />,
      };
    case 'notKnown':
      return {
        list: 'ul',
        className: 'flex min-w-0 flex-col',
        renderLine: (index) => {
          const missing = report.notKnown[index]!;
          return (
            <li key={key(index)} data-testid="organization-report-line" data-report-line={key(index)} data-row-index={index} className="min-w-0">
              <LineButton target={{ slug: missing.slug, relation: missing.says, questions: false, line: key(index) }} onOpen={onOpen}>
                <span className="flex min-w-0 items-center gap-1.5">
                  <OrganizationTypeGlyph type={missing.type} size={13} />
                  <span className="min-w-0 break-words text-body leading-body text-[color:var(--color-text-primary)]">{missing.title}</span>
                </span>
                <span className="text-body leading-body text-[color:var(--color-text-tertiary)]">{words.relationLabel(missing.says)}</span>
              </LineButton>
            </li>
          );
        },
      };
    case 'pastDue':
      return {
        list: 'ul',
        className: 'flex min-w-0 flex-col',
        renderLine: (index) => {
          const late = report.pastDue[index]!;
          return (
            <li key={key(index)} data-testid="organization-report-line" data-report-line={key(index)} data-row-index={index} className="min-w-0">
              <LineButton target={{ slug: late.slug, relation: 'due', questions: false, line: key(index) }} onOpen={onOpen}>
                <span className="flex min-w-0 items-center gap-1.5">
                  <OrganizationTypeGlyph type="commitment" size={13} />
                  <span className="min-w-0 break-words text-body leading-body text-[color:var(--color-text-primary)]">{late.title}</span>
                </span>
                {late.promisedBy ? (
                  <span className="flex min-w-0 items-center gap-1 text-body leading-body text-[color:var(--color-text-secondary)]">
                    <OrganizationTypeGlyph type="role" />
                    <span className="min-w-0 break-words">{late.promisedBy.title}</span>
                  </span>
                ) : null}
                <span className="text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{words.due(late.due)}</span>
                <span data-testid="organization-report-days-late" className="inline-flex flex-none items-center gap-1.5 text-body leading-body tabular-nums text-[color:var(--color-organization-past-due)]">
                  <span aria-hidden className="size-1.5 rounded-full bg-[color:var(--color-organization-past-due)]" />
                  {words.daysLate(late.daysLate)}
                </span>
              </LineButton>
            </li>
          );
        },
      };
  }
}

/** The section and the index within it that a line's key names (`name:index`). */
function placeOfLine(line: string | null): { name: string; index: number } | null {
  if (line === null) return null;
  const at = line.lastIndexOf(':');
  const index = Number(line.slice(at + 1));
  return at > 0 && Number.isInteger(index) ? { name: line.slice(0, at), index } : null;
}

/**
 * The report's seven sections in their order, each absent when empty: the goals' measures, paper
 * against practice, more than one answer, what nobody holds, goals that pull, what is not known,
 * and late promises. Every line opens its document, and with `rootPath` a measure line's quoted
 * file opens with the quote marked; a finding's file opens from its document in Organization, so
 * each finding stays one Tab stop. A spoken or seen account is a count and a date; no speaker is named.
 * Only the lines near the view are in the page; `returnTo` names the line to bring back, and
 * `onReached` receives it once it is drawn.
 */
export function ReportSections({ report, words, onOpenLine, rootPath = null, returnTo = null, onReached = () => undefined }: {
  report: OrganizationReport;
  words: ReportWords;
  /** The folder a quoted file is read from; without it a file is named and not opened. */
  rootPath?: string | null;
  onOpenLine: (target: ReportLineTarget) => void;
  returnTo?: string | null;
  onReached?: (line: HTMLElement) => void;
}) {
  const returning = placeOfLine(returnTo);
  return (
    <div className="flex min-w-0 flex-col gap-12">
      {REPORT_SECTIONS.map((name) => {
        const count = report[name].length;
        if (count === 0) return null;
        const { list, className, renderLine } = sectionList(report, name, words, onOpenLine, rootPath);
        return (
          <Section key={name} name={name} count={count} words={words}>
            <WindowedReportLines
              count={count}
              estimate={LINE_ESTIMATE_PX[name]}
              list={list}
              className={className}
              renderLine={renderLine}
              returnTo={returning?.name === name ? returning.index : null}
              onReached={onReached}
            />
          </Section>
        );
      })}
    </div>
  );
}
