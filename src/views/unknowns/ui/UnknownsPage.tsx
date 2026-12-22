import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { CircleHelp, RefreshCw } from 'lucide-react';
import { useNavigate } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';

import type { AcpEvent, AcpTurnCompletion, AcpTurnStart } from '@/features/acp-session';
import { ontologyOfManifest, useDataSourceMode, useLocalVaultActions, useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useOpenWhereWaiting } from '@/features/agent-attention';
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
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import { cn } from '@/shared/lib/cn';
import type { ReviewSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { buttonVariants, FeatureStage, PageHeaderBar, useToast, WaitStage } from '@/shared/ui';
import { ReadFailedStage } from '@/shared/ui/status/read-failed-stage';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { AGENTS_CHAT_ADDRESS, DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { Link } from '@/shared/ui/routing/link';
import { PAGE_FRAME, PAGE_LEDE, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';
import { useChatWidth } from '@/widgets/acp-chat-panel';

import { buildAnswerRequest, type AnswerSubject } from '../lib/answer-request';
import { buildSettleRequest } from '../lib/settle-request';
import { answerDraftKey, useAnswerDrafts } from '../model/answer-drafts';
import { binFirstRows, type BinFirstRow } from '../model/bin-first-rows';
import { conceptDomains, type DomainEntry } from '../model/concept-domains';
import { conceptLabels, labelOf } from '../model/concept-labels';
import { conceptSiblings } from '../model/concept-summary';
import { questionsChecklist } from '../model/questions-checklist';
import { rowsSetAside, setRowsAside } from '../model/set-aside-rows';
import { reservedDocuments, settleBatch, statementKey } from '../model/settle-batch';
import { settleProgress } from '../model/settle-progress';
import { sentRowsUnchanged, turnDifference, type TurnDifference } from '../model/turn-difference';
import { arrivalFigure, figureCounts, figureOf, listBlocks, unknownKey, type UnknownFigure } from '../model/unknown-figures';
import { unknownsField } from '../model/unknowns-field';
import { unknownsListIndex } from '../model/unknowns-list-index';
import { useExampleUnknowns } from '../model/example/use-example-unknowns';
import { useLineArrival } from '../model/use-line-arrival';
import { useRecordedUnknowns } from '../model/use-recorded-unknowns';
import { useUnknownsAgent, type UnknownsRequestKind } from '../model/use-unknowns-agent';
import { UnknownDetail, type UnreadPlace } from './UnknownDetail';
import { UnknownsAgentDock } from './UnknownsAgentDock';
import { dotCounts, type FieldDots } from '../model/field-dots';
import { sectionHeadingId, UnknownsList } from './UnknownsList';
import type { BinItem } from './OutcomeBin';
import { UnknownsPipeline } from './UnknownsPipeline';
import styles from './unknowns-pipeline.module.css';


const FIGURE_LABEL = { unread: 'figureUnread', needsRun: 'figureNeedsRun', forYou: 'figureForYou' } as const;

/** The destination's mark on the open-a-folder and empty stages. */
function UnknownsArtwork() {
  return (
    <div className="flex aspect-[2/1] items-center justify-center text-[color:var(--color-text-tertiary)]">
      <CircleHelp size={96} strokeWidth={1.25} aria-hidden />
    </div>
  );
}

/** What a concept document writes for a line to arrive here: its heading and one item, as code. */
function UncertaintySample({ line }: { line: string }) {
  return (
    <pre data-testid="unknowns-empty-sample" className="overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-4 py-3 text-left font-mono text-label leading-label whitespace-pre-wrap text-[color:var(--color-text-secondary)]">
      <span className="text-[color:var(--color-text-primary)]">## Uncertainty</span>
      {'\n\n'}
      <span className="text-[color:var(--color-text-tertiary)]">- </span>
      <span className="font-sans">{line}</span>
    </pre>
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
  /** The answered row, whose typed answer stays in its field until the turn starts. */
  answered: RecordedUnknown | null;
}

/**
 * Review's title and tabs, which this tab draws in its own title bar. `hidden` keeps the tab mounted
 * while another Review tab shows, so a running check keeps its progress and a typed answer survives.
 */
interface UnknownsTabFrame {
  title: string;
  tabs: ReactNode;
  hidden: boolean;
}

/**
 * Review's Unverified tab: what the folder's concept documents mark as not verified, and the agent
 * turns that settle it. `search.line` names the item an arrival selects (a For you question row).
 */
export function UnknownsPage({ frame, search = {} }: { frame: UnknownsTabFrame; search?: Pick<ReviewSearch, 'line'> }) {
  const t = useTranslations('unknowns');
  const tSwitch = useTranslations('vaultSwitch');
  const tConnect = useTranslations('agentConnect');
  const tExample = useTranslations('firstRun.example');
  const locale = useLocale();
  const toast = useToast();
  const navigate = useNavigate({ from: '/$locale' });
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status', 'manifest', 'example', 'fileHandles');
  const { open: openFolder } = useLocalVaultActions();
  const folder = useVaultSessionIdentityScope();
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  // A folder switching for another: the first opening keeps the open-a-folder stage, its button busy.
  const vaultLoading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  // One writer per folder: any turn of it, whichever screen started it, blocks both actions here.
  const activeTurn = useActiveTurn(folder);
  // Behind another Review tab the folder is read again only while a turn runs, whose progress needs it.
  const reading = !frame.hidden || activeTurn !== null;
  // Read once the folder's own manifest stands, so a switch reads the new folder once, not twice.
  const recorded = useRecordedUnknowns(mode === 'local' && !vaultLoading ? rootPath : null, vault.manifest, reading);
  // The example has no folder for the native reader: its rows come from its bundled documents.
  const exampleAnswer = useExampleUnknowns(vault.example ? vault.fileHandles : null, reading);
  const answer = vault.example ? exampleAnswer : recorded.answer;
  const failed = !vault.example && recorded.failed;
  const { readNow } = recorded;
  const rows = useMemo(() => answer?.rows ?? [], [answer]);
  const labels = useMemo(() => conceptLabels(vault.manifest?.docs ?? [], locale), [vault.manifest, locale]);
  const counts = useMemo(() => figureCounts(rows), [rows]);

  const blocks = useMemo(() => listBlocks(rows), [rows]);
  const listIndex = useMemo(() => unknownsListIndex(blocks), [blocks]);
  // The selection follows the arrival rule until the person picks a row: For you's first, else Not read yet's.
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // The row Needs input sent the person to answer.
  const [arrivedKey, setArrivedKey] = useState<string | null>(null);
  const arrival = arrivalFigure(rows);
  const arrivalKey = useMemo(() => {
    const first = blocks.find((block) => block.figure === arrival);
    return first ? unknownKey(first.rows[0]!) : null;
  }, [arrival, blocks]);
  const currentKey = selectedKey !== null && listIndex.position.has(selectedKey) ? selectedKey : arrivalKey ?? listIndex.keys[0] ?? null;
  const selected = useMemo(() => rows.find((row) => unknownKey(row) === currentKey) ?? null, [rows, currentKey]);
  // A step with no rows can still be picked, to read why it is empty; picking a row ends it.
  const [emptyPick, setEmptyPick] = useState<{ rootPath: string | null; figure: UnknownFigure } | null>(null);
  const shownEmptyPick = emptyPick && emptyPick.rootPath === rootPath && counts[emptyPick.figure] === 0 ? emptyPick.figure : null;
  const figure: UnknownFigure = shownEmptyPick ?? (selected ? figureOf(selected.state) : arrival);
  const domains = useMemo(
    () => conceptDomains(vault.manifest ? ontologyOfManifest(vault.manifest) : { nodes: [], edges: [] }),
    [vault.manifest],
  );
  const field = useMemo(() => unknownsField(rows, domains), [rows, domains]);
  const domainTitle = useCallback(
    (domain: DomainEntry) => (domain.slug ? labelOf(labels, domain.slug).title : domain.title),
    [labels],
  );
  const domainTitleOf = useCallback((slug: string) => {
    const domain = domains.domainOf.get(slug);
    return domain ? domainTitle(domain) : null;
  }, [domains, domainTitle]);
  const conceptTitle = useCallback((slug: string) => labelOf(labels, slug).title, [labels]);
  // Each step's last selected row, so going back to a step returns to where the person was.
  const lastKeyRef = useRef(new Map<UnknownFigure, string>());
  useEffect(() => {
    if (selected && currentKey) lastKeyRef.current.set(figureOf(selected.state), currentKey);
  }, [currentKey, selected]);
  const selectKey = (key: string) => {
    setEmptyPick(null);
    setSelectedKey(key);
  };
  const pickFigure = useCallback((next: UnknownFigure) => {
    const remembered = lastKeyRef.current.get(next);
    const first = blocks.find((block) => block.figure === next);
    const key = remembered && listIndex.position.has(remembered) ? remembered : first ? unknownKey(first.rows[0]!) : null;
    if (key === null) {
      setEmptyPick({ rootPath, figure: next });
      return;
    }
    setEmptyPick(null);
    setSelectedKey(key);
    document.getElementById(sectionHeadingId(next))?.scrollIntoView({ block: 'nearest' });
  }, [blocks, listIndex, rootPath]);
  const pickConcept = useCallback((slug: string) => {
    const first = rows.find((row) => row.slug === slug && row.state === 'unread');
    if (!first) return;
    setEmptyPick(null);
    setSelectedKey(unknownKey(first));
  }, [rows]);
  const replaceSearch = useReplaceSearch<ReviewSearch>();
  const holdsLine = useCallback((key: string) => listIndex.position.has(key), [listIndex]);
  const selectArrivingLine = useCallback((key: string) => {
    setEmptyPick(null);
    setSelectedKey(key);
    setArrivedKey(key);
  }, []);
  const dropLine = useCallback(() => replaceSearch((previous) => ({ ...previous, line: undefined })), [replaceSearch]);
  useLineArrival({
    line: search.line,
    read: answer !== null || failed,
    folder: rootPath ?? '',
    holds: holdsLine,
    select: selectArrivingLine,
    drop: dropLine,
  });
  const reserved = useMemo(() => reservedDocuments(rows), [rows]);
  // The set is held for the app session; the page renders again when a turn adds to it.
  const [, noteRowsSetAside] = useReducer((count: number) => count + 1, 0);
  const setAside = rowsSetAside(rootPath);
  const batch = useMemo(
    () => settleBatch(rows, selected?.state === 'unread' ? selected.slug : null, setAside),
    [rows, selected, setAside],
  );

  const agent = useUnknownsAgent(rootPath);
  useOpenWhereWaiting(agent.runtime ? rootPath : null, DESTINATION_ADDRESS.unverified, () => agent.setOpen(true));
  const chatWidth = useChatWidth();
  const owner = `unknowns:${rootPath ?? ''}:${agent.runtime?.id ?? ''}`;
  // Behind another tab the dock is out of sight: the turn's card takes the notice seat instead.
  useTurnStage(owner, agent.open && !frame.hidden);
  const snapshot = useWorkRunSnapshot();
  const folderTurnActive = activeTurn !== null;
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
    if (!door || entry?.kind !== 'turn' || turnScreen(entry.run) !== 'unverified' || entry.run.folder !== folder) return;
    workRuns.takeTurnDoor(door.turnId);
    setDockOpen(true);
  }, [folder, setDockOpen, snapshot]);

  const [difference, setDifference] = useState<{ rootPath: string | null; value: TurnDifference } | null>(null);
  const shownDifference = difference && difference.rootPath === rootPath ? difference.value : null;
  // What the last answer or result turn left of its line, said in the For you step.
  const [answerOutcome, setAnswerOutcome] = useState<{ rootPath: string | null; slug: string; recorded: boolean } | null>(null);
  const shownAnswerOutcome = answerOutcome && answerOutcome.rootPath === rootPath
    ? t(answerOutcome.recorded ? 'recorded' : 'recordedOpen', { concept: labelOf(labels, answerOutcome.slug).title })
    : null;
  const [sentKeys, setSentKeys] = useState<readonly string[]>([]);
  // The lines of the settle turn this page started, until it ends: the node counts them as reached.
  const [inFlight, setInFlight] = useState<{ rootPath: string; rows: readonly RecordedUnknown[] } | null>(null);
  // Each question keeps its own half-written answer, so starting a second one loses nothing of the first.
  // They stay when the person leaves this screen and comes back, so leaving never asks about them.
  const [answerDrafts, setAnswerDrafts] = useAnswerDrafts();
  const listScroll = useKeptScroll(rootPath && `${rootPath}:unknowns:list`);
  const detailScroll = useKeptScroll(rootPath && currentKey && `${rootPath}:unknowns:detail:${currentKey}`);
  const pageScroll = useKeptScroll(rootPath && `${rootPath}:unknowns`);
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
    setInFlight({ rootPath, rows: batch });
    startRequest({ kind: 'settle', text, sent: batch, answered: null }, batch.map(unknownKey));
  };
  const startAnswer = (row: RecordedUnknown, typed: string, subject: AnswerSubject, today: string) => {
    if (!rootPath || blockedReason) return;
    const text = buildAnswerRequest({ slug: row.slug, question: row.statement, subject, answer: typed, today, vaultRoot: rootPath, locale });
    startRequest({ kind: 'answer', text, sent: [], answered: row }, [unknownKey(row)]);
  };
  // A request the session did not start, or one the person closed the dock on, gives the field back.
  const { withdraw } = agent;
  const openingNonce = agent.openingRequest?.nonce ?? null;
  const giveBackRequest = useCallback((nonce: number) => {
    if (nonce !== openingNonce || startingRef.current === null) return;
    startingRef.current = null;
    setStarting(null);
    setInFlight(null);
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
      const answeredKey = pending.answered ? answerDraftKey(pending.rootPath, pending.answered) : null;
      if (answeredKey !== null) setAnswerDrafts(({ [answeredKey]: _sent, ...others }) => others);
    }
    const before = rowsRef.current;
    const startedIn = start.vaultRoot;
    setTurnRootPath(startedIn);
    setDifference(null);
    setAnswerOutcome(null);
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
      setInFlight((current) => (current?.rootPath === startedIn ? null : current));
      // A turn that ends after the folder was switched says nothing about the folder now open.
      if (!startedIn || openRootRef.current !== startedIn) return;
      const after = await readNow();
      if (!pending || !after || openRootRef.current !== startedIn) return;
      if (pending.answered) {
        const asked = statementKey(pending.answered);
        const recorded = !after.rows.some((row) => statementKey(row) === asked);
        setAnswerOutcome({ rootPath: startedIn, slug: pending.answered.slug, recorded });
        return;
      }
      setDifference({ rootPath: startedIn, value: turnDifference(pending.sent, before, after.rows) });
      setRowsAside(startedIn, sentRowsUnchanged(pending.sent, after.rows).map(statementKey));
      noteRowsSetAside();
    };
  }, [agent.runtime?.label, folder, owner, readNow, setAnswerDrafts, vault.handle?.name]);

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
    if (await copyText(text)) toast.show(t('copied', { count: counts.forYou }), 'info');
  };

  const dockReady = agent.route === 'agent' && Boolean(agent.runtime && rootPath);
  const blockedReason = vault.example ? t('exampleReadOnly') : running ? t('turnRunning') : dockReady ? null : t('answerNeedsAgent');
  const connectAgent = vault.example || running || dockReady ? null : { label: t('settleNeedsAgent'), onPress: () => void navigate(AGENTS_CHAT_ADDRESS) };
  const answerElsewhere = vault.example ? { label: tExample('openMine'), onPress: () => void openFolder() } : null;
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

  const batchKeys = useMemo(() => new Set(batch.map(unknownKey)), [batch]);
  const unreadPlace: UnreadPlace | null = selected?.state !== 'unread'
    ? null
    : reserved.has(selected.slug)
      ? { kind: 'reserved' }
      : setAside.has(statementKey(selected))
        ? { kind: 'setAside' }
        : batchKeys.has(unknownKey(selected))
          ? { kind: 'batch', batch }
          : { kind: 'later', rank: batch.length + 1 };
  const siblings = useMemo(() => (selected ? conceptSiblings(rows, selected) : []), [rows, selected]);
  const selectRow = (row: RecordedUnknown) => selectKey(unknownKey(row));

  const shownInFlight = inFlight && inFlight.rootPath === rootPath && running ? inFlight.rows : null;
  const inFlightKeys = useMemo(() => new Set((shownInFlight ?? []).map(unknownKey)), [shownInFlight]);
  const progress = shownInFlight
    ? { done: settleProgress(shownInFlight, activeTurn?.written ?? []), total: shownInFlight.length, concepts: new Set(shownInFlight.map((row) => row.slug)).size }
    : null;
  const freshKeys = useMemo(() => new Set((shownDifference?.fresh ?? []).map(statementKey)), [shownDifference]);
  const binRows = useMemo(() => binFirstRows(blocks, freshKeys), [blocks, freshKeys]);
  const binItem = (first: BinFirstRow | null): BinItem | null =>
    first
      ? {
          concept: labelOf(labels, first.row.slug).title,
          statement: first.row.state === 'raised' ? t('reservedDocument') : first.row.statement,
          fresh: first.fresh,
        }
      : null;
  const batchShown = !shownDifference && !shownInFlight;
  const dots = useMemo<FieldDots>(
    () => ({ batch: batchShown ? batchKeys : null, flying: inFlightKeys, aside: setAside }),
    [batchShown, batchKeys, inFlightKeys, setAside],
  );
  const keyCounts = useMemo(() => dotCounts(rows, dots), [rows, dots]);
  const unreadable = answer && answer.documentsUnreadable > 0 ? (
    <p data-testid="unknowns-unreadable" className="flex items-center gap-1.5 text-label leading-label whitespace-nowrap text-[color:var(--color-text-tertiary)]">
      <span aria-hidden className="size-1.5 rounded-full bg-[color:var(--color-status-warning)]" />
      {t('unreadable', { count: answer.documentsUnreadable })}
    </p>
  ) : null;
  const showsPipeline = hasRows;

  return (
    <div ref={pageScroll} hidden={frame.hidden} className="atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]">
      <main
        id={frame.hidden ? undefined : 'main'}
        tabIndex={-1}
        inert={dockCoversPage}
        data-testid="unknowns"
        data-unknowns-state={state}
        data-unknowns-figure={hasRows ? figure : undefined}
        className={cn(
          'flex min-h-full min-w-0 flex-1 flex-col self-start text-[color:var(--color-text-primary)]',
          // With rows the page is one window: the list and the detail scroll inside it.
          hasRows && 'h-full self-stretch',
        )}
      >
        <PageHeaderBar
          frame="page"
          title={frame.title}
          tabs={frame.tabs}
          meta={hasRows ? (
            <span data-testid="unknowns-total" className="text-body leading-body text-[color:var(--color-text-tertiary)]">
              {t('lineCount', { rows: rows.length, concepts: new Set(rows.map((row) => row.slug)).size })}
            </span>
          ) : null}
          actions={hasRows || state === 'empty' ? unreadable : null}
        />
        <div
          role="tabpanel"
          id="changes-tabpanel-unverified"
          aria-labelledby="changes-tab-unverified"
          className={cn(PAGE_FRAME, !showsPipeline && PAGE_STAGE_FILL, hasRows && 'flex min-h-0 flex-1 flex-col pt-0 md:pt-0')}
        >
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
              title={t('noFolder')}
              action={<OpenVaultCta testId="unknowns-open-vault" />}
            />
          ) : state === 'failed' ? (
            <ReadFailedStage
              data-testid="unknowns-failed"
              title={t('readFailed')}
              body={t('readFailedBody')}
              action={{ label: t('readAgain'), onClick: () => void readNow(), icon: <RefreshCw size={ICON_SIZE.md} aria-hidden />, testId: 'unknowns-read-again' }}
            />
          ) : state === 'empty' ? (
            <FeatureStage
              data-testid="unknowns-empty"
              art={() => <UncertaintySample line={t('emptySample')} />}
              artWidth="wide"
              title={t('empty')}
              body={t('emptyWhy')}
              action={(
                <Link {...DESTINATION_ADDRESS.map} data-testid="unknowns-open-map" className={buttonVariants({ variant: 'primary' })}>
                  {t('emptyOpenMap')}
                </Link>
              )}
            />
          ) : (
            <>
            <p data-testid="unknowns-lead" className={cn('max-w-[var(--measure-doc-column)] shrink-0 pt-5 pb-4', PAGE_LEDE)}>{t('lead')}</p>
            <div className={cn(styles.page, 'min-h-0 flex-1')}>
              <UnknownsPipeline
                field={{
                  rows: field,
                  selectedSlug: selected?.state === 'unread' ? selected.slug : null,
                  dots,
                  keyCounts,
                  domainTitle,
                  conceptTitle,
                  onPickConcept: pickConcept,
                }}
                agentLabel={agent.runtime?.label ?? ''}
                settle={{
                  unread: counts.unread,
                  batch,
                  blockedReason: progress ? null : blockedReason,
                  connect: progress ? null : connectAgent,
                  onSettle: startSettle,
                  progress,
                  onStop: activeTurn ? () => workRuns.stopRun(`turn:${activeTurn.id}`) : null,
                  lastTurn: shownDifference,
                }}
                figure={figure}
                onPickFigure={pickFigure}
                counts={counts}
                firstItems={{ forYou: binItem(binRows.forYou), needsRun: binItem(binRows.needsRun) }}
                copy={{ count: counts.forYou, onPress: () => void copyQuestions(), outcome: shownAnswerOutcome, label: t('copyQuestions', { count: counts.forYou }) }}
              />
              <div data-testid="unknowns-workspace" className={styles.work}>
                <div ref={listScroll} className={cn(styles.list, 'atlas-scroll-quiet')}>
                  <UnknownsList
                    groups={blocks}
                    index={listIndex}
                    labels={labels}
                    domainOf={domainTitleOf}
                    label={t('title')}
                    selectedKey={currentKey}
                    onSelect={selectKey}
                  />
                </div>
                <div ref={detailScroll} className={cn(styles.detail, 'atlas-scroll-quiet')}>
                  {shownEmptyPick || !selected ? (
                    <p data-testid="unknowns-figure-empty" className="text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
                      {t('figureEmpty', { figure: t(FIGURE_LABEL[figure]) })}
                    </p>
                  ) : (
                    <UnknownDetail
                      row={selected}
                      reserved={reserved.has(selected.slug)}
                      fresh={freshKeys.has(statementKey(selected))}
                      labels={labels}
                      domainOf={domainTitleOf}
                      siblings={siblings}
                      unreadPlace={unreadPlace}
                      today={todayStamp()}
                      answer={answerDrafts[answerDraftKey(rootPath, selected)] ?? ''}
                      onAnswerChange={(text) => setAnswerDrafts((drafts) => ({ ...drafts, [answerDraftKey(rootPath, selected)]: text }))}
                      answerBlockedReason={blockedReason}
                      answerElsewhere={answerElsewhere}
                      answerUnblock={connectAgent ? { label: tConnect('title'), onPress: connectAgent.onPress } : null}
                      answerOnArrival={arrivedKey === currentKey}
                      onAnswer={(typed, subject, today) => startAnswer(selected, typed, subject, today)}
                      onSelectSibling={selectRow}
                    />
                  )}
                </div>
              </div>
            </div>
            </>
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
