import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { RotateCcw, Square, Undo2 } from 'lucide-react';

import { isPressableSuggestion, type ChatSuggestion } from '@/features/acp-session';
import { cn } from '@/shared/lib/cn';
import { WorkProgress } from '@/shared/motion/status-glyphs/WorkProgress';
import { Chip } from '@/shared/ui';
import { ChatUserBubble } from '@/shared/ui/agent-dock/chat-message';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { useScreenWords, type FolderBusy } from '../../../model/folder-busy';
import { useLookAgain } from '../../../model/use-look-again';
import type { WorkUnderWay } from '../../../model/use-leave-conversation';
import { LeftCommands } from '../../LeftCommands';
import { TurnTail } from '../../transcript/TurnTail';
import { RETRY_CHIP_CLASS } from '../chat-panel-class-names';
import { StartingSuggestionPreview, SuggestionRows } from './SuggestionRows';
import type { ChatT, SessionState } from '../chat-panel-props';

/** Not sent yet, so a step quieter than what was. */
const WAITING_INK_CLASS = 'text-[color:var(--color-text-secondary)]';

type StartStepState = 'current' | 'ahead';

const STEP_DOT_CLASS: Record<StartStepState, string> = {
  current: 'border-[color:var(--color-indigo-accent)]',
  ahead: 'border-[color:var(--color-border-strong)]',
};

const STEP_INK_CLASS: Record<StartStepState, string> = {
  current: 'text-[color:var(--color-text-primary)]',
  ahead: 'text-[color:var(--color-text-tertiary)]',
};

/**
 * One step of the start. Every step but the last draws the line down to the next dot, so the steps
 * read as one sequence; the line spans the list's row gap (`gap-3` on the list).
 */
function StartStep({ state, label, testId, last = false, children }: {
  state: StartStepState;
  label: string;
  testId: string;
  last?: boolean;
  children?: ReactNode;
}) {
  return (
    <li data-testid={testId} data-step-state={state} aria-current={state === 'current' ? 'step' : undefined} className="relative grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3">
      <span aria-hidden className={cn('size-2.5 rounded-full border', STEP_DOT_CLASS[state])} />
      {last ? null : <span aria-hidden className="absolute bottom-[-0.8125rem] left-[0.3125rem] top-[0.9375rem] w-px -translate-x-1/2 bg-[color:var(--color-border-strong)]" />}
      <span className={cn('min-w-0 truncate text-label leading-label', STEP_INK_CLASS[state])}>{label}</span>
      {children ? <div className="col-start-2 mt-2.5 grid min-w-0 gap-2">{children}</div> : null}
    </li>
  );
}

/** A request that waits for the session: named as such, so it never reads as a stray field. */
function WaitingRequest({ t, lead, testId, onTakeBack }: {
  t: ChatT;
  lead: string;
  testId: string;
  onTakeBack?: () => void;
}) {
  return (
    <div data-testid={testId} className="flex min-w-0 items-center gap-3 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-2)] py-2.5 pl-3.5 pr-2.5">
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('starting.requestCaption')}</span>
        <span className="min-w-0 truncate text-body leading-body text-[color:var(--color-text-primary)]">{lead}</span>
      </span>
      {onTakeBack ? (
        <Chip size="sm" tone="secondary" data-testid="acp-starting-take-back" aria-label={t('starting.takeBackLabel')} onClick={onTakeBack} className="shrink-0">
          <Undo2 size={ICON_SIZE.sm} aria-hidden />
          {t('starting.takeBack')}
        </Chip>
      ) : null}
    </div>
  );
}

interface RequestsWaitingProps {
  t: ChatT;
  openingLead: string | null;
  heldLead: string | null;
  onTakeBack: () => void;
}

/** Requests not sent yet stand where they will once sent, and the line under them says what they wait for. */
function RequestsWaiting({ t, openingLead, heldLead, waitsFor, onTakeBack }: RequestsWaitingProps & { waitsFor: 'agent' | 'folder' }) {
  if (openingLead === null && heldLead === null) return null;
  return (
    <div className="flex flex-col gap-3">
      {openingLead !== null ? <ChatUserBubble data-testid="acp-starting-opening" className={WAITING_INK_CLASS}>{openingLead}</ChatUserBubble> : null}
      {heldLead !== null ? <ChatUserBubble data-testid="acp-starting-held" className={WAITING_INK_CLASS}>{heldLead}</ChatUserBubble> : null}
      <TurnTail live={t(waitsFor === 'folder' ? 'sendWhenFree' : 'starting.step.sendWaiting')} state="waiting">
        {heldLead !== null ? (
          <button
            type="button"
            data-testid="acp-starting-take-back"
            aria-label={t('starting.takeBackLabel')}
            onClick={onTakeBack}
            className={controlClass({ shape: 'link', size: 'md', tone: 'muted', hoverInk: 'secondary', className: 'ml-auto shrink-0' })}
          >
            {t('starting.takeBack')}
          </button>
        ) : null}
      </TurnTail>
    </div>
  );
}

/**
 * The agent on its way. A request that waits for the session stands where it will stand once sent,
 * and the line under it says so. A first-run download is its own stage with a bar and the megabytes
 * on disk, never a percentage, since the total is unknown, then what happens after it.
 */
export function StartingState({ t, download, suggestions, seatedRequestWaiting, openingLead, heldLead, onTakeBack }: {
  t: ChatT;
  download: SessionState['download'];
  suggestions: readonly ChatSuggestion[];
  seatedRequestWaiting: boolean;
  openingLead: string | null;
  heldLead: string | null;
  onTakeBack: () => void;
}) {
  const downloading = download !== null;
  const requestWaiting = openingLead !== null || heldLead !== null;
  if (requestWaiting && !downloading)
    return (
      <div data-testid="acp-starting" data-starting-stage="connect">
        <RequestsWaiting t={t} openingLead={openingLead} heldLead={heldLead} waitsFor="agent" onTakeBack={onTakeBack} />
      </div>
    );
  return (
    <div
      data-testid="acp-starting"
      data-starting-stage={downloading ? 'download' : 'connect'}
      className="agent-panel-stage-swap m-auto grid w-full max-w-[22rem] justify-items-center text-center"
    >
      <div className="grid w-full justify-items-center gap-1">
        <p role="status" aria-live="polite" className="break-keep text-body-lg font-[var(--font-weight-emphasis)] leading-body-lg text-[color:var(--color-text-primary)]">
          {t(downloading ? 'firstRun.title' : 'starting.title')}
        </p>
        {downloading ? (
          <div className="mt-2 grid w-full gap-1.5">
            <WorkProgress phase="running" done={0} total={null} label={t('firstRun.barLabel')} />
            {download.mb != null ? (
              <p data-testid="acp-first-run-progress" className="text-label leading-label tabular-nums text-[color:var(--color-text-secondary)]">
                {t('firstRun.progress', { mb: download.mb })}
              </p>
            ) : (
              <p className="text-label leading-label text-[color:var(--color-text-secondary)]">{t('firstRun.waiting')}</p>
            )}
          </div>
        ) : null}
        <p className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
          {t(downloading ? 'firstRun.body' : 'starting.body')}
        </p>
      </div>

      {downloading ? <ol aria-label={t('starting.stepsLabel')} className="mt-6 grid w-full gap-3 text-left">
        <StartStep testId="acp-starting-step-download" state="current" label={t('starting.step.download')} />
        <StartStep testId="acp-starting-step-connect" state="ahead" label={t('starting.step.connect')} />
        <StartStep testId="acp-starting-step-send" state="ahead" last label={t(requestWaiting ? 'starting.step.sendWaiting' : 'starting.step.send')}>
          {openingLead !== null ? <WaitingRequest t={t} lead={openingLead} testId="acp-starting-opening" /> : null}
          {heldLead !== null ? <WaitingRequest t={t} lead={heldLead} testId="acp-starting-held" onTakeBack={onTakeBack} /> : null}
        </StartStep>
      </ol> : null}

      {suggestions.some(isPressableSuggestion) && !downloading && !seatedRequestWaiting ? (
        <div className="agent-panel-stage-swap mt-5 w-full justify-self-stretch">
          <StartingSuggestionPreview
            heading={t('startingSuggestions')}
            items={suggestions}
            labelFor={(suggestion) =>
              t(`suggest.${suggestion.kind}.label`, suggestion.params)
            }
          />
        </div>
      ) : null}
    </div>
  );
}

export function ConnectStoppedState({ t, onConnectAgain }: { t: ChatT; onConnectAgain: () => void }) {
  return (
    <div
      data-testid="acp-connect-stopped"
      role="status"
      aria-live="polite"
      className="agent-panel-stage-swap m-auto grid w-full max-w-[40ch] justify-items-center gap-2 text-center"
    >
      <p className="text-body leading-prose text-[color:var(--color-text-secondary)]">
        {t('connectStopped.title')}
      </p>
      <p className="text-label leading-prose text-[color:var(--color-text-quaternary)]">
        {t('connectStopped.body')}
      </p>
      <Chip
        size="lg"
        tone="accent"
        data-testid="acp-connect-again"
        onClick={onConnectAgain}
        className={cn(RETRY_CHIP_CLASS, 'mt-3')}
      >
        <RotateCcw size={ICON_SIZE.md} aria-hidden />
        {t('connectStopped.again')}
      </Chip>
    </div>
  );
}

const FOLDER_HELD = { working: 'folderBusy', waiting: 'folderWaiting', running: 'folderRunning', perhaps: 'folderPerhaps' } as const satisfies Record<WorkUnderWay, string>;

/** Another conversation holds the folder: what goes on there and on which screen, its Stop, and what waits here for its end. */
export function FolderBusyState({ busy: { work, commands, screen, stop, look }, ...waiting }: RequestsWaitingProps & { busy: FolderBusy & { work: WorkUnderWay } }) {
  const { t } = waiting;
  const tCard = useTranslations('workCard');
  const where = useScreenWords(screen);
  useLookAgain(look);
  return (
    <>
      <div
        data-testid="acp-folder-busy"
        role="status"
        aria-live="polite"
        className="agent-panel-stage-swap m-auto grid w-full max-w-[40ch] justify-items-center gap-2 text-center"
      >
        <p className="break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">{t(FOLDER_HELD[work], where)}</p>
        <LeftCommands commands={commands} />
        <Chip size="lg" tone="secondary" data-testid="acp-folder-busy-stop" onClick={stop} className={cn(RETRY_CHIP_CLASS, 'mt-3')}>
          <Square size={ICON_SIZE.md} aria-hidden />
          {tCard('stop')}
        </Chip>
      </div>
      <RequestsWaiting {...waiting} waitsFor="folder" />
    </>
  );
}

export function EmptyState({ t, seatedRequestWaiting, suggestions, canSend, nextStep, onChoose, onDone, onEscape }: {
  t: ChatT;
  /** The one thing to do next in this folder, set on the stage instead of above the composer. */
  nextStep?: ReactNode;
  seatedRequestWaiting: boolean;
  suggestions: readonly ChatSuggestion[];
  canSend: boolean;
  onChoose: (suggestion: ChatSuggestion) => void;
  onDone: () => void;
  onEscape: () => void;
}) {
  const showSteps = suggestions.length > 0 && !seatedRequestWaiting;
  return (
    <div className={cn('agent-panel-stage-swap m-auto grid gap-3', nextStep ? 'w-full max-w-[52ch]' : showSteps ? 'w-full max-w-[44ch]' : 'max-w-[34ch]')}>
      <p
        data-testid="acp-chat-empty"
        data-acp-empty={seatedRequestWaiting ? 'seated' : 'open'}
        className="break-keep text-center text-body leading-prose text-[color:var(--color-text-secondary)]"
      >
        {t(seatedRequestWaiting ? 'emptySeatedHint' : 'emptyHint')}
      </p>
      {nextStep ? <div data-testid="acp-chat-stage-next-step" className="pt-2">{nextStep}</div> : null}

      {showSteps ? (
        <SuggestionRows
          t={t}
          heading={t('suggest.heading')}
          testId="acp-chat-suggestions"
          centered
          items={suggestions}
          canSend={canSend}
          onSelect={onChoose}
          onDone={onDone}
          onEscape={onEscape}
        />
      ) : null}
    </div>
  );
}
