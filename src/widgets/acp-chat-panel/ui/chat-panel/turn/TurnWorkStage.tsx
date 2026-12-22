import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useRowDisclosure } from '@/shared/lib/list-rows/use-row-disclosure';
import { MOTION } from '@/shared/motion';
import { WorkTrail } from '@/shared/motion/status-glyphs/WorkTrail';
import { CELEBRATION_MOTIONS, ORGANIZATION_ROW_FRAMES, PLAY_ROW_FRAMES, WORK_ROW_FRAMES } from '@/shared/ui/marks/moru/moru-rows';

import { BUILD_STEPS, type TurnActivity, type TurnWrites } from '../../turn-activity';
import { workingShimmer } from '@/shared/lib/agent-chat/working-ink';
import { MoruFloor } from './moru-stage/MoruFloor';
import { FIRST_STAGE_MEMORY, type FolderKind } from './moru-stage/moru-playlist';
import type { ChatT, SessionState } from '../chat-panel-props';
import { holdFor } from '@/shared/lib/scheduling/delays';

const BUILD_STEP_NAMES = ['read', 'concepts', 'relations', 'finish'] as const;

const STAGE_ROWS = [
  ...Object.keys(WORK_ROW_FRAMES),
  ...Object.keys(ORGANIZATION_ROW_FRAMES),
  ...Object.keys(PLAY_ROW_FRAMES),
  ...CELEBRATION_MOTIONS,
  'monitor-read',
  'desk-type',
  'settle-in',
  'galumph',
  'galumph-left',
];

/** From the finishing gesture's first pose: the longest gesture (`success`, about four seconds) and a beat of rest. */
export const TURN_DONE_HOLD_MS = Math.round(MOTION.expressive.duration * 1_000) * 7;

export interface TurnWork {
  turnId: string;
  phase: 'working' | 'done';
  activity: TurnActivity;
  plan: SessionState['reportedPlan'];
}

const sameWork = (a: TurnWork, b: TurnWork) =>
  a.turnId === b.turnId
  && a.phase === b.phase
  && a.activity.kind === b.activity.kind
  && a.activity.label?.kind === b.activity.label?.kind
  && a.activity.label?.text === b.activity.label?.text
  && a.activity.target === b.activity.target
  && a.activity.steps === b.activity.steps
  && a.activity.written.concepts === b.activity.written.concepts
  && a.activity.written.relations === b.activity.written.relations
  && a.activity.buildStep === b.activity.buildStep
  && a.plan?.done === b.plan?.done
  && a.plan?.total === b.plan?.total;

function writtenLine(t: ChatT, { concepts, relations }: TurnWrites): string | null {
  if (concepts > 0 && relations > 0) return t('work.wrote.both', { concepts, relations });
  if (concepts > 0) return t('work.wrote.concepts', { concepts });
  if (relations > 0) return t('work.wrote.relations', { relations });
  return null;
}

/**
 * The current turn's work in a band above the composer, outside the scrolling transcript so arriving
 * text never moves it. The bar is the agent's plan or a sweep that claims no fraction; a finished
 * turn gets one celebration, then the stage folds away so the answer stays last.
 */
export function TurnWorkStage({ t, work, folder }: { t: ChatT; work: TurnWork | null; folder: FolderKind }) {
  // The last work stays drawn while the stage folds away after a stop or a finish.
  const [shown, setShown] = useState(work);
  if (work && (!shown || !sameWork(work, shown))) setShown(work);
  const [dancedTurnId, setDancedTurnId] = useState<string | null>(null);
  const doneTurnId = work?.phase === 'done' ? work.turnId : null;
  // What Moru last did and where it stood, kept across this panel's turns.
  const stageMemory = useRef(FIRST_STAGE_MEMORY);
  const [finishingTurnId, setFinishingTurnId] = useState<string | null>(null);
  const finishStarted = useCallback(() => setFinishingTurnId(doneTurnId), [doneTurnId]);

  useEffect(() => {
    if (doneTurnId === null || finishingTurnId !== doneTurnId) return undefined;
    const timer = holdFor(() => setDancedTurnId(doneTurnId), TURN_DONE_HOLD_MS);
    return () => timer();
  }, [doneTurnId, finishingTurnId]);

  const turnStarted = shown !== null;
  useEffect(() => {
    // A row first loads when its clip first plays; warm every row a turn can show so a swap is never blank.
    if (!turnStarted) return;
    for (const row of STAGE_ROWS) new Image().src = `/brand/mascot-${row}-row-128.png`;
  }, [turnStarted]);

  const sceneKind = shown?.activity.kind ?? 'thinking';
  const finishing = shown?.phase === 'done';
  const scene = useMemo(() => ({ kind: sceneKind, folder, finishing }), [sceneKind, folder, finishing]);

  const open = work !== null && !(doneTurnId !== null && dancedTurnId === doneTurnId);
  const { mounted, boxRef, contentRef } = useRowDisclosure(open);
  if (!mounted || !shown) return null;

  const { phase, activity, plan } = shown;
  const done = phase === 'done';
  const label = activity.label;
  const headline = done
    ? t('work.done')
    : label && label.text
      ? label.kind === 'known'
        ? t(`tool.${label.text}`)
        : label.kind === 'kind'
          ? t(`toolKind.${label.text}`)
          : label.text
      : t(activity.kind === 'answering' ? 'work.answering' : 'work.thinking');
  // What the turn wrote outranks how many calls it made; the line holds one of them beside the plan.
  const counts = [
    writtenLine(t, activity.written) ?? (activity.steps > 0 ? t('work.steps', { count: activity.steps }) : null),
    plan ? t('work.plan', { done: plan.done, total: plan.total }) : null,
  ].filter((part) => part !== null);

  return (
    <div
      ref={boxRef}
      role="group"
      aria-label={t('work.progressLabel')}
      data-testid="acp-turn-work"
      data-state={open ? 'open' : 'closed'}
      data-work-phase={phase}
      data-work-kind={activity.kind}
      className="ai-row-disclosure -mt-3 shrink-0"
      inert={!open}
    >
      <div ref={contentRef} className="ai-row-disclosure-body">
        <div className="grid w-full justify-items-center gap-1 pt-3 text-center">
          {/* In a window short for its text size (720px at the larger ones) the transcript and the composer
              keep the room: Moru folds away whole, and still runs, for its finish ends the stage. */}
          <div className="max-h-[clamp(0px,calc((100dvh-44rem)*999),8rem)] w-full overflow-hidden">
            <MoruFloor key={shown.turnId} scene={scene} memoryRef={stageMemory} onFinishStart={finishStarted} />
          </div>
          <div className="grid w-full max-w-[18rem] justify-items-center gap-1">
            <span
              data-testid="acp-turn-work-now"
              className={`mt-1 max-w-full truncate text-body text-[color:var(--color-text-primary)] ${done ? '' : workingShimmer(true)}`}
            >
              {headline}
            </span>
            <span
              data-testid="acp-turn-work-detail"
              className="h-[var(--leading-caption)] max-w-full truncate text-caption leading-caption text-[color:var(--color-text-tertiary)]"
            >
              {done ? null : activity.target}
            </span>
            <div className="mt-1 w-40 max-w-full">
              {/* A first map lights one node per step it reached; the agent's own plan wins when it reports one. */}
              <WorkTrail
                phase={done ? 'done' : 'running'}
                done={plan?.done ?? (activity.buildStep ? activity.buildStep - 1 : 0)}
                total={plan?.total ?? (activity.buildStep ? BUILD_STEPS : null)}
                label={t('work.progressLabel')}
              />
            </div>
            {activity.buildStep && !done ? (
              <span
                data-testid="acp-turn-work-build-step"
                data-build-step={activity.buildStep}
                className="max-w-full truncate text-label leading-label text-[color:var(--color-text-primary)]"
              >
                {t('work.buildStep.line', { step: activity.buildStep, total: BUILD_STEPS, name: t(`work.buildStep.${BUILD_STEP_NAMES[activity.buildStep - 1]}`) })}
              </span>
            ) : null}
            <span
              data-testid="acp-turn-work-count"
              className="h-[var(--leading-label)] max-w-full truncate text-label leading-label tabular-nums text-[color:var(--color-text-secondary)]"
            >
              {counts.join(' · ')}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
