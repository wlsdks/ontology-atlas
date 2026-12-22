import { useCallback, useMemo } from 'react';
import type { Components } from 'react-markdown';
import { RotateCcw, Settings2 } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { AGENT_ROUND_CAP, CONSTRUCTION_ROUND_CAP } from '@/features/vault-agent';
import type { AgentEvent, AgentTurn } from '@/features/vault-agent';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import { LLM_AUDIT_LOG_RELATIVE_PATH } from '@/shared/lib/llm-connection/llm-audit-log';
import { workingShimmer } from '@/shared/lib/agent-chat/working-ink';
import { cn } from '@/shared/lib/cn';
import { Chip, controlClass, OntologyMapKindGlyph } from '@/shared/ui';
import { CHAT_TURN_START_CLASS, ChatUserBubble } from '@/shared/ui/agent-dock/chat-message';
import {
  CHAT_ERROR_ACTIONS_CLASS,
  CHAT_ERROR_RAW_CLASS,
  ChatErrorCard,
  ChatErrorDetails,
} from '@/shared/ui/agent-dock/chat-error-card';
import { ChatMarkdown } from '@/shared/ui/chat-markdown/chat-markdown';
import { CHAT_MARKDOWN } from '@/shared/ui/chat-markdown/chat-markdown-classes';
import { chatMarkdownFrames } from '@/shared/ui/chat-markdown/chat-markdown-frames';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { answerMarkdown, CITATION_HREF_PREFIX, citedSlugOf, citedSlugsOf } from '../model/citation-markdown';
import { conceptTitle, type ConceptName } from '../model/concept-names';
import { ERROR_COPY_KEY, errorRepair, isTurnErrorCode, knownTurnFailure, providerDetailOf } from '../model/turn-error';
import { endedUnfinished, piecesOf, readCharsOf, subjectEchoes } from '../model/transcript-view';
import { AgentToolRows } from './AgentToolRows';

/** Where a failed turn was going, for the error card's sentences. */
export interface TurnDestination {
  /** The provider as Agent setup › Models names it, or a local model's host. */
  name: string;
  host: string;
}

/**
 * The conversation: each question as a bubble, the turn's tool rows as one group, the answer in
 * Markdown with its citations as title chips, and one quiet receipt at the end. A citation and a
 * map click share one path (`onFocusNode`).
 */
export function AgentTranscript({
  turns,
  names,
  headerSubject,
  destination,
  writesWaiting = false,
  onFocusNode,
  onHoverSlug,
  onPrefill,
  onOpenModels,
  renderProposal = () => null,
}: {
  turns: readonly AgentTurn[];
  names: ReadonlyMap<string, ConceptName>;
  /** The concept the header names; a question about it needs no subject line. */
  headerSubject: string | null;
  destination: TurnDestination;
  /** The last turn's writes are on a card that is not answered yet. */
  writesWaiting?: boolean;
  onFocusNode: (slug: string) => void;
  onHoverSlug?: (slug: string | null) => void;
  /** Seats words in the box and focuses it; never sends. */
  onPrefill: (text: string) => void;
  onOpenModels: () => void;
  renderProposal?: (event: Extract<AgentEvent, { kind: 'proposal' }>) => React.ReactNode;
}) {
  const t = useTranslations('vaultAgentPanel');
  const tChat = useTranslations('acpChat');
  const copyLabel = tChat('codeCopy');
  const copiedLabel = tChat('codeCopied');
  const frames = useMemo(() => chatMarkdownFrames({ copy: copyLabel, copied: copiedLabel }), [copyLabel, copiedLabel]);
  const echoes = subjectEchoes(
    turns.map((turn) => {
      const asked = turn.events.find((event) => event.kind === 'user');
      return asked?.kind === 'user' ? asked.screenContext.focusedSlug : null;
    }),
    headerSubject,
  );
  // Per answer: a link becomes a chip only when it names a concept that answer cites.
  const markdownComponentsFor = useCallback(
    (cited: ReadonlySet<string>): Components => ({
      ...frames,
      a: ({ href, children }) => {
        if (href?.startsWith(CITATION_HREF_PREFIX)) {
          const slug = citedSlugOf(href, cited);
          if (!slug) return <>{children}</>;
          return <CitationChip slug={slug} name={names.get(slug) ?? null} title={conceptTitle(names, slug)} onFocusNode={onFocusNode} onHoverSlug={onHoverSlug} />;
        }
        return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
      },
    }),
    [frames, names, onFocusNode, onHoverSlug],
  );

  return (
    <div className="flex flex-col">
      {turns.map((turn, turnIndex) => {
        const lastAssistant = turn.events.reduce((found, event, index) => (event.kind === 'assistant' ? index : found), -1);
        const askedEvent = turn.events.find((event) => event.kind === 'user');
        const asked = askedEvent?.kind === 'user' ? askedEvent.text : null;
        const conclusion = lastAssistant >= 0 ? turn.events[lastAssistant] : null;
        const unread = conclusion?.kind === 'assistant' && conclusion.grounding === 'unread';
        // An answer that read nothing offers to ask again in the next-step slot; its notice folds into that title.
        const showsReground = unread && Boolean(asked) && turn.status === 'done';
        const ended = turn.status === 'done' || turn.status === 'aborted' || turn.status === 'failed';
        const readChars = readCharsOf(turn);
        return (
          <section
            key={turn.id}
            data-testid="agent-turn"
            data-turn-status={turn.status}
            className={cn('flex flex-col gap-3', turnIndex > 0 && CHAT_TURN_START_CLASS)}
          >
            {piecesOf(turn.events).map((piece) =>
              piece.kind === 'tools' ? (
                <AgentToolRows key={piece.index} lines={piece.lines} names={names} turnRunning={!ended} onHoverSlug={onHoverSlug} />
              ) : (
                <TranscriptEvent
                  key={piece.index}
                  event={piece.event}
                  echoesSubject={echoes[turnIndex] ?? false}
                  isConclusion={piece.index === lastAssistant}
                  absorbsNoToolCall={showsReground}
                  asked={asked}
                  destination={destination}
                  names={names}
                  markdownComponentsFor={markdownComponentsFor}
                  onFocusNode={onFocusNode}
                  onHoverSlug={onHoverSlug}
                  onPrefill={onPrefill}
                  onOpenModels={onOpenModels}
                  renderProposal={renderProposal}
                />
              ),
            )}

            {turn.status === 'running' || turn.status === 'sending' ? (
              <p
                data-testid="agent-pending"
                className={cn('text-label leading-label text-[color:var(--color-text-tertiary)]', workingShimmer(true))}
              >
                {t('working.step', {
                  round: Math.max(1, turn.roundsUsed),
                  cap: turn.construction ? CONSTRUCTION_ROUND_CAP : AGENT_ROUND_CAP,
                })}
              </p>
            ) : null}

            {showsReground && asked ? (
              <div data-testid="agent-retry" className="flex flex-col gap-1.5">
                <p data-testid="agent-retry-title" className="text-label tracking-label text-[color:var(--color-text-quaternary)]">
                  {t('reground.title', { round: turn.roundsUsed, cap: AGENT_ROUND_CAP })}
                </p>
                <PrefillCard testId="agent-retry-chip" text={asked} onPrefill={onPrefill} />
              </div>
            ) : null}

            {endedUnfinished(turn) && !(writesWaiting && turnIndex === turns.length - 1) ? (
              <p data-testid="agent-build-unfinished" className="break-keep text-body leading-body text-[color:var(--color-text-secondary)]">
                {t('construction.unfinished')}
              </p>
            ) : null}

            {ended && turn.auditCount > 0 ? (
              <p data-testid="agent-turn-receipt" className="text-label leading-label tabular-nums text-[color:var(--color-text-quaternary)]">
                {readChars > 0
                  ? t('receipt', { requests: turn.auditCount, chars: readChars })
                  : t('receiptNoReads', { requests: turn.auditCount })}
              </p>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

function TranscriptEvent({
  event,
  echoesSubject,
  isConclusion,
  absorbsNoToolCall,
  asked,
  destination,
  names,
  markdownComponentsFor,
  onFocusNode,
  onHoverSlug,
  onPrefill,
  onOpenModels,
  renderProposal,
}: {
  event: Exclude<AgentEvent, { kind: 'toolLine' }>;
  echoesSubject: boolean;
  isConclusion: boolean;
  absorbsNoToolCall: boolean;
  asked: string | null;
  destination: TurnDestination;
  names: ReadonlyMap<string, ConceptName>;
  markdownComponentsFor: (cited: ReadonlySet<string>) => Components;
  onFocusNode: (slug: string) => void;
  onHoverSlug?: (slug: string | null) => void;
  onPrefill: (text: string) => void;
  onOpenModels: () => void;
  renderProposal: (event: Extract<AgentEvent, { kind: 'proposal' }>) => React.ReactNode;
}) {
  const t = useTranslations('vaultAgentPanel');
  const tChat = useTranslations('acpChat');
  const failureLookup = useFailureLookup();
  switch (event.kind) {
    case 'user': {
      const { focusedSlug, focusedTitle } = event.screenContext;
      return (
        <div data-testid="agent-user-turn" className="flex flex-col items-end gap-1">
          <ChatUserBubble>{event.text}</ChatUserBubble>
          {/* What the agent saw, shown only where it differs from the header's subject. */}
          {echoesSubject ? (
            <p data-testid="agent-screen-context-echo" className="text-label leading-label text-[color:var(--color-text-quaternary)]">
              {focusedSlug
                ? t('screenContext.lookingAt', { title: names.get(focusedSlug)?.title ?? focusedTitle ?? focusedSlug })
                : t('screenContext.wholeMap')}
            </p>
          ) : null}
        </div>
      );
    }

    case 'assistant': {
      // The judgement applies only to the conclusion; an intermediate remark makes no claim about the folder.
      const grounding = isConclusion ? event.grounding : 'grounded';
      const unread = grounding === 'unread';
      const sources = grounding === 'uncited' ? (event.sources ?? []) : [];
      return (
        <div
          data-testid="agent-answer"
          data-grounding={grounding}
          data-demoted={unread ? 'true' : 'false'}
          className={cn('flex flex-col gap-2', unread && 'border-l border-dashed border-[color:var(--color-border-strong)] pl-3')}
        >
          {unread ? (
            <p data-testid="agent-answer-unsupported" className="text-label tracking-label text-[color:var(--color-text-quaternary)]">
              {t('unsupported')}
            </p>
          ) : null}
          <div className={CHAT_MARKDOWN}>
            <ChatMarkdown text={answerMarkdown(event.paragraphs, names)} components={markdownComponentsFor(citedSlugsOf(event.paragraphs))} />
          </div>
          {sources.length > 0 ? (
            <p data-testid="agent-answer-sources" className="text-label leading-label text-[color:var(--color-text-quaternary)]">
              <span className="mr-1">{t('uncited')}</span>
              {sources.map((slug) => (
                <CitationChip key={slug} slug={slug} name={names.get(slug) ?? null} title={conceptTitle(names, slug)} onFocusNode={onFocusNode} onHoverSlug={onHoverSlug} />
              ))}
            </p>
          ) : null}
          {event.nextStep ? (
            <div data-testid="agent-next-step" className="agent-next-step-in mt-1 flex flex-col gap-1.5">
              <p className="text-label tracking-label text-[color:var(--color-text-quaternary)]">{t('nextStep.title')}</p>
              <PrefillCard testId="agent-next-step-chip" text={event.nextStep} onPrefill={onPrefill} />
            </div>
          ) : null}
        </div>
      );
    }

    case 'proposal':
      return renderProposal(event);

    case 'notice': {
      if (event.code === 'aborted') {
        return (
          <p data-testid="agent-stopped" className="break-keep text-body leading-body text-[color:var(--color-text-tertiary)]">
            {event.text}
            {asked ? (
              <>
                {' '}
                <button
                  type="button"
                  data-testid="agent-ask-again"
                  onClick={() => onPrefill(asked)}
                  className={controlClass({ shape: 'link', size: 'sm', tone: 'accent', hoverInk: 'strong', className: 'inline' })}
                >
                  {t('askAgain')}
                </button>
              </>
            ) : null}
          </p>
        );
      }
      if (isTurnErrorCode(event.code)) {
        const key = ERROR_COPY_KEY[event.code];
        const values = { destination: destination.name, host: destination.host, path: LLM_AUDIT_LOG_RELATIVE_PATH };
        const detail = providerDetailOf(event.text, t(`notice.${key}`));
        const known = knownTurnFailure(event.code, detail, failureLookup);
        const repair = errorRepair(event.code);
        return (
          <ChatErrorCard
            testId="agent-error"
            data-error-code={known?.code ?? event.code}
            title={t(`error.${key}.title`, values)}
            hint={known?.sentence ?? t(`error.${key}.hint`, values)}
          >
            <div className={CHAT_ERROR_ACTIONS_CLASS}>
              {repair === 'openModels' ? (
                <Chip size="lg" tone="accent" data-testid="agent-error-open-models" onClick={onOpenModels}>
                  <Settings2 size={ICON_SIZE.md} aria-hidden />
                  {t('error.openModels')}
                </Chip>
              ) : asked ? (
                <Chip size="lg" tone="accent" data-testid="agent-error-ask-again" onClick={() => onPrefill(asked)}>
                  <RotateCcw size={ICON_SIZE.md} aria-hidden />
                  {t('askAgain')}
                </Chip>
              ) : null}
            </div>
            {detail ? (
              <ChatErrorDetails summary={tChat('trouble.details')} summaryTestId="agent-error-details">
                <p className={CHAT_ERROR_RAW_CLASS}>{detail}</p>
              </ChatErrorDetails>
            ) : null}
          </ChatErrorCard>
        );
      }
      if (event.code === 'no-tool-call' && absorbsNoToolCall) return null;
      return (
        <p data-testid="agent-notice" data-notice-code={event.code} className="break-keep text-label leading-label text-[color:var(--color-text-tertiary)]">
          {event.text}
        </p>
      );
    }

    default:
      return null;
  }
}

/** A sentence that lands in the box when pressed; it never sends. */
function PrefillCard({ testId, text, onPrefill }: { testId: string; text: string; onPrefill: (text: string) => void }) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={() => onPrefill(text)}
      className={controlClass({
        shape: 'card',
        size: 'sm',
        tone: 'secondary',
        // `min-h-11` is the WCAG 2.5.8 touch target, carried per site as the value layer has it only on `link`.
        className:
          'w-full min-h-11 text-left border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] hover:border-[color:var(--color-indigo-accent)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-accent)]',
      })}
    >
      <span className="line-clamp-2 break-keep">{text}</span>
    </button>
  );
}

/**
 * A cited concept inline in the sentence, by its title and kind glyph. Hover lights it on the map,
 * a press selects it; it keeps the answer's line height.
 */
function CitationChip({
  slug,
  name,
  title,
  onFocusNode,
  onHoverSlug,
}: {
  slug: string;
  name: ConceptName | null;
  title: string;
  onFocusNode: (slug: string) => void;
  onHoverSlug?: (slug: string | null) => void;
}) {
  return (
    <button
      type="button"
      data-testid="agent-citation-chip"
      data-citation-slug={slug}
      onClick={() => onFocusNode(slug)}
      onPointerEnter={() => onHoverSlug?.(slug)}
      onPointerLeave={() => onHoverSlug?.(null)}
      onFocus={() => onHoverSlug?.(slug)}
      onBlur={() => onHoverSlug?.(null)}
      className="inline rounded-micro border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-2)] px-1.5 pt-px pb-0.5 text-body text-[color:var(--color-text-primary)] [box-decoration-break:clone] transition-colors hover:border-[color:var(--color-indigo-accent)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-accent)]"
    >
      {name ? <OntologyMapKindGlyph kind={name.kind} size={ICON_SIZE.sm} className="mr-1 inline align-[-1px]" /> : null}
      {title}
    </button>
  );
}
