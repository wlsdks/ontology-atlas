import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'use-intl';

import { showDocument } from '@/entities/docs-vault';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { FOLDED_AWAY, useFoldedList } from '@/shared/lib/navigation/use-folded-list';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { keepSignature, useSignature } from '@/shared/lib/preferences/taught-job-preference';
import { useSurfaceSwap } from '@/shared/lib/render-timing/use-presence';
import { controlClass } from '@/shared/ui';
import { PageListButton } from '@/shared/ui/layout/page-list-button';
import { Area } from '@/shared/ui/surfaces/area';
import { SECTION_WORD } from '@/shared/ui/surfaces/banded-body';

import { newTalk, TALK } from '../model/job-talk';
import { earlierCases, isAtRest, latestCases, nothingLeftToAsk, openedCase, slugOfJob, withOpened, type JobWork } from '../model/job-work';
import { hasFile, type SaidBy, type TeachFolder, type ToKeep } from '../model/teach-folder';
import { RULES_HEADING_ID, type KeepRules } from '../model/use-keep-rules';
import type { TeachAgent } from '../model/use-teach-folder';
import type { Signing } from './AnswerPanel';
import { CaseList } from './CaseList';
import type { ChangeWork } from './change-work';
import { JobAtRest } from './JobAtRest';
import { JobTalk } from './JobTalk';
import { Letter } from './Letter';
import { RulesColumn, useRulesHeading } from './RulesColumn';
import { COLUMNS, holdsFocus } from './teach-parts';

/** One job: at rest until something is handed over, then as mail is read, its cases at the left, the open one whole beside them, its rules at the right. */
export function JobView({ folder, work, who, agent, rules, listSeat }: { /** In the title bar: where the press that brings the cases stands on a narrow page. */ listSeat: HTMLElement | null; folder: TeachFolder; work: JobWork; /** The person's name as typed, while none signs. */ who: string; agent: TeachAgent; rules: KeepRules }) {
  const t = useTranslations('teachAi');
  const signing: Signing = { signs: useSignature(folder.rootPath), who, onWho: folder.typeName, onSign: (name) => keepSignature(folder.rootPath, name) };
  const focus = useFocusIntent();
  const heading = useRulesHeading(work);
  const atRest = isAtRest(work);
  const [beganAtRest] = useState(atRest);
  // The page at rest as it was last seen: it fades out over the one that takes its place.
  const [rested, setRested] = useState(work);
  if (atRest && rested !== work) setRested(work);
  const isLeavingRest = useSurfaceSwap(atRest).leaving === true;
  const one = openedCase(work);
  const { talk } = work;
  // Without its program there is no conversation to show, only the rules.
  const isTalk = work.opened === TALK && talk !== null && agent.id !== null;
  // An agent starts when its conversation is first looked at, not behind a case.
  const [wasTalk, setWasTalk] = useState(isTalk);
  if (isTalk && !wasTalk) setWasTalk(true);
  const list = useFoldedList(one !== null || isTalk, '[data-case],[data-testid=teach-talk]', { readsUnchosen: true });
  const listId = useId();
  const scroll = useKeptScroll(`${folder.rootPath}:teach:${work.id}:${one?.id ?? 'rules'}`);

  // The page itself changes with the job's file, so no notice repeats it.
  const { jobPath } = work;
  useEffect(() => (jobPath === null ? undefined : showDocument(slugOfJob(jobPath))), [jobPath]);

  const change: ChangeWork = (next) => folder.update(work.id, next);
  const isSettled = work.madeUp && nothingLeftToAsk(work);
  const fieldStands = work.fieldOpen || isSettled || work.cases.length === 0;
  const isFilled = fieldStands && work.field.trim() !== '';

  /** The letter of the case `id`, at its question when it asks one. */
  const toLetter = (id: number | null) => focus.focus(() => {
    const letter = document.querySelector<HTMLElement>(id === null ? '[data-letter]' : `[data-letter="${id}"]`);
    return letter?.querySelector<HTMLElement>('[data-testid=teach-ask] textarea') ?? letter;
  }, { preventScroll: true });
  const keep = async (id: string, said: ToKeep, by: SaidBy) => {
    const why = await rules.keep(id, said, by);
    // The panel it was typed in is gone, unless the next question took its place.
    if (why === null && said.kind !== 'sentence') focus.step(() => {
      if (holdsFocus()) return true;
      if (said.kind === 'correct' || atRest) document.getElementById(RULES_HEADING_ID)?.focus({ preventScroll: true });
      else toLetter(null);
      return true;
    });
    return why;
  };
  // What stood here before took the focus with it, as the first screen does when its job arrives.
  useEffect(() => {
    if (!atRest && !holdsFocus()) document.querySelector<HTMLElement>('[data-letter]')?.focus({ preventScroll: true });
  }, [atRest]);
  const last = useRef(0);
  useEffect(() => {
    last.current = Math.max(0, ...work.cases.map((held) => held.id));
  }, [work.cases]);
  const run = () => {
    const first = last.current + 1;
    void folder.doField(work.id);
    focus.focus(() => document.querySelector<HTMLElement>(`[data-case="${first}"]`), { preventScroll: true });
  };
  const toRules = () => {
    const element = document.getElementById(RULES_HEADING_ID);
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const openTalk = () => {
    const begun = newTalk();
    change((now) => ({ ...now, opened: TALK, talk: now.talk ?? begun }));
  };
  const onTalk = agent.id !== null && (talk !== null || (hasFile(work) && work.file === 'there')) ? openTalk : null;
  const column = <RulesColumn work={work} signing={signing} change={change} rules={{ ...rules, keep }} look={one === null && !isTalk ? 'alone' : 'beside'} leads focus={focus} />;

  return (
    <>
      <h2 className="sr-only">{work.name}</h2>
      {listSeat && !atRest ? createPortal(<PageListButton list={list} controls={listId} name="cases" count={latestCases(work).length + earlierCases(work).length} />, listSeat) : null}
      {atRest ? null : (
        <div className={cn('flex h-full min-h-0', beganAtRest && 'motion-swap-in')} data-testid="teach-job">
          <CaseList
            folder={folder}
            work={work}
            agent={agent}
            fieldStands={fieldStands}
            isSettled={isSettled}
            change={change}
            focus={focus}
            onRun={run}
            onEnter={(id) => {
              list.showContent();
              toLetter(id);
            }}
            id={listId}
            list={list}
            onTalk={onTalk}
          />
          <Area left="fold" right="sheet" className={cn('flex-1', list.isShown && FOLDED_AWAY)}>
            {isTalk ? null : (
              <div ref={scroll} className="atlas-scroll-quiet min-h-0 min-w-0 flex-1 overflow-y-auto" data-testid="teach-page">
                <div className={cn(COLUMNS, 'gap-y-10 py-7 @min-[1536px]/page:pt-8')}>
                  {one ? (
                    <article key={one.id} className="motion-swap-in min-w-0">
                      <div className="flex items-baseline justify-between gap-4">
                        <h3 className={SECTION_WORD}>{t(work.madeUp ? 'case.madeUp' : 'case.received')}</h3>
                        <button type="button" onClick={toRules} data-testid="teach-to-rules" className={cn(controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong' }), '-my-1 leading-label tabular-nums @wide/page:hidden')}>{heading}</button>
                      </div>
                      <p className="mt-1.5 whitespace-pre-line text-pretty text-body-lg leading-[1.4375rem] text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]" data-testid="teach-received">{one.text}</p>
                      <Letter
                        work={work}
                        one={one}
                        signing={signing}
                        change={change}
                        keep={keep}
                        leads={!isFilled && work.panel === null}
                        onRedo={(id, note) => void folder.redoOne(work.id, id, note)}
                        onRedoWaiting={(id) => {
                          void folder.redoWaiting(work.id, id);
                          toLetter(id);
                        }}
                        onGoTo={(id) => {
                          change((now) => withOpened(now, id));
                          toLetter(id);
                        }}
                        focus={focus}
                      />
                    </article>
                  ) : null}
                  <div className={cn('min-w-0', one && '@max-wide/page:border-t @max-wide/page:border-[color:var(--color-divider)] @max-wide/page:pt-5')}>
                    {column}
                  </div>
                </div>
              </div>
            )}
            {talk && agent.id && wasTalk ? (
              <div className={cn(COLUMNS, 'min-h-0 min-w-0 flex-1 grid-rows-[minmax(0,1fr)] pt-7 pb-5', !isTalk && 'hidden')} data-testid="teach-talk-page">
                <JobTalk key={agent.id} folder={folder} workId={work.id} job={work.name} jobPath={jobPath} talk={talk} agent={agent} runtimeId={agent.id} isShown={isTalk} />
                {isTalk ? <div className="atlas-scroll-quiet min-h-0 overflow-y-auto @max-wide/page:hidden">{column}</div> : null}
              </div>
            ) : null}
          </Area>
        </div>
      )}
      {atRest || isLeavingRest ? (
        <div className={cn('flex min-h-0 flex-col', !atRest && 'motion-swap-out pointer-events-none absolute inset-x-0 top-0 max-h-full')} inert={!atRest}>
          <JobAtRest folder={folder} work={atRest ? work : rested} agent={agent} signing={signing} change={change} rules={{ ...rules, keep }} onRun={run} onTalk={onTalk} />
        </div>
      ) : null}
    </>
  );
}
