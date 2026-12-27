import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/features/acp-session';
import type { KeptDetail, OutputShows, Step } from '@/shared/contract/task-asks';
import { call } from '@/shared/lib/atlas-client/call';
import { cn } from '@/shared/lib/cn';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';

import type { StepBody } from '../../../model/talk/talk-rows';
import { AskedThing } from '../answer/AskedThing';
import { FOCUS_CLASS } from '../work-classes';
import { useMissingKeys } from './past-talk';
import { CODE_CLASS } from './talk-classes';
import type { TalkOf } from './use-agent-talk';

/** Shorter than this a wait is not shown. */
const WAIT_SHOWN_MS = 200;

/** Whole lines have their number; of one line that is cut, only its end is here. */
function useKeptWords(): (shows: OutputShows) => string | null {
  const t = useTranslations('workStatus.conversation');
  return (shows) => (shows.kind === 'all' ? null : shows.lines > 1 ? t('keptEnd', { count: shows.lines }) : t('keptEndCut'));
}

const OUTPUT_CLASS = cn(CODE_CLASS, 'atlas-scroll-quiet max-h-80 overflow-auto rounded-card bg-[color:var(--color-overlay-1)] px-3.5 py-2.5 text-[color:var(--color-text-secondary)]', FOCUS_CLASS);
const NOTE_CLASS = 'pb-2 text-body leading-body text-[color:var(--color-text-tertiary)]';

type AskedChange = Extract<NonNullable<KeptDetail['given']>, { kind: 'edit' | 'write' | 'tool' }>;

const commandOf = (given: KeptDetail['given'], { command, isCut }: Step): string | null => (isCut && given?.kind === 'command' ? given.command : command);

/** The change it made or tried, or what its line holds only the beginning of. */
const changeOf = (given: KeptDetail['given'], { does, isCut }: Step): AskedChange | null =>
  (does === 'change' || isCut) && (given?.kind === 'edit' || given?.kind === 'write' || given?.kind === 'tool') ? given : null;

/** What a step was given and what it gave back, asked for as it opens. */
export function StepOutput({ of, id, body: { step, state, returned }, label }: { of: TalkOf; id: string; body: StepBody; label: string }) {
  const [detail, setDetail] = useState<KeptDetail | 'gone' | null>(null);
  const [isWaitShown, setIsWaitShown] = useState(false);
  const keptWords = useKeptWords();
  const missing = useMissingKeys();
  const t = useTranslations('workStatus.conversation');
  useEffect(() => {
    let isLeft = false;
    void call('task_talk_step', { of, step: id }).then((reply) => {
      if (!isLeft) setDetail(reply.kind === 'ok' ? reply.value : 'gone');
    });
    return () => {
      isLeft = true;
    };
  }, [of, id]);
  useTimeout(() => setIsWaitShown(true), detail === null ? { after: WAIT_SHOWN_MS } : null);
  if (detail === null) return isWaitShown ? <div aria-hidden data-testid="talk-output-waits" className="h-18.5 rounded-card bg-[color:var(--color-overlay-1)]" /> : null;
  const { given, returned: held } = detail === 'gone' ? { given: null, returned: null } : detail;
  const change = changeOf(given, step);
  // A file tool that went through tells back the whole file it was given to change.
  const output = change && state === 'done' ? null : held;
  const command = commandOf(given, step);
  const isPartGone = (returned !== 'nothing' && !output && !change) || (step.isCut && !given) || (step.does === 'change' && !change && !output);
  const kept = output && keptWords(output.shows);
  return (
    <div className="grid gap-1.5">
      {command === null ? null : <pre tabIndex={0} aria-label={label} data-testid="talk-given" className={cn(OUTPUT_CLASS, 'whitespace-pre-wrap wrap-anywhere')}>{spelledOut(command)}</pre>}
      {change === null ? null : <div tabIndex={0} role="region" aria-label={label} data-testid="talk-change" className={cn('atlas-scroll-quiet max-h-80 overflow-y-auto rounded-card bg-[color:var(--color-overlay-1)] px-[var(--card-pad)] py-2.5', FOCUS_CLASS)}><AskedThing what={change} /></div>}
      {output === null ? null : <pre tabIndex={0} aria-label={label} data-testid="talk-output" className={OUTPUT_CLASS}>{spelledOut(output.text.replace(/\n$/, ''))}</pre>}
      {kept ? <p data-testid="talk-output-kept" className={NOTE_CLASS}>{kept}</p> : null}
      {isPartGone ? <p data-testid="talk-output-gone" className={NOTE_CLASS}>{t(missing.earlier)}</p> : null}
    </div>
  );
}
