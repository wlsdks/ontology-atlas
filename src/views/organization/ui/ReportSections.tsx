import type { ReactNode } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type {
  OrganizationReport,
  ReportFinding,
  ReportHeard,
  ReportPull,
  ReportSide,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { controlClass } from '@/shared/ui';

import { fileName, type ReportWords } from '../lib/organization-report-markdown';
import { RELATION_OF_HOLD } from '../model/holding-marks';
import { REPORT_SECTIONS, type ReportSectionName } from '../model/report-sections';
import { BasisMark } from './basis-mark';
import { HoldGlyph } from './chart/hold-glyph';
import { MARK } from './chart/HoldingMarks';
import { StanceGlyph } from './chart/StanceMark';
import type { BriefLineTarget } from './MeetingBriefSections';
import { TypeGlyph } from './type-mark';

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

/** One answer: its name, why it no longer stands, the customer's own documents quoted, then the counted accounts. */
function Side({ side, says, words }: { side: ReportSide; says: string; words: ReportWords }) {
  const t = useTranslations('organization');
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
      {side.written.map((written, index) => (
        <blockquote key={`${written.source}\u0000${index}`} data-testid="organization-report-quote" className="flex min-w-0 flex-col gap-1 border-l-2 border-[color:var(--color-border-strong)] pl-3">
          <p className="break-words text-body leading-body text-[color:var(--color-text-secondary)]">{written.quote}</p>
          <p className={cn('flex min-w-0 flex-wrap items-center gap-x-2', DIM)}>
            <BasisMark basis="written" size={12} />
            <span className="tabular-nums">{written.when}</span>
            {written.source === null ? null : <span title={written.source} className="min-w-0 break-all">{fileName(written.source)}</span>}
            {written.quoteChecked ? null : <span className="text-[color:var(--color-status-warning)]">{t('quoteUnchecked')}</span>}
          </p>
        </blockquote>
      ))}
      {side.writtenMore > 0 ? <p className={DIM}>{words.writtenMore(side.writtenMore)}</p> : null}
      {side.said ? <Heard basis="said" heard={side.said} words={words} /> : null}
      {side.seen ? <Heard basis="seen" heard={side.seen} words={words} /> : null}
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
        <TypeGlyph type={finding.type} size={13} />
        <span className="min-w-0 break-words text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{finding.title}</span>
      </span>
      <span className="text-body leading-body text-[color:var(--color-text-tertiary)]">{words.relationLabel(finding.says)}</span>
    </LineButton>
  );
}

/** Where paper and practice differ: the document's answers on the left, what happens on the right. */
function PaperAndPractice({ finding, line, words, onOpen }: { finding: ReportFinding; line: string; words: ReportWords; onOpen: (target: ReportLineTarget) => void }) {
  return (
    <article data-testid="organization-report-line" data-report-line={line} className="flex min-w-0 flex-col gap-2">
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
function MoreThanOneAnswer({ finding, line, words, onOpen }: { finding: ReportFinding; line: string; words: ReportWords; onOpen: (target: ReportLineTarget) => void }) {
  const sides = finding.practice.map((side, index) => <Side key={`${side.to ?? side.answer}\u0000${index}`} side={side} says={finding.says} words={words} />);
  return (
    <article data-testid="organization-report-line" data-report-line={line} className="flex min-w-0 flex-col gap-2">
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

function GoalsPull({ pull, line, words, onOpen }: { pull: ReportPull; line: string; words: ReportWords; onOpen: (target: ReportLineTarget) => void }) {
  return (
    <article data-testid="organization-report-line" data-report-line={line} className="grid min-w-0 gap-x-4 gap-y-2 px-2 @[34rem]/report:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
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

function sectionLines(report: OrganizationReport, name: ReportSectionName, words: ReportWords, onOpen: (target: ReportLineTarget) => void): ReactNode {
  const key = (index: number) => `${name}:${index}`;
  switch (name) {
    case 'paperAndPractice':
      return (
        <div className="flex min-w-0 flex-col gap-8">
          {report.paperAndPractice.map((finding, index) => <PaperAndPractice key={key(index)} finding={finding} line={key(index)} words={words} onOpen={onOpen} />)}
        </div>
      );
    case 'moreThanOneAnswer':
      return (
        <div className="flex min-w-0 flex-col gap-8">
          {report.moreThanOneAnswer.map((finding, index) => <MoreThanOneAnswer key={key(index)} finding={finding} line={key(index)} words={words} onOpen={onOpen} />)}
        </div>
      );
    case 'heldByNoOne':
      return (
        <ul className="flex min-w-0 flex-col">
          {report.heldByNoOne.map((holding, index) => {
            const relation = RELATION_OF_HOLD[holding.hold];
            return (
              <li key={key(index)} data-testid="organization-report-line" data-report-line={key(index)} className="min-w-0">
                <LineButton target={{ slug: holding.slug, relation, questions: false, line: key(index) }} onOpen={onOpen}>
                  <span className={cn(MARK, 'h-6 border-dotted border-[color:var(--color-text-tertiary)] text-label leading-label text-[color:var(--color-text-primary)]')}>
                    <HoldGlyph hold={holding.hold} size={11} />
                    <span className="min-w-0 truncate">{holding.title}</span>
                  </span>
                  <span className="text-body leading-body text-[color:var(--color-text-tertiary)]">{words.relationLabel(relation)}</span>
                </LineButton>
              </li>
            );
          })}
        </ul>
      );
    case 'goalsPull':
      return (
        <div className="flex min-w-0 flex-col gap-6">
          {report.goalsPull.map((pull, index) => <GoalsPull key={key(index)} pull={pull} line={key(index)} words={words} onOpen={onOpen} />)}
        </div>
      );
    case 'notKnown':
      return (
        <ul className="flex min-w-0 flex-col">
          {report.notKnown.map((missing, index) => (
            <li key={key(index)} data-testid="organization-report-line" data-report-line={key(index)} className="min-w-0">
              <LineButton target={{ slug: missing.slug, relation: missing.says, questions: false, line: key(index) }} onOpen={onOpen}>
                <span className="flex min-w-0 items-center gap-1.5">
                  <TypeGlyph type={missing.type} size={13} />
                  <span className="min-w-0 break-words text-body leading-body text-[color:var(--color-text-primary)]">{missing.title}</span>
                </span>
                <span className="text-body leading-body text-[color:var(--color-text-tertiary)]">{words.relationLabel(missing.says)}</span>
              </LineButton>
            </li>
          ))}
        </ul>
      );
    case 'pastDue':
      return (
        <ul className="flex min-w-0 flex-col">
          {report.pastDue.map((late, index) => (
            <li key={key(index)} data-testid="organization-report-line" data-report-line={key(index)} className="min-w-0">
              <LineButton target={{ slug: late.slug, relation: 'due', questions: false, line: key(index) }} onOpen={onOpen}>
                <span className="flex min-w-0 items-center gap-1.5">
                  <TypeGlyph type="commitment" size={13} />
                  <span className="min-w-0 break-words text-body leading-body text-[color:var(--color-text-primary)]">{late.title}</span>
                </span>
                {late.promisedBy ? (
                  <span className="flex min-w-0 items-center gap-1 text-body leading-body text-[color:var(--color-text-secondary)]">
                    <TypeGlyph type="role" />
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
          ))}
        </ul>
      );
  }
}

/**
 * The report's six sections in their order, each absent when empty: paper against practice, more
 * than one answer, what nobody holds, goals that pull, what is not known, and late promises. Every
 * line opens its document. A spoken or seen account is a count and a date; no speaker is named.
 */
export function ReportSections({ report, words, onOpenLine }: { report: OrganizationReport; words: ReportWords; onOpenLine: (target: ReportLineTarget) => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-12">
      {REPORT_SECTIONS.map((name) => report[name].length > 0 ? (
        <Section key={name} name={name} count={report[name].length} words={words}>
          {sectionLines(report, name, words, onOpenLine)}
        </Section>
      ) : null)}
    </div>
  );
}
