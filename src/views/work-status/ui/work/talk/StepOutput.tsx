import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/features/agent-talk';
import type { KeptDetail, OutputShows, Step } from '@/shared/contract/task-asks';
import { call } from '@/shared/lib/atlas-client/call';
import { cn } from '@/shared/lib/cn';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { AskedThing } from '@/widgets/work-monitor';

import type { StepBody } from '../../../model/talk/talk-rows';
import { FOCUS_CLASS } from '../work-classes';
import { TERMINAL_CLASS } from './talk-classes';
import type { TalkOf } from './use-agent-talk';

/** Shorter than this a wait is not shown. */
const WAIT_SHOWN_MS = 200;

/** Whole lines have their number; of one line that is cut, only its end is here. */
function useKeptWords(): (shows: OutputShows) => string | null {
  const t = useTranslations('workStatus.conversation');
  return (shows) => (shows.kind === 'all' ? null : shows.lines > 1 ? t('keptEnd', { count: shows.lines }) : t('keptEndCut'));
}

/** Of an output that shows by itself, the lines at its end. */
const LINES_OF_END = 6;

const DIM = 'text-[color:var(--terminal-bright-black)]';
const BLOCK_CLASS = cn('atlas-scroll-quiet max-h-96 overflow-auto rounded-micro', FOCUS_CLASS);
const NOTE_CLASS = cn('text-body leading-body', DIM);

type AskedChange = Extract<NonNullable<KeptDetail['given']>, { kind: 'edit' | 'write' | 'tool' }>;

const commandOf = (given: KeptDetail['given'], { command, isCut }: Step): string | null => (isCut && given?.kind === 'command' ? given.command : command);

/** The change it made or tried, or what its line holds only the beginning of. */
const changeOf = (given: KeptDetail['given'], { does, isCut }: Step): AskedChange | null =>
  (does === 'change' || isCut) && (given?.kind === 'edit' || given?.kind === 'write' || given?.kind === 'tool') ? given : null;

/** The last lines that hold something, from where their paragraph begins, and whether more stand above them. */
function endOfOutput(text: string): { shown: string; isCut: boolean } {
  const lines = text.trimEnd().split('\n');
  const begins = Math.max(lines.length - LINES_OF_END, lines.findLastIndex((line) => line.trim() === '') + 1);
  return { shown: lines.slice(begins).join('\n'), isCut: begins > 0 };
}

/** What a step was given and what it gave back, asked for as it opens. */
export function StepOutput({ of, id, body: { step, state, returned }, label, isCommandSaid, isEndOnly, onMore }: {
  of: TalkOf;
  id: string;
  body: StepBody;
  label: string;
  /** The line above holds the whole command. */
  isCommandSaid: boolean;
  /** It came open with its row: a glance, and a press on its line shows all. */
  isEndOnly: boolean;
  /** Whether more is held than the glance shows. */
  onMore: (isMore: boolean) => void;
}) {
  const [detail, setDetail] = useState<KeptDetail | 'gone' | null>(null);
  const [isWaitShown, setIsWaitShown] = useState(false);
  const keptWords = useKeptWords();
  const t = useTranslations('workStatus.conversation');
  useEffect(() => {
    let isLeft = false;
    void call('task_talk_step', { of, step: id }).then((reply) => {
      if (isLeft) return;
      setDetail(reply.kind === 'ok' ? reply.value : 'gone');
      onMore(!isCommandSaid || (reply.kind === 'ok' && reply.value.returned !== null && endOfOutput(reply.value.returned.text).isCut));
    });
    return () => {
      isLeft = true;
    };
  }, [of, id, isCommandSaid, onMore]);
  useTimeout(() => setIsWaitShown(true), detail === null ? { after: WAIT_SHOWN_MS } : null);
  if (detail === null) return isWaitShown ? <div aria-hidden data-testid="talk-output-waits" className="h-5" /> : null;
  const { given, returned: held } = detail === 'gone' ? { given: null, returned: null } : detail;
  const change = changeOf(given, step);
  // A file tool that went through tells back the whole file it was given to change.
  const output = change && state === 'done' ? null : held;
  const command = isCommandSaid ? null : commandOf(given, step);
  const isPartGone = (returned !== 'nothing' && !output && !change) || (step.isCut && !given) || (step.does === 'change' && !change && !output);
  const end = output && (isEndOnly ? endOfOutput(output.text) : { shown: output.text.replace(/\n$/, ''), isCut: false });
  const kept = output && !end?.isCut && keptWords(output.shows);
  return (
    <div className="grid gap-1 pb-1.5 pt-0.5">
      {command === null || isEndOnly ? null : <pre tabIndex={0} aria-label={label} data-testid="talk-given" className={cn(TERMINAL_CLASS, BLOCK_CLASS, 'whitespace-pre-wrap text-[color:var(--terminal-foreground)] wrap-anywhere')}>{spelledOut(command)}</pre>}
      {change === null ? null : <div tabIndex={0} role="region" aria-label={label} data-testid="talk-change" className={cn(BLOCK_CLASS, 'py-1')}><AskedThing what={change} /></div>}
      {end === null || end.shown.trim() === '' ? null : <pre tabIndex={0} aria-label={label} data-testid="talk-output" className={cn(TERMINAL_CLASS, BLOCK_CLASS, DIM)}>{spelledOut(end.shown)}</pre>}
      {kept ? <p data-testid="talk-output-kept" className={NOTE_CLASS}>{kept}</p> : null}
      {isPartGone ? <p data-testid="talk-output-gone" className={NOTE_CLASS}>{t('outputGone')}</p> : null}
    </div>
  );
}
