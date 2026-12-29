import type { ReactNode } from 'react';
import { History, LoaderCircle, SquarePen, SquareTerminal } from 'lucide-react';

import { modeCopyKey } from '@/features/agent-talk';
import { badgeClass } from '@/shared/ui/badge-class';
import { cn } from '@/shared/lib/cn';
import { firstPress } from '@/shared/lib/first-press';
import { IconButton, Select } from '@/shared/ui';
import { ComposerSend, ComposerStop } from '@/shared/ui/agent-dock/chat-composer';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { Tooltip, TooltipProvider } from '@/shared/ui/hints/tooltip';

import { PICKER_MAX_WIDTH_CLASS, PICKER_MIN_WIDTH_CLASS } from '../chat-panel-class-names';
import type { ChatT, FooterStatus, SessionState } from '../chat-panel-props';
import { useProgramOfPanel } from '../talk/program-context';

const MODE_PREFIX = 'mode:';

/** The adapter's own modes; whether a write needs a card is the app's setting, not a mode here. */
export function ChoicesRow({ t, choices, busy, onChooseMode }: {
  t: ChatT;
  choices: SessionState['choices'];
  busy: boolean;
  onChooseMode: (modeId: string) => void;
}) {
  const { name: programName } = useProgramOfPanel();
  const yieldsWhileBusy = busy ? 'hidden @min-[464px]/composer:block' : undefined;
  if (choices.modes.length === 0) return null;
  const modeOptions = choices.modes.map((mode) => {
    const unverified = choices.unverifiedModeIds.includes(mode.id);

    const copyKey = modeCopyKey(mode.id);
    const name = copyKey ? t(`modeName.${copyKey}`) : mode.name;
    const hint = copyKey ? t(`modeHint.${copyKey}`, { program: programName }) : undefined;
    return {
      value: `${MODE_PREFIX}${mode.id}`,
      label: unverified ? t('modeUnverified', { name }) : name,
      description: unverified
        ? [hint, t('modeUnverifiedHint')].filter(Boolean).join(' ')
        : hint,
    };
  });
  const currentMode = choices.currentModeId ? `${MODE_PREFIX}${choices.currentModeId}` : '';
  const choose = (value: string) => {
    if (!value.startsWith(MODE_PREFIX)) return;
    const modeId = value.slice(MODE_PREFIX.length);
    if (modeId !== choices.currentModeId) onChooseMode(modeId);
  };
  return (
    <div
      data-testid="talk-choices"
      // Its words stand on the edge of the text above, over the padding and border of its own.
      className="flex min-w-0 items-center gap-0.5 first:-ml-[7px]"
    >
      <Select
        ariaLabel={t('mode')}
        size="sm"
        value={currentMode}
        placeholder={t('mode')}
        onChange={choose}
        options={modeOptions}
        data-testid="talk-mode"
        quiet
        className={cn(PICKER_MIN_WIDTH_CLASS, PICKER_MAX_WIDTH_CLASS, 'shrink [&>button>span]:text-[color:var(--color-text-tertiary)]', yieldsWhileBusy)}
      />
    </div>
  );
}

interface ChatActionsProps {
  t: ChatT;
  /** Whether the program's own terminal stands over the conversation or is on its way, and what turns it; no `onTurn` while none may start. */
  terminal: { isShown: boolean; isComing: boolean; onTurn: (() => void) | null };
  hasHistory: boolean;
  historyOpen: boolean;
  onToggleHistory: () => void;
  /** An agent is on its way, and a new conversation waits for it. */
  isStarting: boolean;
  onNewChat: () => void;
  className?: string;
}

/** What acts on the whole conversation: in the head over it, or beside Send where it has none. */
export function ChatActions({ t, terminal, hasHistory, historyOpen, onToggleHistory, isStarting, onNewChat, className }: ChatActionsProps) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip content={t(terminal.isComing ? 'talk.terminal.coming' : terminal.isShown ? 'talk.terminal.back' : 'talk.terminal.open')} withProvider={false} side="top">
        <IconButton
          className={className}
          size="lg"
          label={t('talk.terminal.open')}
          data-testid="talk-terminal-turn"
          active={terminal.isShown}
          aria-pressed={terminal.isShown}
          aria-busy={terminal.isComing}
          disabled={terminal.onTurn === null}
          onClick={terminal.onTurn === null || terminal.isComing ? undefined : firstPress(terminal.onTurn)}
        >
          {terminal.isComing ? <LoaderCircle size={ICON_SIZE.md} aria-hidden className="motion-safe:animate-spin" /> : <SquareTerminal size={ICON_SIZE.md} aria-hidden />}
        </IconButton>
      </Tooltip>
      {hasHistory ? (
        <Tooltip content={t('history')} withProvider={false} side="top">
          <IconButton
            className={className}
            size="lg"
            label={t('history')}
            data-testid="talk-history"
            aria-expanded={historyOpen}
            onClick={firstPress(onToggleHistory)}
          >
            <History size={ICON_SIZE.md} aria-hidden />
          </IconButton>
        </Tooltip>
      ) : null}
      <Tooltip content={isStarting ? t('newChatWhenReady') : t('newChat')} withProvider={false} side="top">
        <IconButton
          className={className}
          size="lg"
          label={t('newChat')}
          data-testid="talk-new"
          disabled={isStarting}
          onClick={firstPress(onNewChat)}
        >
          <SquarePen size={ICON_SIZE.md} aria-hidden />
        </IconButton>
      </Tooltip>
    </TooltipProvider>
  );
}

interface ComposerFooterProps {
  /** One line in place of the chat's choices, while there is no conversation to act on. */
  says?: string | null;
  t: ChatT;
  contextLabel: string | null;
  /** Who answers, chosen beside Send, or its name where there is no choice. */
  answerer: ReactNode;
  choicesRow: ReactNode;
  /** `ChatActions`, where no head has them. */
  actions: ReactNode;
  busy: boolean;
  connecting: boolean;
  /** Null while a card above says what the chat waits for: another conversation, or an agent not connected yet. */
  footerStatus: FooterStatus | null;
  displayStatus: FooterStatus;
  turnElapsedLabel: string | null;
  /** Another conversation holds the folder, so what is sent waits for it. */
  folderHeld: boolean;
  /** The strip over the message box holds the one Stop while the hand works. */
  isStopAbove?: boolean;
  onStop: () => void;
  onStopConnecting: () => void;
  sendDisabled: boolean;
  onSend: () => void;
  /** What the keys do, which Send tells whoever points at it. */
  sendKeys: string;
}

export function ComposerFooter({
  says = null,
  t,
  contextLabel,
  answerer,
  choicesRow,
  actions,
  busy,
  connecting,
  footerStatus,
  displayStatus,
  turnElapsedLabel,
  folderHeld,
  isStopAbove = false,
  onStop,
  onStopConnecting,
  sendDisabled,
  onSend,
  sendKeys,
}: ComposerFooterProps) {
  return (
    <div
      data-testid="talk-footer"
      className="mt-2 flex min-w-0 items-center gap-1"
    >
      <span
        data-testid="talk-pickers"
        className="-my-0.5 -mr-0.5 -ml-2.5 flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden py-0.5 pr-0.5 pl-2.5"
      >
        {says !== null ? (
          <span data-testid="talk-says" aria-live="polite" className="min-w-0 truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{says}</span>
        ) : contextLabel ? (
          <span
            data-testid="talk-context"
            className={badgeClass({
              shape: 'micro',
              className: 'min-w-0 shrink truncate bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-tertiary)]',
            })}
          >
            {contextLabel}
          </span>
        ) : null}
        {says === null ? choicesRow : null}
      </span>
      <span
        data-testid="talk-session-actions"
        className="flex min-w-0 items-center gap-1"
      >
        {says === null && footerStatus ? (
          <span
            data-talk-status-badge={footerStatus}
            className={cn(
              // At rest nothing needs saying to somebody who sees the box, and a trouble has its card; both are announced.
              footerStatus === 'ready' || footerStatus === 'error' ? 'sr-only' : 'flex min-w-0 items-center gap-1 text-label leading-label',
              busy ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-quaternary)]',
            )}
          >
            <span data-testid="talk-status-words" className="min-w-0 truncate">
              {/* Only the state is announced; the time beside it ticks every second. */}
              <span aria-live="polite" className={turnElapsedLabel ? 'sr-only @min-[400px]/composer:not-sr-only' : undefined}>
                {t(`status.${footerStatus}`)}
              </span>
              {turnElapsedLabel ? <> <span data-testid="talk-turn-elapsed" className="tabular-nums"><span aria-hidden className="hidden @min-[400px]/composer:inline">· </span>{turnElapsedLabel}</span></> : null}
            </span>
          </span>
        ) : null}
        {says === null ? actions : null}
        {/* It goes by itself once connected, so it stands where its going moves nothing a person may be pressing. */}
        {connecting && !busy ? <ComposerStop label={t('stop')} testId="talk-stop-connecting" onStop={onStopConnecting} /> : null}
        {answerer}
        <span data-testid="talk-send-group" className="flex shrink-0 items-center gap-1">
        {busy && isStopAbove ? null : busy ? (
          <ComposerStop label={t('stop')} hint={t('stopKey')} testId="talk-stop" onStop={onStop} />
        ) : null}

        <ComposerSend
          label={t('send')}
          hint={folderHeld ? t('sendWhenFree') : displayStatus === 'starting' ? t('sendWhenReady') : displayStatus === 'stopped' ? t('sendWhenStopped') : sendKeys}
          testId="talk-send"
          isDisabled={sendDisabled}
          onSend={onSend}
        />
        </span>
      </span>
    </div>
  );
}
