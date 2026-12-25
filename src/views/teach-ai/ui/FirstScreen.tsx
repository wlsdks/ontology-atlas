import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { josa } from '@/shared/lib/locale-text/ko-josa';
import { Button, Textarea } from '@/shared/ui';
import { FailureDetails } from '@/shared/ui/status/failure-details';

import type { WorkRun } from '../model/job-work';
import type { FirstScreen as FirstState, TeachFolder } from '../model/teach-folder';
import type { TeachAgent } from '../model/use-teach-folder';
import { RunRepair } from './RunRepair';
import { ConnectAgent, FIELD_GROUND, holdsFocus, NotRead, StopButton, TERTIARY, useSentLine, Warning } from './teach-parts';
import { useRunFailure } from './use-run-failure';
import { useSeconds } from './use-seconds';

const EXAMPLES = ['quotes', 'report', 'expenses', 'customers'] as const;

/** One question, one field: the job in a person's own words. */
export function FirstScreen({ folder, first, agent, notRead, isAdding }: {
  folder: TeachFolder;
  first: FirstState;
  agent: TeachAgent;
  notRead: readonly string[];
  /** A job stands behind it. */
  isAdding: boolean;
}) {
  const t = useTranslations('teachAi');
  const tTrouble = useTranslations('acpChat.trouble');
  const locale = useLocale();
  const sent = useSentLine(agent, 'teaching');
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const element = field.current;
    element?.focus({ preventScroll: true });
    element?.setSelectionRange(element.value.length, element.value.length);
  }, []);

  const { text, run, trouble } = first;
  const readFailure = useRunFailure();
  const failure = trouble?.kind === 'failed' ? readFailure(trouble, t('first.failed', { agent: agent.name || 'AI' })) : null;
  // Only other words help with these, and the press they were sent with is off.
  const needsWords = trouble !== null && trouble.kind !== 'failed';
  useEffect(() => {
    if (needsWords && !holdsFocus()) field.current?.focus({ preventScroll: true });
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
    <div className="atlas-scroll-quiet h-full overflow-y-auto px-8" data-testid="teach-first">
      <div className={cn('mx-auto w-full max-w-[var(--measure-stage-column)] pt-31 pb-7', FIELD_GROUND)}>
        <h2 className="pb-5 text-display leading-display font-[var(--font-weight-signature)] tracking-[var(--tracking-display)]">{t('first.question')}</h2>
        <div className="[&_textarea]:min-h-23.5">
          <Textarea
            ref={field}
            size="lg"
            aria-label={t('first.question')}
            rows={3}
            autoGrow
            maxRows={12}
            readOnly={run !== null}
            value={text}
            onChange={(event) => folder.typeFirst(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t('first.placeholder')}
          />
        </div>
        {/* Never over words that can still be used. */}
        {run === null && (isEmpty || needsWords) ? (
          <div className="flex min-w-0 flex-wrap gap-2 pt-3">
            {EXAMPLES.map((example) => <Button key={example} size="xs" variant="outline" onClick={() => pick(t(`first.${example}`))}>{t(`first.${example}`)}</Button>)}
          </div>
        ) : null}
        {trouble ? (
          <div className="flex min-w-0 flex-col gap-1 pt-4">
            <Warning role="alert">
              {trouble.kind === 'refused' ? t('first.refused', { reason: trouble.stop.why, instead: trouble.stop.instead ?? '' }).trim()
                : trouble.kind === 'needs' ? t('first.needs', { thing: trouble.thing, josa: locale === 'ko' ? josa(trouble.thing, 'subject') : '' })
                  : failure?.sentence}
            </Warning>
            <FailureDetails label={tTrouble('details')} raw={failure?.raw} className="pl-6.5" />
          </div>
        ) : null}
        <div className="flex min-w-0 items-center gap-4 pt-5 has-[[role=group]]:flex-wrap">
          {run ? <StopButton onStop={() => folder.stopFirst()} />
            : agent.state === 'missing' ? <ConnectAgent />
              : (
                <div className="flex flex-none flex-wrap items-center gap-2 has-[[role=group]]:basis-full">
                  <RunRepair repair={failure?.repair ?? null} onSignedIn={() => void folder.begin()}>
                    <Button size="sm" variant={failure?.repair ? 'outline' : undefined} disabled={!canBegin} onClick={begin} data-testid="teach-begin">{t(failure ? 'tryAgain' : 'first.begin')}</Button>
                  </RunRepair>
                </div>
              )}
          {isAdding && !run ? <Button size="sm" variant="outline" className="-ml-2 flex-none" onClick={() => folder.leaveAdding()}>{t('cancel')}</Button> : null}
          {run ? <Working run={run} /> : sent ? <p className={cn(TERTIARY, 'min-w-0')}>{sent}</p> : null}
        </div>
        <NotRead paths={notRead} className="pt-5" />
      </div>
    </div>
  );
}

function Working({ run }: { run: WorkRun }) {
  const t = useTranslations('teachAi');
  const seconds = useSeconds(run.startedAt);
  return (
    <p className="flex min-w-0 items-center gap-2.5 text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">
      <span aria-hidden className="motion-writing-dot" />
      {run.downloadedMb !== null ? t('downloading', { mb: run.downloadedMb }) : t('first.working', { seconds })}
    </p>
  );
}
