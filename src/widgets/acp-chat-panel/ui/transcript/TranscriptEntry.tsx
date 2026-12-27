import { memo } from 'react';
import type { Components } from 'react-markdown';
import { useTranslations } from 'use-intl';

import { UndoUnavailableNotice } from '@/features/agent-undo';

import {
  modeCopyKey,
  readToolCommandArgument,
  readToolFallbackTarget,
  readToolOutcome,
  readToolPathArgument,
  readToolTargets,
  VAULT_MCP_SERVER_NAME,
  type AcpEvent,
} from '@/features/acp-session';
import { useTypewriterReveal } from '@/shared/lib/agent-chat/use-typewriter-reveal';
import { Chip, Disclosure } from '@/shared/ui';

import { CitedChatMarkdown } from '../chat-markdown/CitedChatMarkdown';
import { splitAppRequest } from '../request-parts';
import type { FileStep } from '../file-step';
import type { AnswerFold, NoticeActions } from '../chat-panel/chat-panel-props';
import { AnswerInReader } from './AnswerInReader';
import { PageLink } from './PageLink';
import { FailureNotice, GuardNotice, RefusedNotice } from './RefusedNotice';
import { SentRequest } from './SentRequest';
import { canonicalToolTitle, commandRowWords, isToolLookup, isVaultTool, labelWithoutRepeatedPath, toolLabel, withActInWords, withKindFallback } from '@/features/acp-session';
import { toolRowPhase } from '@/shared/lib/agent-chat/working-ink';
import { withRequestLine } from '@/shared/lib/agent-request/request-line';
import { ChatUserBubble } from '@/shared/ui/agent-dock/chat-message';
import { CHAT_TOOL_TARGET_CLASS, ChatToolRow } from '@/shared/ui/agent-dock/chat-tool-row';
import { CHAT_MARKDOWN, WORK_MARKDOWN } from '@/shared/ui/chat-markdown/chat-markdown-classes';
import { TRANSCRIPT_NOTICE_CLASS } from './notice-class';
import { useProgramOfPanel } from '../chat-panel/talk/program-context';

const MODE_NOTICE_KEY: Readonly<Record<string, string>> = {
  'mode-moved-asking': 'notice.modeMovedAsking',
  'mode-moved-unchecked': 'notice.modeMovedUnchecked',
  'allow-taken-back': 'notice.allowTakenBack',
  'mode-setting-back': 'notice.modeSettingBack',
  'mode-set-back': 'notice.modeSetBack',
  'mode-not-set-back': 'notice.modeNotSetBack',
  'mode-stopped': 'notice.modeStopped',
};

/** The words of a step on a file: a wiki page and an original have their own, any other file the kind's. */
function stepWords({ act, object }: FileStep) {
  if (object === 'page') return act === 'read' ? 'step.readPage' : act === 'write' ? 'step.writePage' : 'step.changePage';
  if (act === 'read') return object === 'source' ? 'tool.readSource' : 'toolKind.read';
  return 'toolKind.edit';
}

export const TranscriptEntry = memo(function TranscriptEntry({
  event,
  knownSlugs,
  onHoverSlug,
  markdownComponents,
  noticeActions = null,
  streaming = false,
  seen = true,
  repeat = 1,
  fold = null,
  live,
  still = false,
  awaiting,
  declined,
  stopped = false,
  step = null,
}: {
  event: AcpEvent;
  knownSlugs?: ReadonlySet<string>;
  onHoverSlug?: (slug: string | null) => void;
  markdownComponents: Components;

  live: boolean;

  /** An open call whose turn has gone silent: it keeps its ring and words, and does not move. */
  still?: boolean;

  awaiting: boolean;

  declined: boolean;

  /** An open call the person's Stop ended. */
  stopped?: boolean;

  /** The call as a step on one file; its words and its path stand in for the tool's own. */
  step?: FileStep | null;

  noticeActions?: NoticeActions | null;

  streaming?: boolean;

  /** False in a panel put away, where nothing is typed out. */
  seen?: boolean;

  repeat?: number;

  fold?: AnswerFold | null;
}) {
  const t = useTranslations('acpChat');
  const { name: programName } = useProgramOfPanel();
  // A fix's refused shell command says what the lens says of that fix, in the same words.
  const tWorkarounds = useTranslations('topology.workarounds');

  const revealedText = useTypewriterReveal(
    event.kind === 'agent' ? event.text : '',
    streaming,
    seen,
  );

  if (event.kind === 'user') {
    const parts = splitAppRequest(event.text);
    const { shown } = event;
    // A request the app wrote for a run shows its one line; what it sent opens in a dialog.
    if (shown) {
      return (
        <>
          <p
            data-acp-entry="user"
            data-user-request="app-written"
            className="mt-1 max-w-[85%] self-end break-keep rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-3 py-1.5 text-body leading-body text-[color:var(--color-text-secondary)]"
          >
            {shown}
          </p>
          <SentRequest text={withRequestLine(event.text, shown)} />
        </>
      );
    }
    return (
      <>
        <ChatUserBubble data-acp-entry="user" data-user-request={parts.detail ? 'app-composed' : 'typed'}>
          {parts.lead}
        </ChatUserBubble>

        {parts.detail ? <SentRequest text={event.text} /> : null}
      </>
    );
  }
  if (event.kind === 'agent') {

    if (fold && 'inReader' in fold) {
      return <AnswerInReader text={event.text} fold={fold} streaming={streaming} components={markdownComponents} />;
    }
    if (fold) {
      return (
        <div data-acp-entry="agent" data-acp-folded="answer" className="flex flex-col items-start gap-1.5">
          <p className="break-keep text-body leading-body text-[color:var(--color-text-secondary)]">
            {fold.line}
          </p>
          <Chip data-testid="acp-chat-answer-door" onClick={fold.onOpen} tone="secondary" hoverInk="strong">
            {fold.doorLabel}
          </Chip>
          <Disclosure
            className="mt-0.5 self-stretch"
            summaryTestId="acp-chat-answer-full"
            summary={t('checkAnswerFull')}
          >
            <div className={CHAT_MARKDOWN}>
              <CitedChatMarkdown text={event.text} components={markdownComponents} />
            </div>
          </Disclosure>
        </div>
      );
    }
    return (
      <div data-acp-entry="agent" data-acp-streaming={streaming ? 'true' : undefined} className={CHAT_MARKDOWN}>
        <CitedChatMarkdown text={revealedText} isStreaming={streaming} components={markdownComponents} />
      </div>
    );
  }
  if (event.kind === 'thought') {
    return (
      <div data-acp-entry="thought" className={WORK_MARKDOWN}>
        <CitedChatMarkdown text={event.text} components={markdownComponents} />
      </div>
    );
  }
  if (event.kind === 'tool') {

    const title = canonicalToolTitle(event.title, event.rawInput);
    const rawLabel = withKindFallback(
      toolLabel(title, VAULT_MCP_SERVER_NAME, event.rawInput),
      title,
      VAULT_MCP_SERVER_NAME,
      event.toolKind,
    );
    const read = readToolOutcome(
      event.rawOutput,
      event.status,
      isVaultTool(title, VAULT_MCP_SERVER_NAME),
      live,
    );

    const outcome = declined && read.kind === 'status' && read.status !== 'done'
      ? ({ kind: 'status', status: 'declined' } as const)
      : stopped && read.kind === 'status' && read.status === 'unfinished'
        ? ({ kind: 'status', status: 'cancelled' } as const)
        : read;
    const running = outcome.kind === 'status' && outcome.status === 'running';
    const phase = toolRowPhase(running, awaiting);
    const broke = outcome.kind === 'status' && outcome.status === 'failed';
    const wasStopped = outcome.kind === 'status' && outcome.status === 'cancelled';
    const done = outcome.kind === 'count' || outcome.status === 'done';
    const toolTargets = knownSlugs ? readToolTargets(event.rawInput, knownSlugs) : [];

    const fallbackTarget = toolTargets.length === 0 && !isToolLookup(rawLabel) ? readToolFallbackTarget(event.rawInput) : null;

    const command = fallbackTarget?.kind === 'query'
      ? commandRowWords(rawLabel, readToolCommandArgument(event.rawInput))
      : null;
    const label = command
      ? command.label
      : withActInWords(
          fallbackTarget?.kind === 'path' ? labelWithoutRepeatedPath(rawLabel, readToolPathArgument(event.rawInput)) : rawLabel,
          event.toolKind,
        );
    const path = step?.path ?? null;
    return (
      <ChatToolRow
        data-acp-entry="tool"
        data-tool-kind={event.toolKind}
        data-tool-status={event.status}
        data-tool-label={label.kind}
        data-tool-outcome={outcome.kind === 'count' ? String(outcome.count) : outcome.status}
        data-tool-repeat={repeat > 1 ? repeat : undefined}
        data-tool-phase={phase}
        running={running}
        working={phase === 'running' && !still}
        broke={broke}
        stopped={wasStopped}
        data-file-step={step ? `${step.act}-${step.object}` : undefined}
        outcomeTestId="acp-chat-tool-outcome"
        label={
          step
            ? t(stepWords(step))
            : label.kind === 'known'
              ? t(`tool.${label.text}`)
              : label.kind === 'kind'
                ? t(`toolKind.${label.text}`)
                : label.text
        }
        repeat={
          repeat > 1 ? (
            <span
              data-testid="acp-chat-tool-repeat"
              aria-label={t('toolRepeat', { count: repeat })}
              className="shrink-0 tabular-nums text-[color:var(--color-text-quaternary)]"
            >
              {`×${repeat}`}
            </span>
          ) : null
        }
        target={
          path && step?.object !== 'file' ? (
            <span data-testid="acp-chat-tool-target" data-tool-target="path" className="flex min-w-0 flex-1">
              <span aria-hidden className="shrink-0 whitespace-pre">{' · '}</span>
              {step?.object === 'page' && step.act !== 'read' && done
                ? <PageLink path={path} onOpen={noticeActions?.openPage} />
                : <span className="min-w-0 truncate" title={path}>{path}</span>}
            </span>
          ) : toolTargets.length > 0 ? (
            <span className={CHAT_TOOL_TARGET_CLASS}>
              {toolTargets.map((slug, i) => (
                <span key={slug}>
                  {i === 0 ? ' · ' : ', '}
                  <span
                    data-testid="acp-chat-slug"
                    data-slug={slug}
                    className="cursor-default underline decoration-dotted decoration-[color:var(--color-border-strong)] underline-offset-2 hover:decoration-[color:var(--color-indigo-a46)]"
                    onPointerEnter={() => onHoverSlug?.(slug)}
                    onPointerLeave={() => onHoverSlug?.(null)}
                  >
                    {slug}
                  </span>
                </span>
              ))}
            </span>
          ) : fallbackTarget ? (
            <span
              data-testid="acp-chat-tool-target"
              data-tool-target={fallbackTarget.kind}
              className={CHAT_TOOL_TARGET_CLASS}
            >
              {command
                ? ` · ${command.target}`
                : ` · ${fallbackTarget.frame ? `${fallbackTarget.frame}: ` : ''}${fallbackTarget.value}`}
            </span>
          ) : path ? (
            <span data-testid="acp-chat-tool-target" data-tool-target="path" className={CHAT_TOOL_TARGET_CLASS}>{` · ${path}`}</span>
          ) : null
        }
        outcome={
          outcome.kind === 'count' ? (
            outcome.count === 0 ? (
              t('toolOutcome.foundNone')
            ) : (
              <>
                <span className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">
                  {outcome.count}
                </span>
                {t('toolOutcome.foundUnit')}
              </>
            )
          ) : phase === 'awaiting' ? (
            t('status.awaiting')
          ) : (
            t(`toolOutcome.${outcome.status}`)
          )
        }
      />
    );
  }

  const modeName = (modeId = '') => {
    const copyKey = modeCopyKey(modeId);
    return copyKey ? t(`modeName.${copyKey}`) : modeId;
  };
  // The write is one of Atlas's own tools or a file path; only a tool has words of its own.
  const appliedWrite = toolLabel(`mcp__${VAULT_MCP_SERVER_NAME}__${event.detail ?? ''}`, VAULT_MCP_SERVER_NAME);
  const target = [appliedWrite.kind === 'known' ? t(`tool.${appliedWrite.text}`) : appliedWrite.text, event.concept].filter(Boolean).join(' · ');
  return (
    <p
      data-acp-entry="notice"
      data-notice={event.text}
      className={TRANSCRIPT_NOTICE_CLASS}
    >
      {event.text === 'profile-mode-moved'
        ? t(event.serverGate ? 'notice.profileModeMovedServerGate' : 'notice.profileModeMoved', {
            mode: event.mode ?? '',
          })
        : event.text === 'mode-moved'
        ? t(event.serverGate ? 'notice.modeMovedServerGate' : 'notice.modeMoved', {
            known: event.from === undefined ? 'no' : 'yes',
            from: modeName(event.from),
            mode: event.mode ?? '',
          })
        : event.text === 'undo-unavailable'
          ? <UndoUnavailableNotice reason={event.detail ?? ''} />
        : event.text === 'auto-allowed'
          ? t('notice.autoAllowed', { detail: event.detail ?? '' })
          : event.text === 'auto-refused'
            ? <RefusedNotice what={target} because={event.because} />
          : event.text === 'written-not-fitting'
            ? <RefusedNotice what={target} because={event.because} written />
          : event.text === 'talk-no-undo'
            ? <UndoUnavailableNotice reason={event.detail ?? ''} asksFirst={false} />
            : event.text === 'applied-without-review'
              ? t('notice.appliedWithoutReview', { target })
              : event.text === 'question-withdrawn'
                ? t('notice.questionWithdrawn', { target })
              : Object.hasOwn(MODE_NOTICE_KEY, event.text)
                ? t(MODE_NOTICE_KEY[event.text]!, { from: modeName(event.from), mode: modeName(event.mode) })
              : event.text === 'stopped-after-allow'
                ? t(event.may === 'run' ? 'notice.stoppedAfterAllowRun' : 'notice.stoppedAfterAllow', { target })
              : event.text === 'fix-commands-ask'
                ? tWorkarounds('commandsAsk')
              : event.text === 'turn-stopped'
                ? t('stoppedMidway')
              : event.text === 'turn-stopped-before-answer'
                ? t('stoppedBeforeAnswer')
              : event.text === 'turn-failed'
                ? t('notice.turnFailed')
              : event.text === 'turn-cut-off'
                ? t('notice.turnCutOff')
              : event.text === 'talk-not-kept'
                ? t('talk.notice.notKept', { program: programName })
              : event.text === 'talk-began-again'
                ? t('talk.notice.beganAgain', { program: programName })
              : event.text === 'turn-ended-on-refusal'
                ? t('endedOnRefusal')
              : event.text === 'undo-not-ready'
                ? t('notice.undoNotReady')
              : event.text === 'unstated-change'
                ? t('notice.unstatedChange')
              : event.text === 'question-left'
                ? t('talk.notice.left', { target })
              : event.text === 'talk-nothing-told'
                ? t('talk.notice.nothingTold', { program: programName })
              : event.text === 'answer-may-not-have-arrived' || event.text === 'not-seen-by-the-guard'
                ? <GuardNotice what={target} code={event.text} />
              : event.text === 'step-failed'
                ? <FailureNotice reason={event.detail ?? ''} />
              : event.text === 'talk-gap'
                ? t('talk.notice.gap')
              : event.text === 'talk-chose'
                ? t('talk.notice.chose', { picked: event.detail ?? '' })
              : event.text === 'talk-unseen-ended'
                ? t('talk.notice.unseenEnded', { target })
              : event.text === 'talk-unheard-past'
                ? t('talk.notice.unheardPast')
              : event.text === 'replay-cut-short'
                ? t('notice.replayCutShort')
                : t(event.text === 'not-reopened' ? 'trouble.notReopened' : 'notice.gateOff')}
    </p>
  );
});
