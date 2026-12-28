import type { ReactNode } from 'react';
import { History, SquarePen } from 'lucide-react';

import { modeCopyKey } from '@/features/agent-talk';
import { badgeClass } from '@/shared/ui/badge-class';
import { cn } from '@/shared/lib/cn';
import { firstPress } from '@/shared/lib/first-press';
import { IconButton, Select } from '@/shared/ui';
import type { SelectGroup, SelectOption } from '@/shared/ui/fields/select';
import { ComposerSend, ComposerStop } from '@/shared/ui/agent-dock/chat-composer';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { Tooltip, TooltipProvider } from '@/shared/ui/hints/tooltip';

import { PICKER_MAX_WIDTH_CLASS, PICKER_MIN_WIDTH_CLASS } from '../chat-panel-class-names';
import type { ChatT, FooterStatus, SessionState } from '../chat-panel-props';
import { useProgramOfPanel } from '../talk/program-context';

const MODE_PREFIX = 'mode:';

/**
 * The tool name absorbs a shortfall alone until it reaches its minimum: at this weight the mode
 * word's share rounds to nothing, and its ellipsis would appear at the first lost fraction of a pixel.
 */
const TOOL_GIVES_WAY_FIRST_CLASS = 'shrink-[9999]';

/** The adapter's own modes; whether a write needs a card is the app's setting, not a mode here. */
export function ChoicesRow({ t, choices, busy, toolIsPicker, onChooseMode }: {
  t: ChatT;
  choices: SessionState['choices'];
  busy: boolean;
  toolIsPicker: boolean;
  onChooseMode: (modeId: string) => void;
}) {
  const { name: programName } = useProgramOfPanel();
  const yieldsWhileBusy = busy
    ? toolIsPicker
      ? 'hidden @min-[464px]/composer:block'
      : 'hidden @min-[308px]/composer:block'
    : undefined;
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
      className="flex min-w-0 items-center gap-0.5"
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
        className={cn(PICKER_MIN_WIDTH_CLASS, PICKER_MAX_WIDTH_CLASS, 'shrink', yieldsWhileBusy)}
      />
    </div>
  );
}

interface ComposerFooterProps {
  /** One line in place of who answers and the chat's buttons, while there is no conversation to act on. */
  says?: string | null;
  /** Nothing has started, and who will answer can still be chosen beside that line. */
  isAtRest?: boolean;
  t: ChatT;
  runtimeLabel: string;
  contextLabel: string | null;
  toolPicker: SelectOption[];
  /** The head has the choice of who answers. */
  isPickerElsewhere?: boolean;
  toolPickerGroups: readonly SelectGroup[];
  toolIsPicker: boolean;
  toolPickerValue: string;
  onPickTool: (value: string) => void;
  onPickerOpen?: () => void;
  choicesRow: ReactNode;
  busy: boolean;
  connecting: boolean;
  /** Null while a card above says what the chat waits for: another conversation, or an agent not connected yet. */
  footerStatus: FooterStatus | null;
  displayStatus: FooterStatus;
  turnElapsedLabel: string | null;
  hasHistory: boolean;
  historyOpen: boolean;
  /** Another conversation holds the folder, so what is sent waits for it. */
  folderHeld: boolean;
  onToggleHistory: () => void;
  sessionButtonStandDown: string | undefined;
  onNewChat: () => void;
  /** The strip over the message box holds the one Stop while the hand works. */
  isStopAbove?: boolean;
  onStop: () => void;
  onStopConnecting: () => void;
  sendDisabled: boolean;
  onSend: () => void;
}

export function ComposerFooter({
  says = null,
  isAtRest = false,
  t,
  runtimeLabel,
  contextLabel,
  toolPicker,
  isPickerElsewhere = false,
  toolPickerGroups,
  toolIsPicker,
  toolPickerValue,
  onPickTool,
  onPickerOpen,
  choicesRow,
  busy,
  connecting,
  footerStatus,
  displayStatus,
  turnElapsedLabel,
  hasHistory,
  historyOpen,
  folderHeld,
  onToggleHistory,
  sessionButtonStandDown,
  onNewChat,
  isStopAbove = false,
  onStop,
  onStopConnecting,
  sendDisabled,
  onSend,
}: ComposerFooterProps) {
  const picker = (
    <Select
      ariaLabel={t('runtimePicker')}
      size="sm"
      value={toolPickerValue}
      placeholder={runtimeLabel}
      onChange={onPickTool}
      onOpen={onPickerOpen}
      options={toolPicker}
      groups={toolPickerGroups}
      data-testid="talk-runtime"
      quiet
      className={cn(
        PICKER_MIN_WIDTH_CLASS,
        PICKER_MAX_WIDTH_CLASS,
        TOOL_GIVES_WAY_FIRST_CLASS,
        busy ? 'hidden @min-[368px]/composer:block' : 'hidden @min-[320px]/composer:block',
      )}
    />
  );
  return (
    <div
      data-testid="talk-footer"
      className="mt-2 flex min-w-0 items-center gap-1"
    >
      <span
        data-testid="talk-pickers"
        className="-m-0.5 flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden p-0.5"
      >
        {isAtRest && says !== null && toolIsPicker && !isPickerElsewhere ? picker : null}
        {says !== null ? (
          <span data-testid="talk-says" aria-live="polite" className="min-w-0 truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{says}</span>
        ) : isPickerElsewhere ? null : toolIsPicker ? (
          picker
        ) : (
          <span
            data-testid="talk-runtime-label"
            className={cn(
              'hidden min-w-0 truncate text-label leading-label text-[color:var(--color-text-tertiary)] @min-[286px]/composer:inline',
              TOOL_GIVES_WAY_FIRST_CLASS,
            )}
          >
            {toolPicker[0]?.label ?? runtimeLabel}
          </span>
        )}
        {says === null && contextLabel ? (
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
              'min-w-0 items-center gap-1 text-label leading-label',
              footerStatus === 'ready' ? 'hidden @min-[286px]/composer:flex' : 'flex',
              busy ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-quaternary)]',
            )}
          >
            <span data-testid="talk-status-words" className="min-w-0 truncate">
              {/* Only the state is announced; the time beside it ticks every second. */}
              <span aria-live="polite">
                {t(`status.${footerStatus}`)}
              </span>
              {turnElapsedLabel ? <> <span data-testid="talk-turn-elapsed" className="tabular-nums">· {turnElapsedLabel}</span></> : null}
            </span>
          </span>
        ) : null}
        {says !== null ? null : <TooltipProvider delayDuration={200}>
          {hasHistory ? (
            <Tooltip content={t('history')} withProvider={false} side="top">
              <IconButton
                className={sessionButtonStandDown}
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
          <Tooltip
            content={displayStatus === 'starting' ? t('newChatWhenReady') : t('newChat')}
            withProvider={false}
            side="top"
          >
            <IconButton
              className={sessionButtonStandDown}
              size="lg"
              label={t('newChat')}
              data-testid="talk-new"
              disabled={displayStatus === 'starting'}
              onClick={firstPress(onNewChat)}
            >
              <SquarePen size={ICON_SIZE.md} aria-hidden />
            </IconButton>
          </Tooltip>
        </TooltipProvider>}
        <span data-testid="talk-send-group" className="flex shrink-0 items-center gap-1">
        {busy && isStopAbove ? null : busy ? (
          <ComposerStop label={t('stop')} testId="talk-stop" onStop={onStop} />
        ) : connecting ? (
          <ComposerStop label={t('stop')} testId="talk-stop-connecting" onStop={onStopConnecting} />
        ) : null}

        <ComposerSend
          label={t('send')}
          hint={folderHeld ? t('sendWhenFree') : displayStatus === 'starting' ? t('sendWhenReady') : displayStatus === 'stopped' ? t('sendWhenStopped') : t('send')}
          testId="talk-send"
          isDisabled={sendDisabled}
          onSend={onSend}
        />
        </span>
      </span>
    </div>
  );
}
