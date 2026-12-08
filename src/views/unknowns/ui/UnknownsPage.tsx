import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { CircleHelp } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import type { AcpEvent, AcpTurnCompletion, AcpTurnStart } from '@/features/acp-session';
import { useDataSourceMode, useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import {
  turnScreen,
  useActiveTurn,
  useTurnStage,
  useWorkRunSnapshot,
  workRuns,
  type TurnToolEvent,
  type TurnWorkReport,
} from '@/features/work-run';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import { cn } from '@/shared/lib/cn';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { Button, FeatureStage, PageHeaderBar, useToast, WaitStage } from '@/shared/ui';
import { PAGE_FRAME, PAGE_LEDE, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';
import { useChatWidth } from '@/widgets/acp-chat-panel';

import { buildAnswerRequest } from '../lib/answer-request';
import { buildSettleRequest } from '../lib/settle-request';
import { conceptLabels, labelOf } from '../model/concept-labels';
import { questionsChecklist } from '../model/questions-checklist';
import { rowsSetAside, setRowsAside } from '../model/set-aside-rows';
import { reservedDocuments, settleBatch, statementKey } from '../model/settle-batch';
import { sentRowsUnchanged, turnDifference, type TurnDifference } from '../model/turn-difference';
import { arrivalFigure, figureCounts, figureGroups, unknownKey, type UnknownFigure } from '../model/unknown-figures';
import { unknownsListIndex } from '../model/unknowns-list-index';
import { useRecordedUnknowns } from '../model/use-recorded-unknowns';
import { useUnknownsAgent, type UnknownsRequestKind } from '../model/use-unknowns-agent';
import { UnknownDetail } from './UnknownDetail';
import { UnknownsAgentDock } from './UnknownsAgentDock';
import { UnknownsBand } from './UnknownsBand';
import { UnknownsList } from './UnknownsList';

const FIGURE_LABEL = { unread: 'figureUnread', needsRun: 'figureNeedsRun', forYou: 'figureForYou' } as const;

/** The destination's mark on the open-a-folder and empty stages. */
function UnknownsArtwork() {
  return (
    <div className="flex aspect-[2/1] items-center justify-center text-[color:var(--color-text-tertiary)]">
      <CircleHelp size={96} strokeWidth={1.25} aria-hidden />
    </div>
  );
}

/** Today in the person's own calendar, as the requests write it. */
function todayStamp(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function turnToolEvents(completion: AcpTurnCompletion): TurnToolEvent[] {
  const tools: TurnToolEvent[] = [];
  for (const event of completion.events) {
    if (event.kind === 'tool') tools.push({ id: event.id, toolKind: event.toolKind, status: event.status, title: event.title, rawInput: event.rawInput });
  }
  return tools;
}

/** A request from its press until its turn starts or the session does not start it. */
interface StartingRequest {
  rootPath: string;
  kind: UnknownsRequestKind;
  text: string;
  /** The settle batch; empty for an answer. */
  sent: RecordedUnknown[];
  /** The answered row's key, whose typed answer stays in its field until the turn starts. */
  answerKey: string | null;
}

/** What the folder's concept documents record as unknown, and the agent turns that settle it. */
export function UnknownsPage() {
  const t = useTranslations('unknowns');
  const tSwitch = useTranslations('vaultSwitch');
  const tChat = useTranslations('acpChat');
  const tConnect = useTranslations('agentConnect');
  const locale = useLocale();
  const toast = useToast();
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status', 'manifest');
  const folder = useVaultSessionIdentityScope();
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  // A folder switching for another: the first opening keeps the open-a-folder stage, its button busy.
  const vaultLoading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  // Read once the folder's own manifest stands, so a switch reads the new folder once, not twice.
  const { answer, failed, failedReason, readNow } = useRecordedUnknowns(mode === 'local' && !vaultLoading ? rootPath : null, vault.manifest);
  const rows = useMemo(() => answer?.rows ?? [], [answer]);
  const labels = useMemo(() => conceptLabels(vault.manifest?.docs ?? [], locale), [vault.manifest, locale]);
  const counts = useMemo(() => figureCounts(rows), [rows]);

  // The figure follows the arrival rule until the person picks one, per folder.
  const [picked, setPicked] = useState<{ rootPath: string | null; figure: UnknownFigure } | null>(null);
  const figure = picked && picked.rootPath === rootPath ? picked.figure : arrivalFigure(rows);
  const groups = useMemo(() => figureGroups(rows, figure), [rows, figure]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const listIndex = useMemo(() => unknownsListIndex(groups), [groups]);
  const currentKey = selectedKey !== null && listIndex.position.has(selectedKey) ? selectedKey : listIndex.keys[0] ?? null;
  const selected = useMemo(() => rows.find((row) => unknownKey(row) === currentKey) ?? null, [rows, currentKey]);
  const reserved = useMemo(() => reservedDocuments(rows), [rows]);
  // The set is held for the app session; the page renders again when a turn adds to it.
  const [, noteRowsSetAside] = useReducer((count: number) => count + 1, 0);
  const setAside = rowsSetAside(rootPath);
  const batch = useMemo(
    () => settleBatch(rows, selected?.state === 'unread' ? selected.slug : null, setAside),
    [rows, selected, setAside],
  );

  const agent = useUnknownsAgent(rootPath);
  const chatWidth = useChatWidth();
  const owner = `unknowns:${rootPath ?? ''}:${agent.runtime?.id ?? ''}`;
  useTurnStage(owner, agent.open);
  const snapshot = useWorkRunSnapshot();
  // One writer per folder: any turn of it, whichever screen started it, blocks both actions here.
  const folderTurnActive = useActiveTurn(folder) !== null;
  // The folder a turn this dock started runs in; a turn of another folder never blocks this one.
  const [turnRootPath, setTurnRootPath] = useState<string | null>(null);
  const [starting, setStarting] = useState<StartingRequest | null>(null);
  const startingHere = starting !== null && starting.rootPath === rootPath ? starting : null;
  const running = (rootPath !== null && turnRootPath === rootPath) || folderTurnActive || startingHere !== null;

  // An Unknowns turn's card opens this screen; its conversation stands in the dock.
  const { setOpen: setDockOpen } = agent;
  useEffect(() => {
    const door = snapshot.turnDoor;
    const entry = door ? snapshot.runs.get(`turn:${door.turnId}`) : null;
    if (!door || entry?.kind !== 'turn' || turnScreen(entry.run) !== 'unknowns' || entry.run.folder !== folder) return;
    workRuns.takeTurnDoor(door.turnId);
    setDockOpen(true);
  }, [folder, setDockOpen, snapshot]);

  const [difference, setDifference] = useState<{ rootPath: string | null; value: TurnDifference } | null>(null);
  const shownDifference = difference && difference.rootPath === rootPath ? difference.value : null;
  const [sentKeys, setSentKeys] = useState<readonly string[]>([]);
  const [answerDraft, setAnswerDraft] = useState<{ key: string; text: string } | null>(null);
  const startingRef = useRef(starting);
  const rowsRef = useRef(rows);
  const openRootRef = useRef(rootPath);
  useEffect(() => {
    startingRef.current = starting;
    rowsRef.current = rows;
    openRootRef.current = rootPath;
  }, [rootPath, rows, starting]);

  const startRequest = (request: Omit<StartingRequest, 'rootPath'>, keys: readonly string[]) => {
    if (!rootPath) return;
    const next = { ...request, rootPath };
    // The ref too: a session already ready starts the turn before the next render.
    startingRef.current = next;
    setStarting(next);
    setSentKeys(keys);
    agent.start(request.kind, request.text);
  };
  const startSettle = () => {
    if (!rootPath || batch.length === 0 || blockedReason) return;
    const text = buildSettleRequest({ rows: batch, vaultRoot: rootPath, today: todayStamp(), locale });
    startRequest({ kind: 'settle', text, sent: batch, answerKey: null }, batch.map(unknownKey));
  };
  const startAnswer = (row: RecordedUnknown, typed: string) => {
    if (!rootPath || blockedReason) return;
    const text = buildAnswerRequest({ slug: row.slug, question: row.statement, answer: typed, today: todayStamp(), vaultRoot: rootPath, locale });
    startRequest({ kind: 'answer', text, sent: [], answerKey: unknownKey(row) }, [unknownKey(row)]);
  };
  // A request the session did not start, or one the person closed the dock on, gives the field back.
  const { withdraw } = agent;
  const openingNonce = agent.openingRequest?.nonce ?? null;
  const giveBackRequest = useCallback((nonce: number) => {
    if (nonce !== openingNonce || startingRef.current === null) return;
    startingRef.current = null;
    setStarting(null);
    withdraw(nonce);
  }, [openingNonce, withdraw]);
  const closeDock = () => {
    if (openingNonce !== null) giveBackRequest(openingNonce);
    agent.setOpen(false);
  };

  const handleTurnStarted = useCallback((start: AcpTurnStart) => {
    const pending = startingRef.current?.text === start.text ? startingRef.current : null;
    if (pending) {
      startingRef.current = null;
      setStarting(null);
      if (pending.answerKey !== null) setAnswerDraft((draft) => (draft?.key === pending.answerKey ? null : draft));
    }
    const before = rowsRef.current;
    const startedIn = start.vaultRoot;
    setTurnRootPath(startedIn);
    setDifference(null);
    const turnId = pending && startedIn
      ? workRuns.beginTurn({
          folder,
          folderName: vault.handle?.name ?? '',
          owner,
          runtimeId: start.runtimeId,
          agent: agent.runtime?.label ?? '',
          door: pending.kind,
          request: '',
          startedAt: Date.now(),
        })
      : null;
    return async (completion: AcpTurnCompletion) => {
      if (turnId !== null && startedIn) {
        workRuns.finishTurn(turnId, { outcome: completion.outcome, events: turnToolEvents(completion), vaultRoot: startedIn }, Date.now());
      }
      setTurnRootPath((current) => (current === startedIn ? null : current));
      // A turn that ends after the folder was switched says nothing about the folder now open.
      if (!startedIn || openRootRef.current !== startedIn) return;
      const after = await readNow();
      if (pending?.kind !== 'settle' || !after || openRootRef.current !== startedIn) return;
      setDifference({ rootPath: startedIn, value: turnDifference(pending.sent, before, after.rows) });
      setRowsAside(startedIn, sentRowsUnchanged(pending.sent, after.rows).map(statementKey));
      noteRowsSetAside();
    };
  }, [agent.runtime?.label, folder, owner, readNow, vault.handle?.name]);

  const observeWork = useCallback((work: TurnWorkReport | null) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null) workRuns.observeTurnWork(turnId, work, Date.now());
  }, [owner]);
  const observeTool = useCallback((event: Extract<AcpEvent, { kind: 'tool' }>) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null && rootPath) workRuns.observeTurnTool(turnId, event, rootPath);
  }, [owner, rootPath]);

  const copyQuestions = async () => {
    const text = questionsChecklist(rows, (slug) => labelOf(labels, slug).title, t('raised'));
    if (await copyText(text)) toast.show(tChat('codeCopied'), 'info');
  };

  const dockReady = agent.route === 'agent' && Boolean(agent.runtime && rootPath);
  const blockedReason = running ? t('turnRunning') : dockReady ? null : tConnect('title');
  const dockCoversPage = useViewportBelow(1280) && dockReady && agent.open;
  const knownSlugs = useMemo(() => new Set(labels.keys()), [labels]);

  const state = vaultLoading
    ? 'loading'
    : mode === 'no-folder'
      ? 'no-folder'
      : failed
        ? 'failed'
        : answer === null
          ? 'reading'
          : rows.length === 0
            ? 'empty'
            : 'rows';
  const hasRows = state === 'rows';

  const showSettle = batch.length > 0 || blockedReason !== null;
  return (
    <div className="atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]">
      <main
        id="main"
        tabIndex={-1}
        inert={dockCoversPage}
        data-testid="unknowns"
        data-unknowns-state={state}
        data-unknowns-figure={hasRows ? figure : undefined}
        className="flex min-h-full min-w-0 flex-1 flex-col self-start text-[color:var(--color-text-primary)]"
      >
        <PageHeaderBar
          frame="page"
          title={t('title')}
          actions={hasRows ? (
            <>
              {/* With nothing left to read, settling has no work, so the questions to ask lead instead. */}
              <Button variant={showSettle ? 'outline' : 'primary'} size="sm" data-testid="unknowns-copy-questions" disabled={counts.forYou === 0} onClick={() => void copyQuestions()} className="atlas-touch-floor">
                {t('copyQuestions')}
              </Button>
              {showSettle ? (
                <Button
                  size="sm"
                  data-testid="unknowns-settle"
                  disabled={blockedReason !== null || batch.length === 0}
                  aria-describedby={blockedReason ? 'unknowns-settle-blocked' : undefined}
                  onClick={startSettle}
                  className="atlas-touch-floor"
                >
                  {t('settle')}
                </Button>
              ) : null}
            </>
          ) : null}
        />
        <div className={cn(PAGE_FRAME, !hasRows && PAGE_STAGE_FILL)}>
          {state === 'loading' || state === 'reading' ? (
            <WaitStage
              mark="reading"
              delayed
              data-testid="unknowns-loading"
              className={PAGE_WAIT_LIFT}
              title={vault.handle?.name ? tSwitch('openingNamed', { name: vault.handle.name }) : tSwitch('openingUnnamed')}
            />
          ) : state === 'no-folder' ? (
            <FeatureStage
              data-testid="unknowns-no-folder"
              art={() => <UnknownsArtwork />}
              title={t('lede')}
              action={<OpenVaultCta testId="unknowns-open-vault" className="atlas-touch-floor atlas-touch-floor-wide" />}
            />
          ) : state === 'failed' ? (
            <FeatureStage
              data-testid="unknowns-failed"
              art={() => <UnknownsArtwork />}
              title={t('readFailed')}
              body={failedReason ?? undefined}
              action={(
                <Button size="sm" data-testid="unknowns-read-again" onClick={() => void readNow()} className="atlas-touch-floor">
                  {t('readAgain')}
                </Button>
              )}
            />
          ) : state === 'empty' ? (
            <>
              <p className={`max-w-prose ${PAGE_LEDE}`}>{t('lede')}</p>
              <FeatureStage
                data-testid="unknowns-empty"
                art={() => <UnknownsArtwork />}
                title={t('empty')}
                body={t('emptyWhy')}
              />
            </>
          ) : (
            <div className="@container/unknowns flex min-w-0 flex-col gap-6">
              <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-2">
                <p className={`max-w-prose ${PAGE_LEDE}`}>{t('lede')}</p>
                <div data-testid="unknowns-settle-note" className="flex max-w-[28rem] flex-col gap-1 text-label text-[color:var(--color-text-tertiary)]">
                  {blockedReason ? (
                    <p id="unknowns-settle-blocked">{blockedReason}</p>
                  ) : batch.length > 0 ? (
                    <p data-testid="unknowns-settle-scope">{t('settleScope', { count: batch.length })}</p>
                  ) : null}
                  <p>{t('transfer')}</p>
                </div>
              </div>
              <UnknownsBand counts={counts} selected={figure} onSelect={(next) => setPicked({ rootPath, figure: next })} running={running} />
              {shownDifference ? (
                <p data-testid="unknowns-after-turn" role="status" className="text-body text-[color:var(--color-text-secondary)]">
                  {t('afterTurn', { ...shownDifference })}
                </p>
              ) : null}
              {answer && answer.documentsUnreadable > 0 ? (
                <p data-testid="unknowns-unreadable" className="text-label text-[color:var(--color-text-tertiary)]">
                  {t('unreadable', { count: answer.documentsUnreadable })}
                </p>
              ) : null}
              <div className="grid min-w-0 gap-6 @[44rem]/unknowns:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
                <UnknownsList
                  groups={groups}
                  index={listIndex}
                  labels={labels}
                  label={t(FIGURE_LABEL[figure])}
                  selectedKey={currentKey}
                  onSelect={setSelectedKey}
                />
                <div className="min-w-0 @[44rem]/unknowns:sticky @[44rem]/unknowns:top-19 @[44rem]/unknowns:max-h-[calc(100dvh-6rem)] @[44rem]/unknowns:self-start @[44rem]/unknowns:overflow-y-auto">
                  {selected ? (
                    <UnknownDetail
                      row={selected}
                      reserved={reserved.has(selected.slug)}
                      labels={labels}
                      answer={answerDraft?.key === currentKey ? answerDraft.text : ''}
                      onAnswerChange={(text) => setAnswerDraft({ key: unknownKey(selected), text })}
                      answerBlockedReason={blockedReason}
                      onAnswer={(typed) => startAnswer(selected, typed)}
                    />
                  ) : null}
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
      {dockReady && agent.runtime && rootPath ? (
        <UnknownsAgentDock
          open={agent.open}
          runtime={agent.runtime}
          runtimes={agent.runtimes}
          onRuntimeChange={agent.setRuntimeId}
          vaultRoot={rootPath}
          mcpServers={agent.mcpServers}
          openingRequest={agent.openingRequest}
          batchKeys={sentKeys}
          knownSlugs={knownSlugs}
          onClose={closeDock}
          onTurnStarted={handleTurnStarted}
          onOpeningRequestUnsent={giveBackRequest}
          onTurnWorkChange={observeWork}
          onTerminalToolObservation={observeTool}
          chatWidth={chatWidth}
        />
      ) : null}
    </div>
  );
}
