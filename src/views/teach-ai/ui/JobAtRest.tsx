import { useEffect, useRef, type ReactNode } from 'react';
import { MessageSquare } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFocusIntent, type FocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { Button, LiveAnnouncer, Textarea } from '@/shared/ui';
import { Area } from '@/shared/ui/surfaces/area';
import { BAND_CELL, BAND_LEFT, BAND_LINE, BAND_PRESS, SECTION_WORD } from '@/shared/ui/surfaces/banded-body';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { sentenceOf, type JobWork } from '../model/job-work';
import type { TeachFolder } from '../model/teach-folder';
import { RULES_HEADING_ID, type KeepRules } from '../model/use-keep-rules';
import type { TeachAgent } from '../model/use-teach-folder';
import type { Signing } from './AnswerPanel';
import { HandOver, SplitChoice, useHandOver } from './CaseField';
import type { ChangeWork } from './change-work';
import { AddRule, JobSentence, lastOf, Rules, RulesName, standingRules } from './RulesColumn';
import { RunRepair } from './RunRepair';
import { COLUMNS, holdsFocus, StopRun, useDeclinedWords, useSentLine, Warning, Working } from './teach-parts';
import { useRunFailure } from './use-run-failure';

/** The left column is as wide as the list of cases, so its edge stands still when work begins. */
const BAND = 'grid grid-cols-[18.75rem_minmax(0,1fr)] @max-fold/page:grid-cols-1 @wide/page:grid-cols-[22.5rem_minmax(0,1fr)] @min-[1536px]/page:grid-cols-[25rem_minmax(0,1fr)]';
/** The field is the cell itself, and its text has the size and the place a received text has in a letter. */
const CELL = [
  BAND_CELL,
  // Without a sentence over it the field stands in the area's corner, and its line follows it.
  '[section:first-child>&]:rounded-tr-panel',
  'block cursor-text pt-4 pb-5 has-[textarea:focus-visible]:ring-[color:var(--color-indigo-focus-ring)]',
  '[&_textarea]:min-h-[7.1875rem] [&_textarea]:w-full [&_textarea]:leading-[1.4375rem] [&_textarea]:text-[color:var(--color-text-secondary)] @wide/page:[&_textarea]:min-h-[8.625rem]',
].join(' ');

interface Props {
  folder: TeachFolder;
  work: JobWork;
  agent: TeachAgent;
  signing: Signing;
  change: ChangeWork;
  rules: KeepRules;
  onRun: () => void;
  /** Opens the job's conversation; `null` while nothing here can hold one. */
  onTalk: (() => void) | null;
}

/** A job nothing was handed over in yet: its sentence, the field for a received text, and its rules, one under the other. */
export function JobAtRest({ folder, work, agent, signing, change, rules, onRun, onTalk }: Props) {
  const t = useTranslations('teachAi');
  const focus = useFocusIntent();
  const scroll = useKeptScroll(`${folder.rootPath}:teach:${work.id}:rest`);
  const sentence = standingRules(work).find((rule) => rule.isJobSentence);
  const { last, undoLast } = lastOf(work, rules);
  // Its place is held until the file is read, so the field does not move under the hand.
  const isUnread = work.jobPath !== null && work.file === 'there' && work.rules === null;
  const leads = work.field.trim() === '';
  return (
    <Area left="sheet" right="sheet" data-testid="teach-rest">
      <div ref={scroll} className="atlas-scroll-quiet min-h-0 overflow-y-auto">
        {sentence || isUnread ? (
          <section className={BAND}>
            <div className={cn(BAND_LEFT, BAND_LINE, 'pt-7 @min-[1536px]/page:pt-8')}>
              <div className="flex w-full items-baseline justify-between gap-3">
                <h3 className={SECTION_WORD}>{t('rules.first')}</h3>
                {sentence && sentence.number === last?.rule ? <button type="button" onClick={undoLast} data-testid="teach-undo" className={cn(BAND_PRESS, '-my-1')}>{t('undo.press')}</button> : null}
              </div>
            </div>
            <div className={cn(COLUMNS, BAND_LINE, 'py-6 @min-[1536px]/page:pt-7')}>
              {sentence ? <JobSentence rule={sentence} work={work} signing={signing} change={change} keep={rules.keep} leads={leads} focus={focus} /> : <div className="h-6" />}
            </div>
          </section>
        ) : null}
        <Received folder={folder} work={work} agent={agent} change={change} onRun={onRun} onTalk={onTalk} />
        <section aria-labelledby={RULES_HEADING_ID} data-testid="teach-rules" className={BAND}>
          <div className={cn(BAND_LEFT, 'pt-5.5 pb-3.5')}>
            <RulesName work={work} />
            <AddRule work={work} change={change} focus={focus} isMarked className={cn(BAND_PRESS, 'mt-1.5 gap-1.5')} />
          </div>
          <div className={cn(COLUMNS, 'pt-1.5 pb-3.5')}>
            <div className="min-w-0">
              <Rules work={work} signing={signing} change={change} rules={rules} look="across" leads={leads} focus={focus} />
              {isUnread ? null : <Finding folder={folder} work={work} agent={agent} focus={focus} />}
            </div>
          </div>
        </section>
      </div>
    </Area>
  );
}

/** Where a received text goes in, what becomes of it, and the press that hands it over. */
function Received({ folder, work, agent, change, onRun, onTalk }: Pick<Props, 'folder' | 'work' | 'agent' | 'change' | 'onRun' | 'onTalk'>) {
  const t = useTranslations('teachAi');
  const readFailure = useRunFailure();
  const sent = useSentLine(agent, 'case');
  const { count, canRun, onKey } = useHandOver(work, agent, onRun);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!holdsFocus()) field.current?.focus({ preventScroll: true });
  }, []);
  // A run that finds nothing says so beside the rules.
  const isRefused = work.failed && !work.madeUp;
  return (
    <section className={BAND} data-testid="teach-field" onKeyDown={onKey}>
      <div className={cn(BAND_LEFT, 'pt-5')}>
        <h3 className={SECTION_WORD}>{t('case.received')}</h3>
        {onTalk ? (
          <button type="button" onClick={onTalk} data-testid="teach-talk" className={cn(BAND_PRESS, 'mt-2.5 gap-2')}>
            <MessageSquare size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
            {t('talk.pressFile')}
          </button>
        ) : null}
      </div>
      <label className={CELL}>
        <span className={COLUMNS}>
          <Textarea
            ref={field}
            frame="bare"
            size="lg"
            aria-label={t('case.received')}
            autoGrow
            maxRows={12}
            value={work.field}
            onChange={(event) => {
              const { value } = event.target;
              change((now) => ({ ...now, field: value, failed: now.failed && now.madeUp }));
            }}
            placeholder={t('case.placeholderRest')}
          />
        </span>
      </label>
      <div className={cn(BAND_LEFT, BAND_LINE, 'justify-center')}>
        <SplitChoice count={count} split={work.split} onSplit={(split) => folder.setSplit(work.id, split)} />
      </div>
      <div className={cn(COLUMNS, BAND_LINE, 'py-3.5')}>
        <div className="flex min-h-10 min-w-0 items-center gap-6">
          <div className="min-w-0 flex-1">
            {isRefused ? <Warning role="alert" testId="teach-refused">{readFailure(work, t('case.refused')).sentence}</Warning>
              : sent ? <p className="text-body leading-body text-pretty text-[color:var(--color-text-tertiary)]">{sent}</p> : null}
          </div>
          <HandOver agent={agent} count={count} canRun={canRun} onRun={onRun} />
        </div>
      </div>
    </section>
  );
}

/** Finds what the agent does not know of a job without rules: the press, how the run goes, and why it brought nothing. */
function Finding({ folder, work, agent, focus }: Pick<Props, 'folder' | 'work' | 'agent'> & { focus: FocusIntent }) {
  const t = useTranslations('teachAi');
  const readFailure = useRunFailure();
  const declinedWords = useDeclinedWords();
  const { run, declined } = work;
  const hasRules = standingRules(work).some((rule) => !rule.isJobSentence);
  // A file that is gone or cannot be read has its own press over the rules.
  if (!run && (hasRules || work.file !== 'there')) return null;
  const find = () => {
    void folder.find(work.id);
    focus.focus(() => document.querySelector<HTMLElement>('[data-testid=teach-rest] [data-testid=teach-stop]'));
  };
  const stop = () => {
    folder.stop(work.id);
    focus.focus('find');
  };
  const failure = work.failed && work.madeUp ? readFailure(work, t('rules.notFound', { agent: agent.name || 'AI' })) : null;
  const press = (label: string) => <Button ref={focus.target('find')} size="sm" variant="outline" className="flex-none" disabled={agent.state !== 'ready'} onClick={find} data-testid="teach-find">{label}</Button>;
  const row = (says: ReactNode, does: ReactNode) => (
    <div className="mt-2 flex min-h-8 items-center gap-4" data-testid="teach-finding">
      <LiveAnnouncer message={run ? t('run.started') : ''} />
      <div className="min-w-0 flex-1">{says}</div>
      {does}
    </div>
  );
  if (run) return row(<Working run={run} />, <StopRun onStop={stop} />);
  if (failure) return row(<Warning role="status">{failure.sentence}</Warning>, <RunRepair repair={failure.repair} variant="outline">{press(t('tryAgain'))}</RunRepair>);
  // Only another sentence helps, and it stands at the top.
  if (declined && declined.sentence === sentenceOf(work)) return row(<Warning role="status">{declinedWords(declined.why)}</Warning>, null);
  return row(<p className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('rules.none')}</p>, press(t('first.begin')));
}
