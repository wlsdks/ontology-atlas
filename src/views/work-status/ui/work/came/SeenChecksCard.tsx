import { useState, type ReactNode } from 'react';
import { ChevronUp } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { ChecksSeen } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';

import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { useRoundAgeAt } from '../use-age-at';
import { FOCUS_CLASS, RAISED_CLASS } from '../work-classes';
import { AskForChecks, type AskForChecksProps } from './AskForChecks';
import { checkAskOf, checksBeside, needsChecks, type CheckStands, type SeenCheck } from './checks-seen';
import { useCheckWords } from './use-check-words';

const TERTIARY = 'text-[color:var(--color-text-tertiary)]';
const SECONDARY = 'text-[color:var(--color-text-secondary)]';
const LINE = 'grid grid-cols-[1rem_minmax(0,1fr)_auto] gap-x-2';
const DASH = 'M4 8h8';
const MARK: Partial<Record<CheckStands, string>> = { passed: 'm3 8.5 3.2 3.2L13 5', failed: 'm4 4 8 8M12 4l-8 8' };

export interface SeenChecksCardProps {
  checks: ChecksSeen;
  changes: TaskChangesRead | null;
  /** The agent is at a turn, so it may check yet. */
  isWorking: boolean;
  nowMs: number;
  /** Whom to ask for what is missing; `null` where nobody can be asked now. */
  asks: Omit<AskForChecksProps, 'ask'> | null;
}

/** Which checks Atlas saw the agent run and how they stand after the last edit, above what the agent says of them. */
export function SeenChecksCard({ checks, changes, isWorking, nowMs, asks }: SeenChecksCardProps) {
  const t = useTranslations('workStatus.startWork.came.checks');
  const words = useCheckWords();
  const seen = checksBeside(checks, changes);
  if (seen === null) return null;
  const { rows, hasTests, files } = seen;
  const mayMissTests = needsChecks(files);
  const missing = checkAskOf(seen);
  const ask = missing !== null && asks !== null && !isWorking && changes?.kind === 'read' && changes.landed !== 'whole' ? <AskForChecks {...asks} ask={missing} /> : null;
  if (rows.length === 0) {
    if (isWorking || !mayMissTests) return null;
    return (
      <Card>
        <ul className="px-4 py-3">
          <Row stands="none" isQuiet={false} says={checks.heard === 'all' && checks.commands > 0 ? t.rich('none', { count: checks.commands, who: Who }) : t.rich('noneUncounted', { who: Who })}>
            <span className={cn('col-span-2 col-start-2 text-body leading-body', SECONDARY)}>{t(checks.heard === 'all' ? 'noneWhy' : 'heardParts')}</span>
          </Row>
        </ul>
        {ask}
      </Card>
    );
  }
  const passed = rows.filter(({ stands }) => stands === 'passed');
  const open = rows.filter(({ stands }) => stands !== 'passed');
  const lacksTests = !hasTests && mayMissTests;
  if (open.length === 0 && !lacksTests) return <Card><Passed checks={passed} isAlone isLast isWorking={isWorking} nowMs={nowMs} /></Card>;
  const row = (check: SeenCheck) => (
    <Row key={check.kind} check={check.kind} stands={check.stands} isQuiet={isWorking} says={words.of(check)}>
      <Command run={check.run} nowMs={nowMs} />
    </Row>
  );
  return (
    <Card>
      <h3 className={cn('px-4 pt-3 text-body leading-body', TERTIARY)}>{t(isWorking ? 'headSoFar' : 'head')}</h3>
      <ul className={cn('grid gap-2.5 px-4 pt-1', passed.length > 0 ? 'pb-1' : 'pb-3.5')}>
        {open.filter(({ stands }) => stands !== 'not-known').map(row)}
        {lacksTests ? <Row stands="no-tests" isQuiet={isWorking} says={t('noTests')} /> : null}
        {open.filter(({ stands }) => stands === 'not-known').map(row)}
      </ul>
      {passed.length > 0 ? <Passed checks={passed} isAlone={false} isLast={ask === null} isWorking={isWorking} nowMs={nowMs} /> : null}
      {ask}
    </Card>
  );
}

const Who = (words: ReactNode) => <span className={cn('font-normal', TERTIARY)}>{words}</span>;

function Card({ children }: { children: ReactNode }) {
  const t = useTranslations('workStatus.startWork.came.checks');
  return <section data-testid="work-checks" aria-label={t('label')} className={cn('flex-none rounded-panel', RAISED_CLASS)}>{children}</section>;
}

export function CheckMark({ stands, isQuiet, className }: { stands: CheckStands | 'none' | 'no-tests'; isQuiet: boolean; className?: string }) {
  const ink = stands === 'failed' ? 'stroke-[color:var(--workshop-act-text)]' : stands === 'passed' && !isQuiet ? 'stroke-[color:var(--color-status-success)]' : 'stroke-[color:var(--color-text-tertiary)]';
  return (
    <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={cn('flex-none', className)}>
      <path d={(stands in MARK && MARK[stands as CheckStands]) || DASH} className={ink} />
    </svg>
  );
}

/** `isQuiet`: nothing is settled while the agent works, and the line keeps its height when it stops. */
function Row({ stands, says, isQuiet, check, children }: { stands: CheckStands | 'none' | 'no-tests'; says: ReactNode; isQuiet: boolean; check?: string; children?: ReactNode }) {
  return (
    <li data-testid="work-checks-row" data-check={check} data-stands={stands} className={LINE}>
      <CheckMark stands={stands} isQuiet={isQuiet} className="mt-0.75" />
      <span className={cn('col-span-2 wrap-anywhere', isQuiet ? cn('text-body leading-body-lg', SECONDARY) : cn('text-body-lg leading-body-lg font-[var(--font-weight-emphasis)]', stands === 'failed' ? 'text-[color:var(--workshop-act-text)]' : 'text-[color:var(--color-text-primary)]'))}>{says}</span>
      {children}
    </li>
  );
}

function Command({ run: { command, endedAt }, nowMs }: { run: SeenCheck['run']; nowMs: number }) {
  const ago = useTranslations('workStatus.age');
  const t = useTranslations('workStatus.startWork.came.checks');
  const age = useRoundAgeAt()(Date.parse(endedAt), nowMs);
  return (
    <>
      <code data-testid="work-checks-command" title={command} className={cn('col-start-2 truncate font-terminal text-code leading-body [font-variant-ligatures:none]', SECONDARY)}>{command}</code>
      <span className={cn('text-body leading-body tabular-nums', TERTIARY)}>{age === null ? t('justNow') : ago('ago', { age })}</span>
    </>
  );
}

/** One line of all that passed, for it asks nothing of the person; the commands wait for a press. */
function Passed({ checks, isAlone, isLast, isWorking, nowMs }: { checks: readonly SeenCheck[]; isAlone: boolean; isLast: boolean; isWorking: boolean; nowMs: number }) {
  const t = useTranslations('workStatus.startWork.came.checks');
  const words = useCheckWords();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-testid="work-checks-passed"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className={cn(LINE, 'w-full items-start pl-4 pr-3.25 text-left text-body leading-body transition-colors hover:bg-[color:var(--color-overlay-2)]', isAlone ? 'min-h-11 rounded-panel py-3' : cn('pb-3 pt-1.5', isLast && !isOpen && 'rounded-b-panel'), FOCUS_CLASS)}
      >
        <CheckMark stands="passed" isQuiet={!isAlone || isWorking} className="mt-0.5" />
        <span className={SECONDARY}>{isAlone ? t.rich(isWorking ? 'allPassedSoFar' : 'allPassed', { names: words.counted(checks), who: Who }) : words.passed(checks)}</span>
        <ChevronUp size={14} aria-hidden className={cn('mt-0.75 transition-transform motion-reduce:transition-none', TERTIARY, !isOpen && 'rotate-180')} />
      </button>
      {isOpen ? (
        <ul className="grid gap-2 px-4 pb-3.5 pt-0.5">
          {checks.map((check) => (
            <li key={check.kind} className={LINE}>
              <span className={cn('col-span-2 col-start-2 text-body leading-body', SECONDARY)}>{words.opened(check)}</span>
              <Command run={check.run} nowMs={nowMs} />
              {check.isBeforeRemoval ? <span data-testid="work-checks-removal" className={cn('col-span-2 col-start-2 text-body leading-body', SECONDARY)}>{t('removedAfter')}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
