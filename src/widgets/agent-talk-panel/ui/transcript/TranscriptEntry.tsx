import { memo, useContext, useState } from 'react';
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
  type TalkEvent,
} from '@/features/agent-talk';
import type { LineCount } from '@/shared/contract/task-asks';
import { withoutPictureLines } from '@/shared/lib/agent-chat/chat-pictures';
import { MessagePictures } from '@/shared/ui/agent-dock/message-pictures';
import { useTypewriterReveal } from '@/shared/lib/agent-chat/use-typewriter-reveal';
import { cn } from '@/shared/lib/cn';
import { Chip, Disclosure } from '@/shared/ui';

import { CitedChatMarkdown } from '../chat-markdown/CitedChatMarkdown';
import { splitAppRequest } from '../request-parts';
import type { FileStep } from '../file-step';
import type { AnswerFold, NoticeActions } from '../chat-panel/chat-panel-props';
import { AnswerInReader } from './AnswerInReader';
import { PageLink } from './PageLink';
import { FailureNotice, GuardNotice, RefusedNotice } from './RefusedNotice';
import { SentRequest } from './SentRequest';
import { canonicalToolTitle, commandRowWords, isToolLookup, isVaultTool, labelWithoutRepeatedPath, spelledOut, toolLabel, withActInWords, withKindFallback, wordsShownOf } from '@/features/agent-talk';
import { toolRowPhase } from '@/shared/lib/agent-chat/working-ink';
import { withRequestLine } from '@/shared/lib/agent-request/request-line';
import { CHAT_ANSWER_CLASS, ChatRequest, isShortRequest } from '@/shared/ui/agent-dock/chat-message';
import { MaskedWords } from '@/shared/ui/agent-dock/masked-words';
import { StepText } from '@/shared/ui/agent-dock/step-lines';
import { ChatStepOpens } from '@/shared/ui/agent-dock/chat-step-opens';
import { CHAT_STEP_CODE_CLASS, CHAT_TOOL_TARGET_CLASS, ChatToolRow } from '@/shared/ui/agent-dock/chat-tool-row';
import { CHAT_MARKDOWN, WORK_MARKDOWN } from '@/shared/ui/chat-markdown/chat-markdown-classes';
import { TRANSCRIPT_NOTICE_CLASS, TRANSCRIPT_REASON_CLASS, TRANSCRIPT_STOP_CLASS } from './notice-class';
import { elapsedLabel } from '../chat-panel/turn/elapsed-label';
import { useProgramOfPanel } from '../chat-panel/talk/program-context';
import { StepReader } from '../chat-panel/talk/step-reader';
import { StepDetail } from './StepDetail';

const STOPS: ReadonlySet<string> = new Set(['turn-stopped', 'turn-stopped-before-answer', 'turn-ended-on-refusal']);

/** The words of a step on a file: a wiki page and an original have their own, any other file the kind's. */
function stepWords({ act, object }: FileStep) {
  if (object === 'page') return act === 'read' ? 'step.readPage' : act === 'write' ? 'step.writePage' : 'step.changePage';
  if (act === 'read') return object === 'source' ? 'tool.readSource' : 'toolKind.read';
  return 'toolKind.edit';
}

function ChangedCount({ added, removed }: LineCount) {
  return (
    <span className="flex shrink-0 gap-2 text-label leading-label tabular-nums">
      {added > 0 ? <span className="text-[color:var(--color-status-success)]">{`+${added}`}</span> : null}
      {removed > 0 ? <span className="text-[color:var(--color-text-tertiary)]">{`−${removed}`}</span> : null}
    </span>
  );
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
  isJoined = false,
  isLatestChange = false,
}: {
  event: TalkEvent;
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

  /** The steps of the request follow it at once, so both are one body. */
  isJoined?: boolean;

  /** The latest change of a running turn, which stands open. */
  isLatestChange?: boolean;

  fold?: AnswerFold | null;
}) {
  const t = useTranslations('agentTalk');
  const { name: programName } = useProgramOfPanel();
  // A fix's refused shell command says what the lens says of that fix, in the same words.
  const tWorkarounds = useTranslations('topology.workarounds');

  const canRead = useContext(StepReader) !== null;
  /** None until the person presses the row; then what they chose stays. */
  const [chosen, setChosen] = useState<boolean | null>(null);
  const isOpen = chosen ?? isLatestChange;

  const revealedText = useTypewriterReveal(
    event.kind === 'agent' ? wordsShownOf(event) : '',
    streaming,
    seen,
  );

  if (event.kind === 'user') {
    const parts = splitAppRequest(event.text);
    const { shown } = event;
    // A request the app wrote for a run shows its one line; what it sent opens in a dialog.
    const words = shown ?? withoutPictureLines(parts.lead);
    return (
      <ChatRequest
        data-talk-entry="user"
        data-user-request={shown ? 'app-written' : parts.detail ? 'app-composed' : 'typed'}
        isTitle={isShortRequest(words)}
        isJoined={isJoined}
        pictures={<MessagePictures text={event.text} />}
      >
        <p>{words}</p>
        {shown ? <SentRequest text={withRequestLine(event.text, shown)} /> : parts.detail ? <SentRequest text={event.text} /> : null}
      </ChatRequest>
    );
  }
  if (event.kind === 'agent') {
    const original = streaming || event.shown === undefined ? undefined : event.text;
    if (fold && 'inReader' in fold) {
      return <AnswerInReader text={wordsShownOf(event)} original={original} fold={fold} streaming={streaming} components={markdownComponents} />;
    }
    if (fold) {
      return (
        <div data-talk-entry="agent" data-talk-folded="answer" className="flex flex-col items-start gap-1.5">
          <p className="break-keep text-body leading-body text-[color:var(--color-text-secondary)]">
            {fold.line}
          </p>
          <Chip data-testid="talk-answer-door" onClick={fold.onOpen} tone="secondary" hoverInk="strong">
            {fold.doorLabel}
          </Chip>
          <Disclosure
            className="mt-0.5 self-stretch"
            summaryTestId="talk-answer-full"
            summary={t('checkAnswerFull')}
          >
            <MaskedWords shown={wordsShownOf(event)} original={original}>
              {(text, showOriginal) => <div className={CHAT_MARKDOWN}><CitedChatMarkdown text={text} components={markdownComponents} />{showOriginal}</div>}
            </MaskedWords>
          </Disclosure>
        </div>
      );
    }
    return (
      <MaskedWords shown={revealedText} original={original}>
        {(text, showOriginal) => (
          <div data-talk-entry="agent" data-talk-streaming={streaming ? 'true' : undefined} className={cn(CHAT_MARKDOWN, CHAT_ANSWER_CLASS)}>
            <CitedChatMarkdown text={text} isStreaming={streaming} components={markdownComponents} />
            {showOriginal}
          </div>
        )}
      </MaskedWords>
    );
  }
  if (event.kind === 'thought') {
    return (
      <div data-talk-entry="thought" className={WORK_MARKDOWN}>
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
    const marks = {
      'data-talk-entry': 'tool',
      'data-tool-kind': event.toolKind,
      'data-tool-status': event.status,
      'data-tool-label': label.kind,
      'data-tool-outcome': outcome.kind === 'count' ? String(outcome.count) : outcome.status,
      'data-tool-repeat': repeat > 1 ? repeat : undefined,
      'data-tool-phase': phase,
      'data-file-step': step ? `${step.act}-${step.object}` : undefined,
    };
    const words = step
      ? t(stepWords(step))
      : label.kind === 'known'
        ? t(`tool.${label.text}`)
        : label.kind === 'kind'
          ? t(`toolKind.${label.text}`)
          : label.text;
    const times = repeat > 1 ? (
      <span
        data-testid="talk-tool-repeat"
        aria-label={t('toolRepeat', { count: repeat })}
        className="shrink-0 tabular-nums text-[color:var(--color-text-quaternary)]"
      >
        {`×${repeat}`}
      </span>
    ) : null;
    const ended = outcome.kind === 'count' ? (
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
    );
    const changes = step?.act !== 'read' && done && event.changed ? <ChangedCount {...event.changed} /> : null;
    const opens = command ? { target: command.target, whole: readToolCommandArgument(event.rawInput) ?? command.target, kind: 'query' as const }
      : canRead && step?.object === 'file' && step.act !== 'read' && path ? { target: path, whole: path, kind: 'path' as const }
        : null;
    if (opens) {
      const took = command && done && repeat === 1 && event.tookMs !== undefined && event.tookMs >= 1000 ? elapsedLabel(t, event.tookMs) : null;
      return (
        <ChatStepOpens
          {...marks}
          label={words}
          target={opens.target}
          title={opens.whole}
          targetKind={opens.kind}
          figures={took ? <span className="shrink-0 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{took}</span> : changes}
          repeat={times}
          outcome={ended}
          outcomeTestId="talk-tool-outcome"
          isRunning={phase === 'running'}
          isBroken={broke}
          isQuiet={done || phase === 'running'}
          isOpen={isOpen}
          onOpenChange={setChosen}
        >
          {command && opens.whole !== opens.target ? <StepText>{spelledOut(opens.whole)}</StepText> : null}
          {canRead && !running && phase !== 'awaiting' ? <StepDetail id={event.id} /> : null}
        </ChatStepOpens>
      );
    }
    return (
      <ChatToolRow
        {...marks}
        running={phase === 'running'}
        working={phase === 'running' && !still}
        broke={broke}
        stopped={wasStopped}
        isQuiet={outcome.kind === 'status' && outcome.status === 'done'}
        outcomeTestId="talk-tool-outcome"
        label={words}
        repeat={times}
        target={
          path && step?.object !== 'file' ? (
            <span data-testid="talk-tool-target" data-tool-target="path" className="flex min-w-0 flex-1">
              {step?.object === 'page' && step.act !== 'read' && done
                ? <PageLink path={path} onOpen={noticeActions?.openPage} />
                : <span className={CHAT_STEP_CODE_CLASS} title={path}>{path}</span>}
            </span>
          ) : toolTargets.length > 0 ? (
            <span className={CHAT_TOOL_TARGET_CLASS}>
              {toolTargets.map((slug, i) => (
                <span key={slug}>
                  {i === 0 ? null : ', '}
                  <span
                    data-testid="talk-slug"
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
              data-testid="talk-tool-target"
              data-tool-target={fallbackTarget.kind}
              className={fallbackTarget.kind === 'path' ? CHAT_STEP_CODE_CLASS : CHAT_TOOL_TARGET_CLASS}
            >
              {`${fallbackTarget.frame ? `${fallbackTarget.frame}: ` : ''}${fallbackTarget.value}`}
            </span>
          ) : path ? (
            <span data-testid="talk-tool-target" data-tool-target="path" title={path} className={CHAT_STEP_CODE_CLASS}>{path}</span>
          ) : null
        }
        figures={changes}
        outcome={ended}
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
      data-talk-entry="notice"
      data-notice={event.text}
      className={STOPS.has(event.text) ? TRANSCRIPT_STOP_CLASS : event.text === 'step-failed' ? TRANSCRIPT_REASON_CLASS : TRANSCRIPT_NOTICE_CLASS}
    >
      {event.text === 'mode-moved'
        ? t('notice.modeMoved', {
            known: event.from === undefined ? 'no' : 'yes',
            from: modeName(event.from),
            mode: event.mode ?? '',
          })
        : event.text === 'undo-unavailable'
          ? <UndoUnavailableNotice reason={event.detail ?? ''} />
        : event.text === 'auto-refused'
            ? <RefusedNotice what={target} because={event.because} />
          : event.text === 'written-not-fitting'
            ? <RefusedNotice what={target} because={event.because} written />
          : event.text === 'talk-no-undo'
            ? <UndoUnavailableNotice reason={event.detail ?? ''} />
              : event.text === 'allow-taken-back'
                ? t('notice.allowTakenBack')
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
              : event.text === 'turn-failed-before-answer'
                ? t('notice.turnFailedBeforeAnswer')
              : event.text === 'turn-without-model'
                ? t('notice.turnWithoutModel')
              : event.text === 'turn-folder-left'
                ? t('notice.turnFolderLeft')
              : event.text === 'turn-folder-left-before-answer'
                ? t('notice.turnFolderLeftBeforeAnswer')
              : event.text === 'turn-cut-off'
                ? t('notice.turnCutOff')
              : event.text === 'talk-not-kept'
                ? t('talk.notice.notKept', { program: programName })
              : event.text === 'model-stands-in'
                ? t('talk.notice.modelStandsIn', { program: programName, wanted: event.detail ?? '', model: event.model ?? '' })
              : event.text === 'talk-began-again'
                ? t('talk.notice.beganAgain', { program: programName })
              : event.text === 'turn-ended-on-refusal'
                ? t('endedOnRefusal')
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
              : event.text === 'talk-at-work-elsewhere'
                ? t('talk.notice.atWorkElsewhere')
              : event.text === 'talk-folder-held'
                ? t('talk.notice.folderHeld')
              : event.text === 'talk-left-not-known'
                ? t('talk.notice.leftNotKnown')
              : event.text === 'talk-went-elsewhere'
                ? t('talk.notice.wentElsewhere')
              : event.text === 'talk-unheard-past'
                ? t('talk.notice.unheardPast')
                : event.text === 'not-reopened' ? t('trouble.notReopened') : null}
    </p>
  );
});
