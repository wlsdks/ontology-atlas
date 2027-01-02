import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { newestStepOf } from '@/shared/lib/work-status/signals/running-board';
import { InlineEditable } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { asksSinceDone, type RowStanding } from '../../model/talk/row-standing';
import type { TaskChangesRead } from '../../model/work/changes-reader';
import type { LeftInRow } from '../../model/work/left-to-do';
import { canGoOn } from '../../model/work/task-terminals';
import { isAnsweredUnseen, pageAsks, runsElsewhere, StateGlyph, useAge, waitsForPerson, type WorkRow } from '@/widgets/work-monitor';
import { useAskQuestion } from '../ask/ask-words';
import type { ListRow } from '@/widgets/work-monitor';
import { useRowWords } from './came/use-came-words';
import type { RowCame } from './came/what-came';
import { LEFT_GLYPH, useLeftWords } from './left/use-left-words';
import { useUnsentNotes } from './left/use-unsent-notes';
import { WaitAge } from './head/WaitingMark';
import { Lines } from './Lines';
import { Stem, type StemPlace } from './list/Stem';
import { isUnseen as isUnseenEnd } from './list/rests/rest-of-row';
import { askedCommandOf, glyphOf, isAtRest, saysLeft } from './row-line';
import { AgentMark } from '@/shared/ui/marks/service-marks/agent-mark';
import { TaskState, type TaskSpell } from './TaskState';
import { useAgeAt, useRoundAgeAt } from './use-age-at';
import { useRename } from './use-rename';
import { FOCUS_CLASS, rowClass, rowOnGroundClass, rowPressClass } from './work-classes';

export interface WorkRowItemProps {
  row: WorkRow;
  /** Where it stands on its project's line; none in a list that has no projects. */
  stem?: StemPlace;
  name: string;
  chosen: boolean;
  /** Its request stands in it with the whole command; otherwise its second line is the question. */
  isAskedInFull: boolean;
  /** The person's hand is in the list, so the row keeps the height it has. */
  held: boolean;
  /** The project it works in, where the rows of several stand together. */
  project: string | null;
  /** Its agent's account, or what the agent is called; `null` where no agent works on it. */
  agentName: string | null;
  /** Where its mark says enough, the name is only spoken and leaves its room to the state. */
  isAgentNameSeen: boolean;
  isStopping: boolean;
  isRemoving: boolean;
  /** It was to be taken off the list, and could not be. */
  stayedListed: boolean;
  /** The last step of deleting it was refused, and its card says why. */
  isNotDeleted: boolean;
  endedAtMs: number | null;
  spell: TaskSpell;
  /** What its open conversation says, ahead of what is read elsewhere. */
  stands: RowStanding | null;
  /** What came of it when its agent last rested; `null` where something else comes first. */
  came: RowCame | null;
  /** What its worktree still holds; `null` until it is known. */
  left: LeftInRow | null;
  /** What its task changed, told once its agent has finished. */
  changes: TaskChangesRead | null;
  /** The stage beside the list offers Continue for it already. */
  continuesThere: boolean;
  nowMs: number;
  /** When Claude Code's own list was read. */
  sessionsReadAtMs: number;
  /** It stands on the other side of the middle, where two do. */
  isBeside: boolean;
  /** Where a press puts its terminal: beside the open one, or on either side of two. `isMain` is where a press on the row itself does. */
  puts: readonly { key: string; word: string; title?: string; isMain: boolean; onPut: () => void }[];
  onChoose: () => void;
  onContinue: () => void;
  /** Opens the card of its worktree beside the row; an agent started elsewhere has none. */
  onCard?: (row: HTMLElement) => void;
}

const ROW_PRESS_CLASS = cn('pointer-events-auto h-6 rounded-chip px-2 text-label leading-label opacity-0 transition focus-visible:opacity-100 group-focus-within/row:opacity-100 group-hover/row:opacity-100 hover:bg-[color:var(--color-overlay-3)]', FOCUS_CLASS);

/** What the second line gives up to the presses that come over its end. */
function roomOf(puts: number, offersGoOn: boolean): string | false {
  if (offersGoOn) return 'group-focus-within/row:pr-14 group-hover/row:pr-14';
  if (puts === 0) return false;
  return puts > 1 ? 'group-focus-within/row:pr-36 group-hover/row:pr-36' : 'group-focus-within/row:pr-22 group-hover/row:pr-22';
}

/** A task of the list, or an agent started elsewhere: its state as a shape, its name, and one line of what it does or asks. */
export function WorkRowItem({ row, stem, name, chosen, isAskedInFull, held, project, agentName, isAgentNameSeen, isStopping, isRemoving, stayedListed, isNotDeleted, endedAtMs, spell, stands: heard, came, left: leftThere, changes, continuesThere, nowMs, sessionsReadAtMs, isBeside, puts: offered, onChoose, onContinue, onCard }: WorkRowItemProps) {
  const t = useTranslations('workStatus.startWork');
  const ofAge = useTranslations('workStatus.age');
  const ageAt = useAgeAt();
  const { session } = row;
  const task = row.kind === 'task' ? row.task : null;
  const { asks } = useSyncExternalStore(pageAsks.subscribe, pageAsks.read, pageAsks.read);
  const ask = asks.find((one) => one.task === task?.id && !isAnsweredUnseen(one, session?.agent.goesOn === true, sessionsReadAtMs)) ?? null;
  const isWaitListed = waitsForPerson(session);
  const stands = asksSinceDone(heard, isWaitListed, sessionsReadAtMs, nowMs) ? null : heard;
  const waits = stands ? stands.is === 'waits' : isWaitListed || ask !== null;
  const offersGoOn = task !== null && !waits && !continuesThere && canGoOn(task) && !runsElsewhere(task, session);
  // One that stopped has nothing to look at beside another: a press goes on with it.
  const puts = offersGoOn ? [] : offered;
  // That Atlas itself cut it off says more than that no end was heard.
  const isCutOffAtWork = task?.cutOff === 'atWork' && !waits && canGoOn(task) && !runsElsewhere(task, session);
  const wordsOfEnd = useRowWords(came?.says ?? null, nowMs);
  const cameWords = isCutOffAtWork ? t('cutOff.row') : wordsOfEnd;
  const isUnread = came?.isUnread === true;
  const isCheckFailed = came?.says?.is === 'checks' && came.says.checks.stands === 'failed';
  const isUnseen = task ? isUnseenEnd({ task, session, spell, came }) : isUnread;
  const agentGlyph = came?.glyph ?? glyphOf(task, session, spell, stands);
  const restsWell = task !== null && !waits && !isStopping && saysLeft(task, { came, glyph: agentGlyph, stands, isReopened: spell.isReopened });
  const left = restsWell ? leftThere : null;
  // An agent the person stopped is the one they most likely write to.
  const saysNotes = restsWell || (task !== null && !waits && !isStopping && !isUnread && stands?.is !== 'failed' && isAtRest(session, { of: task, spell, stands }));
  const unsentNotes = useUnsentNotes(saysNotes && task ? task.id : null);
  const wordsOfLeft = useLeftWords(left);
  const leftWords = unsentNotes ?? wordsOfLeft;
  // What nobody looked at is news before what is left of it.
  const glyph = waits ? 'waits' : left && !isUnread ? LEFT_GLYPH[left.is] : agentGlyph;
  const heardAskedAt = stands?.is === 'waits' ? stands.ask?.askedAt : null;
  const askedAtMs = !waits ? null : heardAskedAt ? Date.parse(heardAskedAt) : isWaitListed ? session.agent.ask!.sinceMs : ask?.askedAt ? Date.parse(ask.askedAt) : null;
  const oldStep = oldStepOf(session, nowMs);
  const stillSinceMs = row.kind === 'session' ? stillSinceOf(row.session) : null;
  const restedAtMs = left ? (came?.ageOfMs ?? (came?.says && 'atMs' in came.says ? came.says.atMs : null) ?? (stands?.is === 'done' ? stands.atMs : null) ?? (session?.agent.line.kind === 'finished' ? session.agent.line.endedAtMs : null)) : (came?.ageOfMs ?? null);
  const age = askedAtMs !== null ? <WaitAge sinceMs={askedAtMs} nowMs={nowMs} /> : waits ? null : restedAtMs !== null ? <EndedAgo sinceMs={restedAtMs} nowMs={nowMs} isShort={project !== null} /> : stillSinceMs !== null ? <StillWords sinceMs={stillSinceMs} nowMs={nowMs} /> : oldStep ? ofAge(oldStep.isRunning ? 'for' : 'ago', { age: ageAt(oldStep.sinceMs, nowMs) }) : null;
  const [isRenaming, setIsRenaming] = useState(false);
  const rename = useRename(row.key);
  const line = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    const element = line.current;
    if (!held || !element) return;
    const { offsetHeight } = element;
    if (offsetHeight > 0) element.style.height = `${offsetHeight}px`;
    return () => void element.style.removeProperty('height');
  }, [held]);
  return (
    <li
      ref={line}
      data-testid="work-row"
      data-glide={row.key}
      data-kind={row.kind}
      data-state={session?.agent.state}
      data-waits={waits || undefined}
      data-unread={isUnread || undefined}
      data-beside={isBeside || undefined}
      onContextMenu={onCard && ((event) => { event.preventDefault(); onCard(event.currentTarget); })}
      className={cn('group/row relative overflow-hidden', stem ? cn('mx-1', stem === 'worktree' && 'pl-8.25') : rowClass(chosen))}
    >
      {stem ? <Stem place={stem} isLit={chosen} /> : null}
      <button
        type="button"
        data-row-button={row.key}
        aria-current={chosen || undefined}
        title={project ? `${name}, ${project}` : name}
        onClick={onChoose}
        onDoubleClick={task ? () => setIsRenaming(true) : undefined}
        onKeyDown={task ? (event) => {
          if (event.key === 'F2') setIsRenaming(true);
          else if (onCard && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) onCard(line.current!);
          else return;
          event.preventDefault();
        } : undefined}
        className={cn('grid min-h-13 grid-cols-[0.875rem_minmax(0,1fr)_auto] content-center items-center gap-x-2.5 gap-y-0.5 py-1.75', rowPressClass, stem && rowOnGroundClass(chosen, isBeside), stem === 'worktree' && 'pl-1.75')}
      >
        <span className="grid size-3.5">{glyph ? <StateGlyph glyph={glyph} isQuiet={restsWell ? !isUnread && left === null : came?.isUnread === false || came?.says?.is === 'checks'} /> : null}</span>
        <span className={cn('truncate text-body leading-body', isRenaming && 'invisible', (chosen || waits || isUnread) && 'font-[var(--font-weight-emphasis)]', chosen || waits || isUnseen ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{name}</span>
        <span className={cn('flex max-w-30 items-center gap-1.5 text-label leading-label tabular-nums', chosen ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]')}>
          {project ? <span className="min-w-0 truncate">{project}</span> : null}
          {age === null ? null : <span className={cn('flex-none', waits ? 'text-[color:var(--color-status-warning)]' : restedAtMs !== null && 'text-[color:var(--color-text-secondary)]')}>{age}</span>}
        </span>
        <span className={cn('col-start-2 -col-end-1 min-w-0', roomOf(puts.length, offersGoOn))}>
          {rename.refused ? <span role="alert" className="block text-label leading-label text-[color:var(--color-text-primary)]">{rename.refused}</span> : isAskedInFull && waits ? <Asked session={session!} /> : (
            <span className="flex items-center gap-1.5">
              {task?.isWithoutAgent && !runsElsewhere(task, session) ? <SquareTerminal size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" /> : <AgentMark tool={session?.agent.tool ?? 'claudeCode'} />}
              {agentName === null ? null : <span data-testid="work-row-agent" title={agentName} className={isAgentNameSeen ? 'max-w-20 flex-none truncate text-label leading-label text-[color:var(--color-text-secondary)]' : 'sr-only'}>{agentName}</span>}
              <span className="min-w-0 flex-1">{leftWords !== null && !isRemoving && !isNotDeleted && !stayedListed ? <CameState says={leftWords} isRed={false} isStrong={chosen || isUnread} isForYou={unsentNotes !== null} /> : cameWords !== null && !isRemoving && !isNotDeleted ? <CameState says={cameWords} isRed={came?.says?.is === 'failed' || came?.says?.is === 'failed-at' || isCheckFailed} isStrong={chosen || isUnread} /> : <TaskState task={task} session={session} ask={ask} chosen={chosen} isStopping={isStopping} isRemoving={isRemoving} stayedListed={stayedListed} isNotDeleted={isNotDeleted} endedAtMs={endedAtMs} spell={spell} stands={stands} nowMs={nowMs} />}</span>
              {leftWords === null && (glyph === 'done' || glyph === 'idle') && changes?.kind === 'read' && !(isUnread && cameWords !== null) ? <Lines sum={changes.total} /> : null}
            </span>
          )}
        </span>
      </button>
      {isRenaming ? (
        // Over the name, so the letters stay where they stood.
        <div className={cn('absolute right-2 top-1.25', stem === 'worktree' ? 'left-14.5' : 'left-7.5')}>
          <InlineEditable
            value={name}
            editable
            allowEmpty
            startsOpen
            ariaLabel={t('rename')}
            dataTestId="work-row-rename"
            onSave={rename.onSave}
            onClosed={() => {
              setIsRenaming(false);
              rename.onClosed();
              // A press elsewhere closed it too, and has its own focus.
              if (document.activeElement === document.body) line.current?.querySelector<HTMLElement>('[data-row-button]')?.focus({ preventScroll: true });
            }}
            className="h-6 min-h-6 px-1.5 text-body leading-body text-[color:var(--color-text-primary)]"
          />
        </div>
      ) : null}
      {offersGoOn || puts.length > 0 ? (
        <span className="pointer-events-none absolute bottom-0.75 right-1.25 flex gap-1">
          {puts.map(({ key, word, title, isMain, onPut }) => <button key={key} type="button" data-testid="work-row-put" data-side={key} title={title} onMouseDown={(event) => event.preventDefault()} onClick={onPut} className={cn(ROW_PRESS_CLASS, puts.length === 1 ? 'text-[color:var(--color-text-primary)]' : isMain ? 'bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]' : 'bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)]')}>{word}</button>)}
          {offersGoOn ? <button type="button" data-testid="work-row-continue" onClick={onContinue} className={cn(ROW_PRESS_CLASS, 'text-[color:var(--color-text-primary)]')}>{t('continue')}</button> : null}
        </span>
      ) : null}
    </li>
  );
}

/** When it ended, by the clock of the list; beside the name of its project only how long ago. */
function EndedAgo({ sinceMs, nowMs, isShort }: { sinceMs: number; nowMs: number; isShort: boolean }) {
  const ofAge = useTranslations('workStatus.age');
  const t = useTranslations('workStatus.startWork.list');
  const age = useRoundAgeAt()(sinceMs, nowMs);
  return age === null ? t('justEnded') : isShort ? ofAge('ago', { age }) : t('endedAgo', { age });
}

/** From here on a step's age says something: under it an agent is simply at work. */
const OLD_STEP_MS = 5 * 60_000;

/** Since when the newest step of an agent at work runs or is over, once that is long; `null` before. */
function oldStepOf(session: ListRow | null, nowMs: number): { sinceMs: number; isRunning: boolean } | null {
  const step = session?.agent.state === 'working' ? newestStepOf(session.agent)?.step : null;
  const sinceMs = step ? (step.endedAtMs ?? step.startedAtMs) : null;
  return sinceMs === null || nowMs - sinceMs < OLD_STEP_MS ? null : { sinceMs, isRunning: step!.endedAtMs === null };
}

const stillSinceOf = ({ agent }: ListRow): number | null => (agent.state === 'working' && agent.line.kind === 'step' ? agent.line.noCpuSinceMs : null);

/** It may be stuck: said where its step's age stands, and brighter. */
function StillWords({ sinceMs, nowMs }: { sinceMs: number; nowMs: number }) {
  const t = useTranslations('workStatus.row');
  return <span className="text-[color:var(--color-text-secondary)]">{t('noCpu', { age: useAge(sinceMs, nowMs).words })}</span>;
}

/** What came of the task, in the place and height of what its agent does. */
function CameState({ says, isRed, isStrong, isForYou = false }: { says: string; isRed: boolean; isStrong: boolean; /** It waits for a press of the person. */ isForYou?: boolean }) {
  return <span data-testid="work-task-state" title={says} className={cn('block h-4 truncate text-label leading-label tabular-nums', isRed ? 'text-[color:var(--workshop-act-text)]' : isForYou ? 'text-[color:var(--color-text-primary)]' : isStrong ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]')}>{says}</span>;
}

/** What a waiting agent asks: its whole command, the agent's own note of one that would not fit, or its question where no command is known. */
function Asked({ session }: { session: ListRow }) {
  const t = useTranslations('workStatus.startWork');
  const question = useAskQuestion(t('answerThere'));
  const ask = session.agent.ask!;
  const command = askedCommandOf(session);
  if (command.is === 'whole') {
    return (
      <code data-testid="work-asked-command" className="block pb-0.75 font-terminal text-code leading-code text-[color:var(--color-text-primary)] [font-variant-ligatures:none]">
        {command.words.map((word, index) => <span key={index}>{index > 0 ? ' ' : null}<span className="inline-block max-w-full align-top wrap-anywhere">{word}</span></span>)}
      </code>
    );
  }
  const count = command.is === 'long' ? command.letters : 0;
  const long = command.is === 'unknown' ? null : command.note ? { says: command.note, under: t('noteOf', { count }) } : { says: t('wantsCommand'), under: t(ask.kind === 'atlas' ? 'readInChat' : 'readThere', { count }) };
  return (
    <span data-testid="work-asked" className="block pb-0.75">
      <span className="line-clamp-2 wrap-anywhere text-body leading-body text-[color:var(--color-text-primary)]">{long ? long.says : question(ask)}</span>
      {long ? <span data-testid="work-asked-length" className="block text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{long.under}</span> : null}
    </span>
  );
}
