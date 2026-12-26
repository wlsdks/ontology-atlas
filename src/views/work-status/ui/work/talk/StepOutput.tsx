import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/features/acp-session';
import type { KeptDetail, OutputShows, Step } from '@/shared/contract/task-asks';
import { call } from '@/shared/lib/atlas-client/call';
import { cn } from '@/shared/lib/cn';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';

import { FOCUS_CLASS } from '../work-classes';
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

/** The whole command and its reason, where the row above holds less than was given. */
function wholeOf(given: KeptDetail['given'], { command, description }: Step): string | null {
  if (given?.kind !== 'command' || (given.command === command && given.description === description)) return null;
  return [given.description, given.command].filter(Boolean).join('\n');
}

/** What a step was given, where its row cuts it, and what it gave back, asked for as it opens. */
export function StepOutput({ of, id, step, label }: { of: TalkOf; id: string; step: Step; label: string }) {
  const [detail, setDetail] = useState<KeptDetail | 'gone' | null>(null);
  const [isWaitShown, setIsWaitShown] = useState(false);
  const keptWords = useKeptWords();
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
  const [output, whole] = detail === 'gone' ? [null, null] : [detail.returned, wholeOf(detail.given, step)];
  if (output === null && whole === null) return <p data-testid="talk-output-gone" className="pb-2 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('earlier')}</p>;
  const kept = output && keptWords(output.shows);
  return (
    <div className="grid gap-1.5">
      {whole === null ? null : <pre tabIndex={0} aria-label={label} data-testid="talk-given" className={cn(OUTPUT_CLASS, 'whitespace-pre-wrap wrap-anywhere')}>{spelledOut(whole)}</pre>}
      {output === null ? null : <pre tabIndex={0} aria-label={label} data-testid="talk-output" className={OUTPUT_CLASS}>{spelledOut(output.text.replace(/\n$/, ''))}</pre>}
      {kept ? <p data-testid="talk-output-kept" className="pb-2 text-body leading-body text-[color:var(--color-text-tertiary)]">{kept}</p> : null}
    </div>
  );
}
