import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { josa } from '@/shared/lib/locale-text/ko-josa';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import { Button, Textarea } from '@/shared/ui';

import type { FirstScreen as FirstState, TeachFolder } from '../model/teach-folder';
import type { TeachAgent } from '../model/use-teach-folder';
import { RunSeconds } from './RunStatus';
import { ConnectAgent, isTyping, StopButton, TERTIARY, Trouble, useSentLine } from './teach-parts';

const EXAMPLES = ['quotes', 'report', 'expenses', 'customers'] as const;

/** One question, one field: the job in a person's own words. */
export function FirstScreen({ folder, first, agent }: { folder: TeachFolder; first: FirstState; agent: TeachAgent }) {
  const t = useTranslations('teachAi');
  const locale = useLocale();
  const knownFailure = useKnownFailure();
  const sent = useSentLine(agent, 'teaching');
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const element = field.current;
    element?.focus({ preventScroll: true });
    element?.setSelectionRange(element.value.length, element.value.length);
  }, []);

  const { text, run, trouble } = first;
  // Only other words help with these, and the press they were sent with is off.
  const needsWords = trouble !== null && trouble.kind !== 'failed';
  useEffect(() => {
    if (needsWords && !isTyping()) field.current?.focus({ preventScroll: true });
  }, [needsWords]);
  const isEmpty = !text.trim();
  const canBegin = !isEmpty && agent.state === 'ready' && run === null && !needsWords;
  const begin = () => {
    if (canBegin) void folder.begin();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !event.metaKey || isImeComposing(event)) return;
    event.preventDefault();
    begin();
  };
  const pick = (job: string) => {
    folder.typeFirst(job);
    field.current?.focus();
  };

  return (
    <div className="mx-auto my-auto flex w-full max-w-[var(--measure-stage-column)] flex-col items-center py-6" data-testid="teach-first">
      <h2 className="text-center text-hero leading-hero font-[var(--font-weight-signature)] tracking-[var(--tracking-display)]">{t('first.question')}</h2>
      <div className="mt-7 flex w-full flex-col gap-3">
        <Textarea
          ref={field}
          leads
          aria-label={t('first.question')}
          rows={3}
          readOnly={run !== null}
          value={text}
          onChange={(event) => folder.typeFirst(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('first.placeholder')}
        />
        {trouble ? (
          <Trouble>
            {trouble.kind === 'refused' ? t('first.refused', { reason: trouble.stop.why, instead: trouble.stop.instead ?? '' }).trim()
              : trouble.kind === 'needs' ? t('first.needs', { thing: trouble.thing, josa: locale === 'ko' ? josa(trouble.thing, 'subject') : '' })
                : knownFailure(trouble.refusal) ?? t('first.failed', { agent: agent.name || 'AI' })}
          </Trouble>
        ) : null}
        <div className="flex min-w-0 items-center justify-between gap-6">
          {isEmpty ? (
            <div className="flex min-w-0 flex-wrap gap-2">
              {EXAMPLES.map((example) => <Button key={example} size="sm" variant="outline" onClick={() => pick(t(`first.${example}`))}>{t(`first.${example}`)}</Button>)}
            </div>
          ) : <p className={cn(TERTIARY, 'min-w-0 tabular-nums')}>{run ? <RunSeconds run={run} message="first.working" /> : sent}</p>}
          {run ? <StopButton onStop={() => folder.stopFirst()} />
            : agent.state === 'missing' ? <ConnectAgent />
              : <Button size="sm" className="flex-none" disabled={!canBegin} onClick={begin} data-testid="teach-begin">{t(trouble?.kind === 'failed' ? 'tryAgain' : 'first.begin')}</Button>}
        </div>
      </div>
    </div>
  );
}
