import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Ellipsis } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { VaultManifest } from '@/entities/docs-vault';
import type { KnowledgeProjectInsight } from '@/entities/knowledge-graph';
import { buildFirstWords, type ScreenContextSnapshot } from '@/features/vault-agent';
import { AnswererChoice, pickAhead } from '@/features/agent-talk';
import { useVaultConceptGaps } from '@/features/vault-ontology';
import { VAULT_AGENT_PANEL_ID } from '@/shared/config/agent/agent-panel';
import { AGENTS_MODELS_ADDRESS } from '@/shared/config/destinations';
import { chatTranscriptMask, ChatTranscriptPane } from '@/shared/ui/agent-dock/chat-transcript-pane';
import { TalkHead, type AgentDockHost } from '@/shared/ui/agent-dock/talk-head';
import { FirstWords, type FirstWordsContent } from '@/shared/ui/agent-dock/first-words';
import { WordsAside } from '@/shared/ui/agent-dock/words-aside';
import { useLocalVaultState } from '@/entities/vault-session';
import { isOrganizationFolder, plainDocumentCount } from '@/shared/lib/vault-folder/folder-contents';
import { mapsCode } from '@/shared/lib/vault-folder/project-vault-dir';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import type { LocalEndpointSettings } from '@/shared/lib/llm-connection/local-endpoint';
import type { ConnectionProvider } from '@/shared/lib/llm-connection/tauri-secrets';
import { useMessageBox, type DraftStore } from '@/shared/lib/agent-chat/use-message-box';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { useHeldValue } from '@/shared/lib/render-timing/use-presence';
import { useTranscriptFollow } from '@/shared/lib/agent-chat/use-transcript-follow';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { AGENT_DOCK_INSET_SURFACE_CLASS, IconButton } from '@/shared/ui';
import { directAnswererValue, type DirectAnswerer } from '@/shared/ui/agent-dock/answerer-picker';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { conceptNamesOf } from '../model/concept-names';
import { directConnection } from '../model/direct-connection';
import { agentPanelStage, canSendDraft } from '../model/panel-stage';
import { useComposerGrowth } from '../model/use-composer-growth';
import { useBuildUnfinished } from '../model/build-unfinished';
import { useConnectedCode } from '../model/use-connected-code';
import { useDraftSeating } from '../model/use-draft-seating';
import { usePanelDismissal } from '../model/use-panel-dismissal';
import { useRecentChanges } from '../model/use-recent-changes';
import { useVaultAgent } from '../model/use-vault-agent';
import type { PreparedRequest } from '@/shared/lib/agent-chat/message-box';
import { SentLogDoor, SentToSentence, useSentLog, useSentTo } from './SentTo';
import { AgentStageBody } from './AgentStageBody';
import { AgentComposer } from './composer/AgentComposer';
import { AgentMetaDisclosure, type AgentMetaBranch } from './composer/AgentMetaDisclosure';

/**
 * The conversation beside the map with an API key or a local model: the coding-agent dock's header,
 * width and parts, an identity block naming who answers and where what it reads goes, then the
 * conversation. It animates width only inside `<main>`'s flex row, so the map's shrink and the
 * panel's entry share one start and one curve. Closing cuts any call in flight, unless the panel is
 * only put away for another surface; leaving the page cuts nothing (`conversation-store.ts`).
 */
export function VaultAgentPanel({
  open,
  onClose,
  vaultPath,
  provider,
  localEndpoint,
  answerers = null,
  insight,
  manifest,
  screenContext,
  subjectTitle = null,
  onFocusNode,
  onHoverSlug,
  onOpenFolder,
  onConnectSource,
  prefillRequest,
  resizeHandle = null,
  takesFocusOnOpen = true,
  putAway = false,
  host = null,
  folderTalk,
  draftStore,
}: {
  open: boolean;
  onClose: () => void;
  vaultPath: string | null;
  /** The direct connection that answers here; null while the coding agent answers or none is set up. */
  provider: ConnectionProvider | null;
  localEndpoint: LocalEndpointSettings | null;
  /** Everyone who can answer here, for the picker; `onChoose` takes a picker value. */
  answerers?: {
    codingAgents: ReadonlyArray<{ id: string; label: string }>;
    direct: readonly DirectAnswerer[];
    onChoose: (value: string) => void;
  } | null;
  insight: KnowledgeProjectInsight | null;
  manifest: VaultManifest | null;
  screenContext: ScreenContextSnapshot;
  /** The concept on screen in the screen's language, the header's title; null for the whole ontology. */
  subjectTitle?: string | null;
  onFocusNode: (slug: string) => void;
  onHoverSlug?: (slug: string | null) => void;
  onOpenFolder?: () => void;
  /** Opens the project's data sheet, where the code folder is connected. */
  onConnectSource?: () => void;
  /** A first message handed over from outside: a prefill, not a send. `nonce` seats the same sentence again. */
  prefillRequest?: PreparedRequest | null;
  /** The coding-agent dock's resize handle, from the page that remembers the width. */
  resizeHandle?: ReactNode;
  /** False when the panel comes back on its own, so focus stays where the person is. */
  takesFocusOnOpen?: boolean;
  /** Closed only to make room for another surface; the answer being written keeps running. */
  putAway?: boolean;
  /** Who stands for the panel: folded, the panel becomes it and an answer being written keeps running. */
  host?: AgentDockHost | null;
  /** The app's one talk stands open before anybody is chosen to answer; the ways to choose come once the person goes in. */
  folderTalk: { words: FirstWordsContent; hasEntered: boolean; enter: () => void; isLooking: boolean };
  /** The dock's unsent words, shared with the coding agent's panel: whichever of the two is open holds them. */
  draftStore: DraftStore;
}) {
  const t = useTranslations('vaultAgentPanel');
  const tChat = useTranslations('agentTalk');
  const navigate = useNavigate({ from: '/$locale' });
  const { box, arrivals, setDraft, seat: seatRequest, takeBack } = useMessageBox({ draftStore, prefillRequest, shownAt: open ? vaultPath ?? '' : null });
  const { draft } = box;
  const [moreOpen, setMoreOpen] = useState(false);
  // The two side branches open one at a time and collapse through `useHeldValue`.
  const [meta, setMeta] = useState<AgentMetaBranch | null>(null);
  const heldMeta = useHeldValue(meta);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [transcriptScrolled, setTranscriptScrolled] = useState(false);
  // Stop, Apply and Cancel each remove the control that had focus; the box takes it back.
  const focusInputWhenSettledRef = useRef(false);

  const conceptGaps = useVaultConceptGaps(open);
  const { manifest: openFolder } = useLocalVaultState('manifest');
  const documentCount = plainDocumentCount(openFolder);
  const isOrganization = isOrganizationFolder(openFolder);
  const hasCode = vaultPath !== null && mapsCode(vaultPath);
  const panelRef = usePanelDismissal({ open, onClose });
  const connection = directConnection(provider, localEndpoint);
  const names = useMemo(() => conceptNamesOf(insight?.nodes ?? []), [insight]);

  const [recentChanges, setRecentChanges] = useState<readonly string[]>([]);
  const screenContextWithHistory = useMemo<ScreenContextSnapshot>(
    () => ({ ...screenContext, recentChanges }),
    [screenContext, recentChanges],
  );

  // A restored path without its manifest is not ready to send: the audit log would land in a hidden folder.
  const readableVaultPath = manifest ? vaultPath : null;
  const agent = useVaultAgent({
    provider,
    localEndpoint,
    vaultPath: readableVaultPath,
    screenContext: screenContextWithHistory,
    projectInstructions: null,
    notices: {
      roundCap: t('notice.roundCap'),
      noToolCall: ({ round, cap }) => t('notice.noToolCall', { round, cap }),
      outputLimit: t('notice.outputLimit'),
      aborted: t('notice.aborted'),
      networkFailed: t('notice.networkFailed'),
      timedOut: t('notice.timedOut'),
      rateLimited: t('notice.rateLimited'),
      rejected: t('notice.rejected'),
      providerError: t('notice.providerError'),
      modelUnknown: t('notice.modelUnknown'),
      keyUnreadable: t('notice.keyUnreadable'),
      modelInvalid: t('notice.modelInvalid'),
      auditBlocked: t('notice.auditBlocked'),
      answerUnrecorded: t('notice.answerUnrecorded'),
      cloudModel: t('notice.cloudModel'),
      cloudModelUnconfirmed: t('notice.cloudModelUnconfirmed'),
      providerRefused: t('notice.providerRefused'),
      modelStopped: t('notice.modelStopped'),
      failed: t('notice.failed'),
    },
  });

  const connectedCode = useConnectedCode(readableVaultPath);
  const buildUnfinished = useBuildUnfinished(readableVaultPath);
  // The bridge lives in the installed app; a browser has no Build from code to offer.
  const canBuildFromCode = Boolean(readableVaultPath && provider && nativeInvoke());

  const { stop, leaveOpen, scopeAccepted } = agent;
  const putAwayRef = useLatestRef(putAway);
  const foldsRef = useLatestRef(host !== null);
  // Only the person's own close ends the turn, and only where nothing stands for the closed panel: a page that comes back draws its panel shut first.
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (open) leaveOpen(true);
    else if (wasOpenRef.current && !putAwayRef.current) {
      if (!foldsRef.current) stop();
      leaveOpen(false);
    }
    wasOpenRef.current = open;
  }, [open, stop, leaveOpen, putAwayRef, foldsRef]);

  const takesFocusOnOpenRef = useLatestRef(takesFocusOnOpen);
  useEffect(() => {
    if (open && takesFocusOnOpenRef.current) inputRef.current?.focus();
  }, [open, takesFocusOnOpenRef]);

  // Stop returns the person to an empty box once the turn has let go of it; Apply and Cancel once the card settles.
  const approvalStatus = agent.approval?.status ?? null;
  useEffect(() => {
    if (!focusInputWhenSettledRef.current || agent.running || approvalStatus === 'pending' || approvalStatus === 'applying') return;
    focusInputWhenSettledRef.current = false;
    inputRef.current?.focus();
  }, [agent.running, approvalStatus]);

  const appliedTally = agent.sessionSummary.concepts + agent.sessionSummary.relations;
  useRecentChanges({ open, vaultPath: readableVaultPath, appliedTally, setRecentChanges });

  const prefill = useDraftSeating({ inputRef, seat: seatRequest, arrivals });

  const { composerHidesTop, setComposerHidesTop } = useComposerGrowth({
    inputRef,
    mirrorRef,
    draft,
    open,
    scopeAccepted,
    provider,
  });

  const reducedMotion = usePrefersReducedMotion();
  const transcriptFollow = useTranscriptFollow({ scrollerRef: listRef, contentRef, reducedMotion });

  const applying = agent.approval?.status === 'applying';
  const stage = agentPanelStage({ vaultPath: readableVaultPath, provider, scopeAccepted });
  const waitsForAnswerer = stage.kind === 'no-key';
  const saysFirstWords = waitsForAnswerer && folderTalk !== null && (!folderTalk.hasEntered || folderTalk.isLooking);
  const canSend = canSendDraft({ stage, running: agent.running, applying, folderBusy: agent.folderBusy !== null, draft });

  // Computed locally, with the To-do queue's judgement; no model is called.
  const firstWordsChips = useMemo(
    () =>
      // An organization has no concept to ask about, and is not empty for that.
      isOrganization ? [] : buildFirstWords(
        { nodes: insight?.nodes ?? [], conceptGaps, focusedRef: screenContext.focusedSlug, documentCount, hasCode },
        {
          missingDefinition: (title) => t('firstWords.missingDefinition', { title }),
          missingDomain: (title) => t('firstWords.missingDomain', { title }),
          missingRelations: (title) => t('firstWords.missingRelations', { title }),
          impact: (title) => t('firstWords.impact', { title }),
          codeChanged: (title, path) => t('firstWords.codeChanged', { title, path }),
          codeGone: (title, path) => t('firstWords.codeGone', { title, path }),
          mapReview: t('firstWords.mapReview'),
          documentsOnly: (count) => t('firstWords.documentsOnly', { count }),
          codeOnly: t('firstWords.codeOnly'),
          emptyVault: t('firstWords.emptyVault'),
        },
      ),
    [insight, conceptGaps, documentCount, hasCode, isOrganization, screenContext.focusedSlug, t],
  );

  const destinationName =
    connection.kind === 'key' ? t(`provider.${connection.provider}`) : connection.kind === 'local' ? connection.host : '';
  const seat = connection.kind === 'local' ? connection.model || connection.host : destinationName;
  const lastTurn = agent.turns.at(-1);
  const auditTotal = agent.turns.reduce((sum, turn) => sum + turn.auditCount, 0);
  const sentLog = useSentLog(readableVaultPath, auditTotal);
  const sentTo = useSentTo(connection);
  const status = agent.running ? 'thinking' : lastTurn?.status === 'aborted' ? 'stopped' : null;
  const answerer = answerers && provider ? (
    <AnswererChoice
      testId="vault-agent-answerer"
      folder={vaultPath}
      runtimes={answerers.codingAgents}
      talk={null}
      isBusy={agent.running || applying}
      // One conversation runs at a time, and this one ends with its dock.
      mayLeaveTurn={false}
      direct={answerers.direct}
      provider={provider}
      onPickAgent={(runtimeId, model) => {
        if (vaultPath) pickAhead(vaultPath, runtimeId, model);
        answerers.onChoose(`runtime:${runtimeId}`);
      }}
      onPickDirect={(picked) => answerers.onChoose(directAnswererValue(picked))}
      note={sentTo}
    />
  ) : null;

  function submit() {
    // Enter with nobody to answer goes to the press that makes somebody ready.
    if (waitsForAnswerer) contentRef.current?.querySelector<HTMLElement>('[data-testid="vault-agent-claude-in-terminal"]')?.focus();
    if (!canSend) return;
    const text = draft.trim();
    // The bubble sits down in the frame Send was pressed; the network is not waited on.
    setDraft('');
    transcriptFollow.follow();
    void agent.send(text);
  }

  const jumpShown = transcriptFollow.jumpVisible;
  return (
    <aside
      ref={panelRef}
      id={VAULT_AGENT_PANEL_ID}
      data-testid="vault-agent-panel"
      // What stands at the screen's right, so toasts step aside by this width; set only while open.
      data-right-dock={open ? 'key-agent' : undefined}
      data-agent-panel-state={open ? 'open' : 'closed'}
      aria-label={t('title')}
      aria-hidden={!open}
      data-dock-frame={open ? 'open' : 'closed'}
      // The width is given at once; the page slides the surface over the map (`src/app/talk/moru/use-panel-move.ts`).
      style={{ width: open ? 'var(--agent-panel-width)' : '0px' }}
      className="relative z-20 flex h-full shrink-0 flex-col"
    >
      <div
        data-agent-dock-surface="inset"
        style={{ width: 'calc(var(--agent-panel-width) - var(--chrome-inset))' }}
        className={`${AGENT_DOCK_INSET_SURFACE_CLASS} flex flex-col gap-3 p-[var(--card-pad)] ${open ? '' : 'invisible'}`}
        // Not a blocking surface: the map stays usable while it is open.
        inert={!open ? true : undefined}
      >
        {open ? resizeHandle : null}
        <TalkHead
          title={tChat('folderTalk.title')}
          name={host?.name ?? null}
          isMoruHere={host !== null}
          closeLabel={host?.foldLabel ?? t('close')}
          onClose={host?.onFold ?? onClose}
          closeTestId="vault-agent-panel-close"
          actions={
            stage.kind === 'chat' ? (
              <IconButton
                size="lg"
                label={t('more.label')}
                data-testid="vault-agent-more"
                aria-expanded={moreOpen}
                active={moreOpen}
                onClick={() => {
                  setMoreOpen((current) => !current);
                  setMeta(null);
                }}
              >
                <Ellipsis size={ICON_SIZE.md} aria-hidden />
              </IconButton>
            ) : null
          }
        />
        {moreOpen && stage.kind === 'chat' ? (
          <div data-testid="vault-agent-more-panel" className="shrink-0 agent-panel-stage-swap">
            <AgentMetaDisclosure
              log={sentLog ? <SentLogDoor log={sentLog} /> : null}
              meta={meta}
              heldMeta={heldMeta}
              onToggle={(branch) => setMeta((current) => (current === branch ? null : branch))}
              vaultPath={readableVaultPath}
              focusedSlug={screenContext.focusedSlug}
              systemPrompt={agent.systemPrompt}
            />
          </div>
        ) : null}

        {/* One scroller for every stage, so following starts with the panel; the stage's content is keyed on its name. */}
        <div data-agent-panel-stage={stage.kind} className="flex min-h-0 flex-1 flex-col gap-3">
          <ChatTranscriptPane
            listTestId="vault-agent-transcript"
            jumpTestId="vault-agent-jump-latest"
            jumpLabel={tChat('jumpToLatest')}
            listRef={listRef}
            contentRef={contentRef}
            jumpShown={jumpShown}
            inert={false}
            mask={chatTranscriptMask(transcriptScrolled, jumpShown)}
            onScrolledChange={(scrolled) => setTranscriptScrolled((previous) => (previous === scrolled ? previous : scrolled))}
            onJumpToLatest={() => {
              transcriptFollow.follow();
              inputRef.current?.focus();
            }}
          >
            <div key={stage.kind} className="agent-panel-stage-swap flex grow flex-col gap-3">
            {saysFirstWords ? <FirstWords words={folderTalk.words} onAsk={(question) => { prefill(question); folderTalk.enter(); }} /> : <AgentStageBody
              stage={stage}
              agent={agent}
              vaultPath={readableVaultPath}
              destination={{ name: destinationName, host: connection.kind === 'none' ? '' : connection.host }}
              names={names}
              headerSubject={screenContext.focusedSlug}
              firstWordsChips={firstWordsChips}
              build={
                canBuildFromCode
                  ? {
                      code: connectedCode,
                      destination: destinationName,
                      busy: agent.running || applying,
                      unfinished: buildUnfinished,
                      onBuild: () => void agent.buildFromCode(t('construction.request')),
                      onConnectSource,
                    }
                  : null
              }
              onFocusNode={onFocusNode}
              onHoverSlug={onHoverSlug}
              onPrefill={prefill}
              onOpenModels={() => void navigate(AGENTS_MODELS_ADDRESS)}
              onDecide={() => {
                focusInputWhenSettledRef.current = true;
              }}
              onAcceptScope={agent.acceptScope}
              onOpenFolder={onOpenFolder}
              onClose={onClose}
            />}
            </div>
          </ChatTranscriptPane>
          {stage.kind === 'chat' || waitsForAnswerer ? (
            <>
            {agent.turns.length === 0 ? <SentToSentence connection={connection} log={sentLog} /> : null}
            <AgentComposer
              inputRef={inputRef}
              mirrorRef={mirrorRef}
              draft={draft}
              onDraftChange={setDraft}
              aside={(
                <WordsAside
                  words={box.aside}
                  label={tChat('wordsAside.label')}
                  addLabel={tChat('wordsAside.add')}
                  onAdd={() => {
                    takeBack();
                    inputRef.current?.focus();
                  }}
                />
              )}
              hidesTop={composerHidesTop}
              onHidesTopChange={setComposerHidesTop}
              subject={subjectTitle}
              onEnter={folderTalk.enter}
              seat={saysFirstWords ? folderTalk.isLooking ? '' : tChat('folderTalk.foot.nobody') : waitsForAnswerer ? t('locked.draftWaits') : ''}
              answerer={answerer}
              status={status}
              elapsedSeconds={agent.elapsedSeconds}
              running={agent.running}
              canSend={canSend}
              onSubmit={submit}
              onStop={() => {
                focusInputWhenSettledRef.current = true;
                agent.stop();
              }}
            />
            </>
          ) : answerer ? (
            // No box stands here yet, and another one can still be chosen to answer.
            <div className="@container/composer relative flex shrink-0 justify-end">{answerer}</div>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
