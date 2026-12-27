import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { holdsCommandKey } from '@/shared/lib/keyboard/command-key';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { WorkToTeach } from '@/shared/lib/organization/work-to-teach';
import { Button, Textarea } from '@/shared/ui';
import { FailureDetails } from '@/shared/ui/status/failure-details';

import type { JobWork } from '../model/job-work';
import type { FirstScreen as FirstState, TeachFolder } from '../model/teach-folder';
import type { TeachAgent } from '../model/use-teach-folder';
import { RunRepair } from './RunRepair';
import { ConnectAgent, FIELD_GROUND, holdsFocus, NotRead, StopRun, TERTIARY, useDeclinedWords, useSentLine, Warning, Working } from './teach-parts';
import { TaughtBefore } from './TaughtBefore';
import { useRunFailure } from './use-run-failure';

const EXAMPLES = ['quotes', 'report', 'expenses', 'customers'] as const;

/** One question, one field: the job in a person's own words. */
export function FirstScreen({ folder, first, agent, notRead, isAdding, unlinked, onChooseJob, onFill }: {
  folder: TeachFolder;
  first: FirstState;
  agent: TeachAgent;
  notRead: readonly string[];
  /** A job stands behind it. */
  isAdding: boolean;
  /** The jobs whose files name no work, in tab order. */
  unlinked: readonly JobWork[];
  onChooseJob: (id: string, work: WorkToTeach) => void;
  /** Puts the offered work in place of the typed words. */
  onFill: () => void;
}) {
  const t = useTranslations('teachAi');
  const tTrouble = useTranslations('agentTalk.trouble');
  const declinedWords = useDeclinedWords();
  const sent = useSentLine(agent, 'teaching');
  const { text, run, trouble, work, offered } = first;
  const about = work ?? offered;
  const question = work ? t('first.questionFor', { work: work.title }) : t('first.question');
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const element = field.current;
    element?.focus({ preventScroll: true });
    element?.setSelectionRange(element.value.length, element.value.length);
    // A long fill is taller than the field, and the caret does not bring its own line into view.
    element?.scrollTo({ top: element.scrollHeight });
  }, [work]);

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
    if (event.key !== 'Enter' || !holdsCommandKey(event) || isImeComposing(event)) return;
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
        <h2 className="pb-5 text-display leading-display font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] wrap-anywhere">{question}</h2>
        <div className="[&_textarea]:min-h-23.5">
          <Textarea
            ref={field}
            size="lg"
            aria-label={question}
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
        {offered ? <Kept work={offered} canFill={run === null} onFill={onFill} /> : work ? <CameFrom work={work} /> : run === null && (isEmpty || needsWords) ? (
          <div className="flex min-w-0 flex-wrap gap-2 pt-3">
            {EXAMPLES.map((example) => <Button key={example} size="xs" variant="outline" onClick={() => pick(t(`first.${example}`))}>{t(`first.${example}`)}</Button>)}
          </div>
        ) : null}
        {trouble ? (
          <div className="flex min-w-0 flex-col gap-1 pt-4">
            <Warning role="alert">
              {trouble.kind === 'failed' ? failure?.sentence : declinedWords(trouble)}
            </Warning>
            <FailureDetails label={tTrouble('details')} raw={failure?.raw} className="pl-6.5" />
          </div>
        ) : null}
        <div className="flex min-w-0 items-center gap-4 pt-5">
          {run ? <StopRun onStop={() => folder.stopFirst()} />
            : agent.state === 'missing' ? <ConnectAgent />
              : (
                <div className="flex flex-none items-center gap-2">
                  <RunRepair repair={failure?.repair ?? null}>
                    <Button size="sm" variant={failure?.repair ? 'outline' : undefined} disabled={!canBegin} onClick={begin} data-testid="teach-begin">{t(failure ? 'tryAgain' : 'first.begin')}</Button>
                  </RunRepair>
                </div>
              )}
          {isAdding && !run ? <Button size="sm" variant="outline" className="-ml-2 flex-none" onClick={() => folder.leaveAdding()}>{t('cancel')}</Button> : null}
          {run ? <Working run={run} /> : sent ? <p className={cn(TERTIARY, 'min-w-0')}>{sent}</p> : null}
        </div>
        {about && run === null && unlinked.length > 0 ? <TaughtBefore work={about.title} jobs={unlinked} onChoose={(id) => onChooseJob(id, about)} /> : null}
        <NotRead paths={notRead} className="pt-5" />
      </div>
    </div>
  );
}

/** Where the text in the field came from, and what is missing in it. */
function CameFrom({ work }: { work: WorkToTeach }) {
  const t = useTranslations('teachAi.first');
  const scope = useTranslations('organization.band')('teachScope');
  // A name alone took nothing from the sources.
  const from = work.text === work.title ? null : t(work.leftOut === null ? 'cameFromAll' : 'cameFrom', { work: work.title });
  return (
    <div className="flex min-w-0 flex-col gap-0.5 pt-2.5 text-body leading-body wrap-anywhere" data-testid="teach-came-from">
      {work.leftOut === null ? null : <p className="text-[color:var(--color-text-primary)]">{t('leftOut', { subjects: work.leftOut })}</p>}
      <p className="text-[color:var(--color-text-tertiary)]">{[from, scope].filter(Boolean).join(' ')}</p>
    </div>
  );
}

/** A work was brought while words stood in the field: they are still there. */
function Kept({ work, canFill, onFill }: { work: WorkToTeach; canFill: boolean; onFill: () => void }) {
  const t = useTranslations('teachAi.first');
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pt-2.5" data-testid="teach-kept-typed">
      <p className="text-body leading-body text-[color:var(--color-text-primary)]">{t('keptTyped')}</p>
      {canFill ? <Button size="xs" variant="outline" className="min-w-0" onClick={onFill}><span className="truncate">{t('fillInstead', { work: work.title })}</span></Button> : null}
    </div>
  );
}
