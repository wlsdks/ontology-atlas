import type { ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';

import { isPressableSuggestion, type ChatSuggestion } from '@/features/agent-talk';
import { cn } from '@/shared/lib/cn';
import { Chip } from '@/shared/ui';
import { ChatRequest, isShortRequest } from '@/shared/ui/agent-dock/chat-message';
import { FolderBusyState } from '@/shared/ui/agent-dock/folder-busy-state';
import { RETRY_CHIP_CLASS } from '@/shared/ui/agent-dock/retry-chip-class';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { useScreenWords, type FolderBusy } from '../../../model/folder-busy';
import { useLookAgain } from '../../../model/use-look-again';
import type { WorkUnderWay } from '../../../model/use-leave-conversation';
import { LeftCommands } from '../../LeftCommands';
import { TurnTail } from '../../transcript/TurnTail';
import { StartingSuggestionPreview, SuggestionRows } from './SuggestionRows';
import type { ChatT } from '../chat-panel-props';

/** Not sent yet, so a step quieter than what was. */
const WAITING_INK_CLASS = 'text-[color:var(--color-text-secondary)]';

interface RequestsWaitingProps {
  t: ChatT;
  openingLead: string | null;
  heldLead: string | null;
  /** None for one that is on its way. */
  onTakeBack: (() => void) | undefined;
}

/** Requests not sent yet stand where they will once sent, and the line under them says what they wait for. */
function RequestsWaiting({ t, openingLead, heldLead, waitsFor, onTakeBack }: RequestsWaitingProps & { waitsFor: 'agent' | 'folder' }) {
  if (openingLead === null && heldLead === null) return null;
  return (
    <div className="flex flex-col gap-3">
      {openingLead !== null ? <ChatRequest data-testid="talk-starting-opening" isTitle={isShortRequest(openingLead)} className={WAITING_INK_CLASS}>{openingLead}</ChatRequest> : null}
      {heldLead !== null ? <ChatRequest data-testid="talk-starting-held" isTitle={isShortRequest(heldLead)} className={WAITING_INK_CLASS}>{heldLead}</ChatRequest> : null}
      <TurnTail live={t(waitsFor === 'folder' ? 'sendWhenFree' : 'starting.step.sendWaiting')} state="waiting">
        {heldLead !== null && onTakeBack ? (
          <button
            type="button"
            data-testid="talk-starting-take-back"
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
 * and the line under it says so.
 */
export function StartingState({ t, suggestions, seatedRequestWaiting, openingLead, heldLead, onTakeBack }: {
  t: ChatT;
  suggestions: readonly ChatSuggestion[];
  seatedRequestWaiting: boolean;
  openingLead: string | null;
  heldLead: string | null;
  onTakeBack: (() => void) | undefined;
}) {
  if (openingLead !== null || heldLead !== null)
    return (
      <div data-testid="talk-starting" data-starting-stage="connect">
        <RequestsWaiting t={t} openingLead={openingLead} heldLead={heldLead} waitsFor="agent" onTakeBack={onTakeBack} />
      </div>
    );
  return (
    <div
      data-testid="talk-starting"
      data-starting-stage="connect"
      className="agent-panel-stage-swap m-auto grid w-full max-w-[22rem] justify-items-center text-center"
    >
      <div className="grid w-full justify-items-center gap-1">
        <p role="status" aria-live="polite" className="break-keep text-body-lg font-[var(--font-weight-emphasis)] leading-body-lg text-[color:var(--color-text-primary)]">
          {t('starting.title')}
        </p>
        <p className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
          {t('starting.body')}
        </p>
      </div>

      {suggestions.some(isPressableSuggestion) && !seatedRequestWaiting ? (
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
      data-testid="talk-connect-stopped"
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
        data-testid="talk-connect-again"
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
export function FolderHeldState({ busy: { work, commands, screen, agent, stop, look }, ...waiting }: RequestsWaitingProps & { busy: FolderBusy & { work: WorkUnderWay } }) {
  const onScreen = useScreenWords(screen);
  const where = agent ? { ...onScreen, known: 'agent' as const, agent } : { ...onScreen, agent: '' };
  useLookAgain(look);
  return (
    <>
      <FolderBusyState says={waiting.t(FOLDER_HELD[work], where)} onStop={stop}>
        <LeftCommands commands={commands} />
      </FolderBusyState>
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
        data-testid="talk-empty"
        data-talk-empty={seatedRequestWaiting ? 'seated' : 'open'}
        className="break-keep text-center text-body leading-prose text-[color:var(--color-text-secondary)]"
      >
        {t(seatedRequestWaiting ? 'emptySeatedHint' : 'emptyHint')}
      </p>
      {nextStep ? <div data-testid="talk-stage-next-step" className="pt-2">{nextStep}</div> : null}

      {showSteps ? (
        <SuggestionRows
          t={t}
          heading={t('suggest.heading')}
          testId="talk-suggestions"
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
