import type { MouseEvent, ReactNode } from 'react';
import { ArrowUp, History, Square, SquarePen } from 'lucide-react';

import { usePressingLimit } from '@/entities/agent-usage';
import { modeCopyKey } from '@/features/acp-session';
import { badgeClass } from '@/shared/ui/badge-class';
import { cn } from '@/shared/lib/cn';
import { Chip, IconButton, Select } from '@/shared/ui';
import type { SelectGroup, SelectOption } from '@/shared/ui/fields/select';
import { CHAT_SEND_BUTTON_CLASS } from '@/shared/ui/agent-dock/chat-composer-card';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { Tooltip, TooltipProvider } from '@/shared/ui/hints/tooltip';

import { PICKER_MAX_WIDTH_CLASS, PICKER_MIN_WIDTH_CLASS } from '../chat-panel-class-names';
import type { ChatT, FooterStatus, SessionState } from '../chat-panel-props';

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
    const hint = copyKey ? t(`modeHint.${copyKey}`) : undefined;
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
      data-testid="acp-chat-choices"
      className="flex min-w-0 items-center gap-0.5"
    >
      <Select
        ariaLabel={t('mode')}
        size="sm"
        value={currentMode}
        placeholder={t('mode')}
        onChange={choose}
        options={modeOptions}
        data-testid="acp-chat-mode"
        quiet
        className={cn(PICKER_MIN_WIDTH_CLASS, PICKER_MAX_WIDTH_CLASS, 'shrink', yieldsWhileBusy)}
      />
    </div>
  );
}

/**
 * The agent's fullest account limit once it reaches the notice share, beside the agent's name;
 * it changes only when the agent reports.
 */
export function LimitNearNote({ t, runtimeId }: { t: ChatT; runtimeId: string }) {
  const limit = usePressingLimit(runtimeId);
  if (!limit) return null;
  return (
    <span
      data-testid="acp-chat-limit-near"
      data-level={limit.level}
      className={badgeClass({
        shape: 'micro',
        className: cn(
          'shrink-0 whitespace-nowrap tabular-nums',
          limit.level === 'warning'
            ? 'border border-[color:var(--color-amber-source-a25)] bg-[color:var(--color-amber-source-a08)] text-[color:var(--color-status-warning)]'
            : 'bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-secondary)]',
        ),
      })}
    >
      {t(`limitNear.${limit.window}`, { percent: limit.percent })}
    </span>
  );
}

/** As Stop goes with its turn, these move under the second press of a double click on it, which is not for them. */
const firstPress = (press: () => void) => (event: MouseEvent) => {
  if (event.detail <= 1) press();
};

interface ComposerFooterProps {
  t: ChatT;
  runtimeId: string;
  runtimeLabel: string;
  contextLabel: string | null;
  toolPicker: SelectOption[];
  toolPickerGroups: readonly SelectGroup[];
  toolIsPicker: boolean;
  toolPickerValue: string;
  onPickTool: (value: string) => void;
  choicesRow: ReactNode;
  busy: boolean;
  connecting: boolean;
  /** Null while the dock waits for another conversation, whose card says what goes on. */
  footerStatus: FooterStatus | null;
  downloading: boolean;
  displayStatus: FooterStatus;
  turnElapsedLabel: string | null;
  hasHistory: boolean;
  historyOpen: boolean;
  /** Another conversation holds the folder, so what is sent waits for it. */
  folderHeld: boolean;
  onToggleHistory: () => void;
  sessionButtonStandDown: string | undefined;
  onNewChat: () => void;
  onStop: () => void;
  onStopConnecting: () => void;
  sendDisabled: boolean;
  onSend: () => void;
}

export function ComposerFooter({
  t,
  runtimeId,
  runtimeLabel,
  contextLabel,
  toolPicker,
  toolPickerGroups,
  toolIsPicker,
  toolPickerValue,
  onPickTool,
  choicesRow,
  busy,
  connecting,
  footerStatus,
  downloading,
  displayStatus,
  turnElapsedLabel,
  hasHistory,
  historyOpen,
  folderHeld,
  onToggleHistory,
  sessionButtonStandDown,
  onNewChat,
  onStop,
  onStopConnecting,
  sendDisabled,
  onSend,
}: ComposerFooterProps) {
  return (
    <div
      data-testid="acp-chat-footer"
      className="mt-2 flex min-w-0 items-center gap-1"
    >
      <span
        data-testid="acp-chat-pickers"
        className="-m-0.5 flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden p-0.5"
      >
        {toolIsPicker ? (
          <Select
            ariaLabel={t('runtimePicker')}
            size="sm"
            value={toolPickerValue}
            placeholder={runtimeLabel}
            onChange={onPickTool}
            options={toolPicker}
            groups={toolPickerGroups}
            data-testid="acp-chat-runtime"
            quiet
            className={cn(
              PICKER_MIN_WIDTH_CLASS,
              PICKER_MAX_WIDTH_CLASS,
              TOOL_GIVES_WAY_FIRST_CLASS,
              busy ? 'hidden @min-[368px]/composer:block' : 'hidden @min-[320px]/composer:block',
            )}
          />
        ) : (
          <span
            data-testid="acp-chat-runtime-label"
            className={cn(
              'hidden min-w-0 truncate text-label leading-label text-[color:var(--color-text-tertiary)] @min-[286px]/composer:inline',
              TOOL_GIVES_WAY_FIRST_CLASS,
            )}
          >
            {toolPicker[0]?.label ?? runtimeLabel}
          </span>
        )}
        <LimitNearNote t={t} runtimeId={runtimeId} />
        {contextLabel ? (
          <span
            data-testid="acp-chat-context"
            className={badgeClass({
              shape: 'micro',
              className: 'min-w-0 shrink truncate bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-tertiary)]',
            })}
          >
            {contextLabel}
          </span>
        ) : null}
        {choicesRow}
      </span>
      <span
        data-testid="acp-chat-session-actions"
        className="flex min-w-0 items-center gap-1"
      >
        {footerStatus ? (
          <span
            data-acp-status-badge={footerStatus}
            className={cn(
              'flex min-w-0 items-center gap-1 text-label leading-label',
              busy ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-quaternary)]',
            )}
          >
            <span data-testid="acp-status-words" className="min-w-0 truncate">
              {/* Only the state is announced; the time beside it ticks every second. */}
              <span aria-live="polite">
                {t(downloading && footerStatus === 'starting' ? 'status.downloading' : `status.${footerStatus}`)}
              </span>
              {turnElapsedLabel ? <> <span data-testid="acp-turn-elapsed" className="tabular-nums">· {turnElapsedLabel}</span></> : null}
            </span>
          </span>
        ) : null}
        <TooltipProvider delayDuration={200}>
          {hasHistory ? (
            <Tooltip content={t('history')} withProvider={false} side="top">
              <IconButton
                className={sessionButtonStandDown}
                size="lg"
                label={t('history')}
                data-testid="acp-chat-history"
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
              data-testid="acp-chat-new"
              disabled={displayStatus === 'starting'}
              onClick={firstPress(onNewChat)}
            >
              <SquarePen size={ICON_SIZE.md} aria-hidden />
            </IconButton>
          </Tooltip>
        </TooltipProvider>
        <span data-testid="acp-chat-send-group" className="flex shrink-0 items-center gap-1">
        {busy ? (
          <Chip size="md" tone="secondary" data-testid="acp-chat-stop" onClick={onStop}>
            <Square size={ICON_SIZE.sm} aria-hidden />
            {t('stop')}
          </Chip>
        ) : connecting ? (
          <Chip size="md" tone="secondary" data-testid="acp-chat-stop-connecting" onClick={onStopConnecting}>
            <Square size={ICON_SIZE.sm} aria-hidden />
            {t('stop')}
          </Chip>
        ) : null}

        <Tooltip
          content={folderHeld ? t('sendWhenFree') : displayStatus === 'starting' ? t('sendWhenReady') : displayStatus === 'stopped' ? t('sendWhenStopped') : t('send')}
          side="top"
        >
          <button
            type="button"
            aria-label={t('send')}
            data-testid="acp-chat-send"
            disabled={sendDisabled}
            onClick={onSend}
            className={CHAT_SEND_BUTTON_CLASS}
          >
            <ArrowUp size={ICON_SIZE.md} aria-hidden />
          </button>
        </Tooltip>
        </span>
      </span>
    </div>
  );
}
