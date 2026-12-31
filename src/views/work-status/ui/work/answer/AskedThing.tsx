import { useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/features/agent-talk';
import type { Field, Row, TaskAsk } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';
import { ChangedLines } from '@/shared/ui/changed-lines/changed-lines';
import { lastBreakOf, linesBetween } from '@/shared/ui/changed-lines/lines-between';
import { PlanText } from '@/shared/ui/chat-markdown/plan-text';

import { commandSteps } from '../../../model/work/command-steps';
import { blocksOf, withGoneFolded, type LineRange } from '../../../model/work/file-lines';
import type { WriteEffect } from '../../../model/work/written-file';
import { FileLines } from '../file/FileLines';

const CODE = 'font-terminal text-terminal leading-terminal [font-variant-ligatures:none] [tab-size:2]';
const TEXT = `${CODE} whitespace-pre-wrap wrap-anywhere text-[color:var(--color-text-primary)]`;
/** Letters a row of the card holds; only the height of parts not drawn yet reads it. */
const COLUMNS = 90;
/** Its line stands under what is asked, where no long command hides it. */
const SANDBOX_OFF = 'dangerouslyDisableSandbox';
const leavesSandbox = (others: readonly Field[]) => others.some(({ name, value }) => name === SANDBOX_OFF && value === 'true');

/** What is asked, whole: nothing the agent sent is left out. A choice is drawn by `Questions`. `written`: the lines that go and come where a whole file is written anew. */
export function AskedThing({ what, written = null }: { what: Exclude<TaskAsk['what'], { kind: 'choice' }>; written?: readonly Row[] | null }) {
  switch (what.kind) {
    case 'command': return <><Lines text={what.command} steps /><Fields fields={leavesSandbox(what.others) ? what.others.filter(({ name }) => name !== SANDBOX_OFF) : what.others} below /></>;
    case 'write': return <>{written ? <Written rows={written} /> : what.text === '' ? null : <Lines text={what.text} />}<Fields fields={what.others} below /></>;
    case 'edit': return <><Edit before={what.before} after={what.after} /><Fields fields={what.others} below /></>;
    case 'tool': return <><p className={TEXT}>{spelledOut(what.name)}</p><Fields fields={what.fields} below /></>;
    case 'plan': return <PlanText plan={spelledOut(what.plan)} source={<Lines text={what.plan} />} />;
  }
}

/** Several lines with their numbers; one alone as it is, or a step of it on each row. */
function Lines({ text, steps = false }: { text: string; steps?: boolean }) {
  const lines = text.replace(/\n$/, '').split('\n');
  if (lines.length === 1) {
    const rows = steps ? commandSteps(text) : [text];
    return <div className={TEXT}>{rows.map((row, at) => <span key={at} className="block min-h-4.5 pl-[2ch] -indent-[2ch]">{spelledOut(row)}</span>)}</div>;
  }
  return (
    <div className={TEXT}>
      {lines.map((line, at) => (
        <div key={at} className="grid min-h-4.5 gap-x-[2ch]" style={{ gridTemplateColumns: `${String(lines.length).length}ch minmax(0,1fr)` }}>
          <span aria-hidden className="select-none text-right text-[color:var(--color-text-tertiary)]">{at + 1}</span>
          <span>{spelledOut(line)}</span>
        </div>
      ))}
    </div>
  );
}

function Written({ rows }: { rows: readonly Row[] }) {
  const [opened, setOpened] = useState<{ same: readonly LineRange[]; gone: readonly LineRange[] }>({ same: [], gone: [] });
  const blocks = useMemo(() => withGoneFolded(blocksOf(rows, opened.same), opened.gone), [rows, opened]);
  return (
    <div data-testid="work-ask-written" className={cn(CODE, '-mx-[var(--card-pad)] [--line-fold:2.5rem] [--line-pad:var(--card-pad)]')}>
      <FileLines blocks={blocks} isWhole={false} onOpenFold={(range) => setOpened(({ same, gone }) => ({ same: [...same, range], gone }))} onTurnGone={(range) => setOpened(({ same, gone }) => ({ same, gone: gone.some(({ from }) => from === range.from) ? gone.filter(({ from }) => from !== range.from) : [...gone, range] }))} />
    </div>
  );
}

function Edit({ before, after }: { before: string; after: string }) {
  const t = useTranslations('workStatus.startWork.file');
  const lines = useMemo(() => linesBetween({ before, after }), [before, after]);
  const labels = useMemo(() => ({ added: t('added'), removed: t('removed') }), [t]);
  return <div className="-mx-[var(--card-pad)] [--git-code-gutter:2.25rem]"><ChangedLines lines={lines} labels={labels} columns={COLUMNS} besideTerminal /></div>;
}

function Fields({ fields, below = false }: { fields: readonly Field[]; below?: boolean }) {
  if (fields.length === 0) return null;
  return (
    <dl data-testid="work-ask-fields" className={cn(CODE, 'grid grid-cols-[fit-content(14rem)_minmax(0,1fr)] gap-x-4 gap-y-1.5', below && 'mt-2.5')}>
      {fields.map(({ name, value }) => (
        <div key={name} className="contents">
          <dt className="wrap-anywhere text-[color:var(--color-text-tertiary)]">{spelledOut(name)}</dt>
          <dd className="whitespace-pre-wrap wrap-anywhere text-[color:var(--color-text-primary)]">{spelledOut(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

const RISK = 'text-body leading-body text-[color:var(--color-status-warning)]';
const WHY = { secret: 'whySecret', outside: 'whyOutside' } as const;
const WHY_OF_FILE = { binary: 'binary', link: 'link', 'too-large': 'tooLargeHere', unreadable: 'failed', late: 'failed', 'too-many-lines': 'tooManyHere' } as const;

/** Under the title: how much of the file goes, or that nobody can see it here, and why. */
export function WhatGoes({ effect }: { effect: WriteEffect }) {
  const t = useTranslations('workStatus.answerHere');
  const ofFile = useTranslations('workStatus.startWork.file');
  const { says, all, gone, come, why, isLastCopy } = effect;
  const count = (ink: string) => function Count(inner: ReactNode) {
    return <span className={cn('font-[var(--font-weight-emphasis)]', ink)}>{inner}</span>;
  };
  return (
    <div data-testid="work-ask-effect" data-says={says} className="pt-0.5 text-body leading-body tabular-nums break-keep text-[color:var(--color-text-secondary)]">
      <p className={cn(why && RISK)}>{t.rich(says, { all, gone, come, goes: count('text-[color:var(--color-danger-text-strong)]'), comes: count('text-[color:var(--terminal-green)]') })}</p>
      {isLastCopy === false ? null : <p data-testid="work-ask-last-copy" className={RISK}>{t(isLastCopy === null ? 'lastCopyUnknown' : 'lastCopy')}</p>}
      {why ? <p data-testid="work-ask-why">{why === 'secret' || why === 'outside' ? t(WHY[why]) : ofFile(WHY_OF_FILE[why])}</p> : null}
    </div>
  );
}

const QUIET = 'text-body leading-body text-[color:var(--color-text-tertiary)]';
const SAID = 'wrap-anywhere text-body leading-body text-[color:var(--color-text-secondary)]';
const MINUTE_MS = 60_000;

/** Under what is asked, never cut: the agent's own words for it, where it works, and what a press would do beyond it. */
export function AboutAsked({ ask }: { ask: TaskAsk }) {
  const lines = useAboutLines(ask);
  return lines.length === 0 ? null : <div className="grid gap-0.5">{lines}</div>;
}

function useAboutLines({ what, elsewhere }: TaskAsk): ReactNode[] {
  const t = useTranslations('workStatus.answerHere');
  const lines: ReactNode[] = [];
  const say = (key: string, words: ReactNode, className: string = SAID) => lines.push(<p key={key} className={className}>{words}</p>);
  if (what.kind === 'plan') say('plan', t('planAsks'));
  if (what.kind === 'edit') {
    const lastBreak = lastBreakOf(what);
    if (lastBreak) say('lastBreak', t(lastBreak === 'goes' ? 'lastBreakGoes' : 'lastBreakComes'));
    if (what.everywhere) say('everywhere', t('everywhere'));
  }
  if (what.kind === 'command') {
    if (what.description !== null || elsewhere === null) {
      say('about', (
        <>
          {what.description === null ? null : <span>“{spelledOut(what.description)}”</span>}
          {elsewhere === null ? <span className="text-[color:var(--color-text-tertiary)]">{t('startsHere')}</span> : null}
        </>
      ), cn(SAID, 'flex flex-wrap gap-x-3 gap-y-0.5'));
    }
    if (leavesSandbox(what.others)) lines.push(<p key="sandbox" data-testid="work-ask-sandbox" className={RISK}>{t('outsideSandbox')}</p>);
  }
  if (elsewhere !== null) {
    lines.push(
      <p key="folder" data-testid="work-ask-folder" className={RISK}>
        {t(what.kind === 'command' ? 'startsOutside' : 'worksOutside')} <span className={TEXT}>{spelledOut(elsewhere)}</span>
      </p>,
    );
  }
  if (what.kind === 'command' && (what.inBackground || what.limitMs !== null)) {
    const { limitMs } = what;
    say('how', (
      <>
        {what.inBackground ? <span>{t('background')}</span> : null}
        {limitMs === null ? null : <span>{limitMs >= MINUTE_MS && limitMs % MINUTE_MS === 0 ? t('limitMinutes', { count: limitMs / MINUTE_MS }) : t('limitSeconds', { count: Math.ceil(limitMs / 1000) })}</span>}
      </>
    ), cn(QUIET, 'flex flex-wrap gap-x-3'));
  }
  return lines;
}
