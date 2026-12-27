import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { CircleHelp, RefreshCw } from 'lucide-react';
import { useNavigate } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';

import type { TalkEvent, TalkTurnCompletion, TalkTurnStart } from '@/features/agent-talk';
import { ontologyOfManifest, useDataSourceMode, useLocalVaultActions, useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useOpenWhereWaiting } from '@/shared/lib/agent-chat/open-where-waiting';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { answerDraftKey, useAnswerDrafts } from '@/features/question-answer';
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
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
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
import { PAGE_FRAME, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';
import { ConversationDoor, stopConversationTurn, turnDoing, unverifiedKeepKey, useChatWidth, useLendsItsDock } from '@/widgets/agent-talk-panel';

import { buildAnswerRequest, type AnswerSubject } from '../lib/answer-request';
import { buildSettleRequest } from '../lib/settle-request';
import { conceptDomains, type DomainEntry } from '../model/concept-domains';
import { conceptLabels, labelOf } from '../model/concept-labels';
import { conceptSiblings } from '../model/concept-summary';
import { askedBlocks, questionsChecklist } from '../model/questions-checklist';
import { rowsSetAside, setRowsAside } from '../model/set-aside-rows';
import { reservedDocuments, settleBatch, statementKey } from '../model/settle-batch';
import { settleProgress } from '../model/settle-progress';
import { sentRowsUnchanged, turnDifference } from '../model/turn-difference';
import { figureCounts, figureOf, listBlocks, unknownKey, type UnknownFigure } from '../model/unknown-figures';
import { unknownsListIndex } from '../model/unknowns-list-index';
import { unreadDomains, type UnreadDomain } from '../model/unread-domains';
import { useExampleUnknowns } from '../model/example/use-example-unknowns';
import { useLineArrival } from '../model/use-line-arrival';
import { useRecordedUnknowns } from '../model/use-recorded-unknowns';
import { useUnknownsAgent, type UnknownsRequestKind } from '../model/use-unknowns-agent';
import { UnknownDetail, type UnreadPlace } from './UnknownDetail';
import { FIGURE_LABEL } from './state-marks';
import { UnknownsAgentDock } from './UnknownsAgentDock';
import { sectionHeadingId, UnknownsList } from './UnknownsList';
import { UnknownsStrip } from './UnknownsStrip';
import styles from './unknowns-page.module.css';


/** What the person chose here: a row, or a figure that holds none, over the row it left. */
interface Choice {
  key: string | null;
  empty: UnknownFigure | null;
}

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

function turnToolEvents(completion: TalkTurnCompletion): TurnToolEvent[] {
  const tools: TurnToolEvent[] = [];
  for (const event of completion.events) {
    if (event.kind === 'tool') tools.push({ id: event.id, toolKind: event.toolKind, status: event.status, title: event.title, rawInput: event.rawInput });
  }
  return tools;
}

/**
 * Docks whose panel threw during a turn: its session then closes as if cancelled, which nobody asked
 * for. Kept outside the page, which may have been left and reopened while the turn ran.
 */
const brokenDocks = new Set<string>();

/** A request from its press until its turn starts or the session does not start it. */
interface StartingRequest {
  rootPath: string;
  kind: UnknownsRequestKind;
  text: string;
  /** The settle batch; empty for an answer. */
  sent: readonly RecordedUnknown[];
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
  const reserved = useMemo(() => reservedDocuments(rows), [rows]);

  const domains = useMemo(
    () => conceptDomains(vault.manifest ? ontologyOfManifest(vault.manifest) : { nodes: [], edges: [] }),
    [vault.manifest],
  );
  const unread = useMemo(() => unreadDomains(rows, domains), [rows, domains]);
  // The list's order, which the next check reads too: what no one has checked stands by domain, as in the menu.
  const ordered = useMemo(
    () => [...rows.filter((row) => row.state !== 'unread'), ...unread.flatMap((group) => group.rows)],
    [rows, unread],
  );
  const blocks = useMemo(() => listBlocks(ordered), [ordered]);
  const listIndex = useMemo(() => unknownsListIndex(blocks), [blocks]);
  // Kept while the app runs, so leaving for the map or a document comes back to the same question;
  // the list's first row stands until the person picks, and again once the row they picked is gone.
  const [choice, setChoice] = useArrivalMemory<Choice | null>(folder && `${folder}:unknowns:choice`, null);
  // The row Needs input sent the person to answer, until they pick another.
  const [arrivedKey, setArrivedKey] = useState<string | null>(null);
  const held = (key: string | null | undefined) => (key && listIndex.position.has(key) ? key : null);
  const currentKey = held(arrivedKey) ?? held(choice?.key) ?? listIndex.keys[0] ?? null;
  const selected = useMemo(() => rows.find((row) => unknownKey(row) === currentKey) ?? null, [rows, currentKey]);
  // A figure with no rows can still be picked, to read why it is empty; picking a row ends it.
  const shownEmptyPick = choice?.empty && counts[choice.empty] === 0 ? choice.empty : null;
  const figure: UnknownFigure = shownEmptyPick ?? (selected ? figureOf(selected.state, reserved.has(selected.slug)) : 'unread');
  const domainTitle = useCallback(
    (domain: DomainEntry) => (domain.slug ? labelOf(labels, domain.slug).title : domain.title),
    [labels],
  );
  const domainTitleOf = useCallback((slug: string) => {
    const domain = domains.domainOf.get(slug);
    return domain ? domainTitle(domain) : null;
  }, [domains, domainTitle]);
  // Each figure's last selected row, so going back to a figure returns to where the person was.
  const lastKeyRef = useRef(new Map<UnknownFigure, string>());
  useEffect(() => {
    if (selected && currentKey) lastKeyRef.current.set(figureOf(selected.state, reserved.has(selected.slug)), currentKey);
  }, [currentKey, reserved, selected]);
  /** What the last check or answer left, said until the person moves on. */
  const [outcome, setOutcome] = useState<{ rootPath: string | null; text: string } | null>(null);
  /** The first row of the domain picked last, shown at the list's top. */
  const [topKey, setTopKey] = useState<string | null>(null);
  const choose = (next: Choice) => {
    setTopKey(null);
    setArrivedKey(null);
    setOutcome(null);
    setChoice(next);
  };
  const selectKey = (key: string) => choose({ key, empty: null });
  const pickFigure = (next: UnknownFigure) => {
    const first = blocks.find((block) => block.figure === next);
    const key = held(lastKeyRef.current.get(next)) ?? (first ? unknownKey(first.rows[0]!) : null);
    if (key === null) {
      choose({ key: currentKey, empty: next });
      return;
    }
    selectKey(key);
    document.getElementById(sectionHeadingId(next))?.scrollIntoView({ block: 'nearest' });
  };
  const replaceSearch = useReplaceSearch<ReviewSearch>();
  const holdsLine = useCallback((key: string) => listIndex.position.has(key), [listIndex]);
  const dropLine = useCallback(() => {
    if (search.line && holdsLine(search.line)) setChoice({ key: search.line, empty: null });
    replaceSearch((previous) => ({ ...previous, line: undefined }));
  }, [holdsLine, replaceSearch, search.line, setChoice]);
  useLineArrival({
    line: search.line,
    read: answer !== null || failed,
    folder: rootPath ?? '',
    holds: holdsLine,
    select: setArrivedKey,
    drop: dropLine,
  });
  // The set is held for the app session; the page renders again when a turn adds to it.
  const [, noteRowsSetAside] = useReducer((count: number) => count + 1, 0);
  const setAside = rowsSetAside(rootPath);
  const batch = useMemo(
    () => settleBatch(ordered, selected?.state === 'unread' ? selected.slug : null, setAside),
    [ordered, selected, setAside],
  );

  const agent = useUnknownsAgent(rootPath);
  useLendsItsDock(agent.route === 'unavailable' && !frame.hidden);
  useOpenWhereWaiting(agent.runtime ? rootPath : null, DESTINATION_ADDRESS.unverified, () => agent.setOpen(true), agent.open);
  const chatWidth = useChatWidth();
  const owner = unverifiedKeepKey(rootPath ?? '', agent.runtime?.id ?? '');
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

  // What the last check of this visit settled, and the rows it wrote.
  const [lastCheck, setLastCheck] = useState<{ rootPath: string | null; settled: number; fresh: ReadonlySet<string> } | null>(null);
  const shownCheck = lastCheck && lastCheck.rootPath === rootPath ? lastCheck : null;
  const shownOutcome = outcome && outcome.rootPath === rootPath ? outcome.text : null;
  const [sentKeys, setSentKeys] = useState<readonly string[]>([]);
  // The lines of the settle turn this page started, until it ends: the strip counts them as reached.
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

  const startRequest = (request: Omit<StartingRequest, 'rootPath'>, shown: string, keys: readonly string[]) => {
    if (!rootPath) return;
    const next = { ...request, rootPath };
    // The ref too: a session already ready starts the turn before the next render.
    startingRef.current = next;
    setStarting(next);
    setSentKeys(keys);
    agent.start(request.kind, request.text, shown);
  };
  const startSettle = (lines: readonly RecordedUnknown[]) => {
    if (!rootPath || lines.length === 0 || blockedReason) return;
    const text = buildSettleRequest({ rows: lines, vaultRoot: rootPath, today: todayStamp(), locale });
    setInFlight({ rootPath, rows: lines });
    startRequest({ kind: 'settle', text, sent: lines, answered: null }, t('settle'), lines.map(unknownKey));
  };
  const startAnswer = (row: RecordedUnknown, typed: string, subject: AnswerSubject, today: string) => {
    if (!rootPath || blockedReason) return;
    const text = buildAnswerRequest({ slug: row.slug, question: row.statement, subject, answer: typed, today, vaultRoot: rootPath, locale });
    startRequest({ kind: 'answer', text, sent: [], answered: row }, typed, [unknownKey(row)]);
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

  const beginRun = useCallback((door: UnknownsRequestKind | 'typed-unverified', runtimeId: string, request = '') => workRuns.beginTurn({
    folder,
    folderName: vault.handle?.name ?? '',
    owner,
    runtimeId,
    agent: agent.runtime?.label ?? '',
    door,
    request,
    startedAt: Date.now(),
    stop: () => stopConversationTurn(owner),
  }), [agent.runtime?.label, folder, owner, vault.handle?.name]);

  // A panel that threw reports nothing more: a turn ends as failed, a request not yet started is given back.
  const runtimeId = agent.runtime?.id;
  const failBrokenRequest = useCallback(() => {
    const pending = startingRef.current;
    if (!pending || openingNonce === null || !runtimeId) return;
    giveBackRequest(openingNonce);
    const turnId = beginRun(pending.kind, runtimeId);
    workRuns.finishTurn(turnId, { outcome: 'failed', events: [], vaultRoot: pending.rootPath }, Date.now());
    const text = pending.answered
      ? t('recordedOpen', { concept: labelOf(labels, pending.answered.slug).title })
      : t('lastTurnParts', { gone: 0, asked: 0, run: 0, same: pending.sent.length });
    setOutcome({ rootPath: pending.rootPath, text });
  }, [beginRun, giveBackRequest, labels, openingNonce, runtimeId, t]);
  const handlePanelEnded = useCallback(({ panelGone }: { panelGone?: true }) => {
    if (!panelGone) return;
    brokenDocks.add(owner);
    failBrokenRequest();
  }, [failBrokenRequest, owner]);
  const handleRequestUnsent = useCallback((nonce: number, panelGone?: true) => {
    if (panelGone && nonce === openingNonce) failBrokenRequest();
    else giveBackRequest(nonce);
  }, [failBrokenRequest, giveBackRequest, openingNonce]);

  const handleTurnStarted = useCallback((start: TalkTurnStart) => {
    brokenDocks.delete(owner);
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
    setOutcome(null);
    // Typed words stand for themselves on the card; an answer sent from Needs you has its run from its press.
    const turnId = !startedIn ? null
      : pending ? beginRun(pending.kind, start.runtimeId)
        : workRuns.turnOwnedBy(owner) === null ? beginRun('typed-unverified', start.runtimeId, start.text) : null;
    return async (completion: TalkTurnCompletion) => {
      if (turnId !== null && startedIn) {
        const outcome = brokenDocks.has(owner) ? 'failed' : completion.outcome;
        workRuns.finishTurn(turnId, { outcome, events: turnToolEvents(completion), vaultRoot: startedIn }, Date.now());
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
        setOutcome({ rootPath: startedIn, text: t(recorded ? 'recorded' : 'recordedOpen', { concept: labelOf(labels, pending.answered.slug).title }) });
        return;
      }
      const { fresh, sent: _sent, ...parts } = turnDifference(pending.sent, before, after.rows);
      setLastCheck({ rootPath: startedIn, settled: parts.gone, fresh: new Set(fresh.map(statementKey)) });
      setOutcome({ rootPath: startedIn, text: t('lastTurnParts', parts) });
      setRowsAside(startedIn, sentRowsUnchanged(pending.sent, after.rows).map(statementKey));
      noteRowsSetAside();
    };
  }, [beginRun, labels, owner, readNow, setAnswerDrafts, t]);

  const observeWork = useCallback((work: TurnWorkReport | null) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null) workRuns.observeTurnWork(turnId, work, Date.now());
  }, [owner]);
  const observeTool = useCallback((event: Extract<TalkEvent, { kind: 'tool' }>) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null && rootPath) workRuns.observeTurnTool(turnId, event, rootPath);
  }, [owner, rootPath]);

  const asked = askedBlocks(blocks);
  const askedCount = asked.reduce((count, block) => count + block.rows.length, 0);
  const copyQuestions = async () => {
    const text = questionsChecklist(asked, (slug) => labelOf(labels, slug).title, t('raised'));
    if (await copyText(text)) toast.show(t('copied', { count: askedCount }), 'info');
  };

  const dockReady = agent.route === 'agent' && Boolean(agent.runtime && rootPath);
  const blockedReason = vault.example ? t('exampleReadOnly') : running ? t('turnRunning') : dockReady ? null : t('answerNeedsAgent');
  const connectAgent = vault.example || running || dockReady ? null : { onPress: () => void navigate(AGENTS_CHAT_ADDRESS) };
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
  const progress = shownInFlight
    ? { done: settleProgress(shownInFlight, activeTurn?.written ?? []), total: shownInFlight.length }
    : null;
  const unreadable = answer && answer.documentsUnreadable > 0 ? (
    <p data-testid="unknowns-unreadable" className="flex items-center gap-1.5 text-label leading-label whitespace-nowrap text-[color:var(--color-text-tertiary)]">
      <span aria-hidden className="size-1.5 rounded-full bg-[color:var(--color-status-warning)]" />
      {t('unreadable', { count: answer.documentsUnreadable })}
    </p>
  ) : null;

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
          door={dockReady && agent.runtime && !frame.hidden ? (
            <ConversationDoor
              testId="unknowns-open-conversation"
              agentLabel={agent.runtime.label}
              doing={activeTurn && turnScreen(activeTurn) === 'unverified' ? turnDoing(activeTurn) : null}
              open={agent.open}
              onToggle={agent.open ? closeDock : () => agent.setOpen(true)}
            />
          ) : null}
        />
        <div
          role="tabpanel"
          id="changes-tabpanel-unverified"
          aria-labelledby="changes-tab-unverified"
          className={cn(PAGE_FRAME, !hasRows && PAGE_STAGE_FILL, hasRows && 'flex min-h-0 flex-1 flex-col pt-0 md:pt-0 @max-fold/page:lg:pb-0')}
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
            <p data-testid="unknowns-lead" className="shrink-0 pt-4 pb-2 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('lead')}</p>
            <div className={cn(styles.page, 'min-h-0 flex-1')}>
              <UnknownsStrip
                counts={counts}
                figure={figure}
                onPickFigure={pickFigure}
                unread={{
                  domains: unread,
                  domainName: (group: UnreadDomain) => (group.domain ? domainTitle(group.domain) : t('noDomain')),
                  onPick: (group: UnreadDomain) => {
                    const first = unknownKey(group.rows[0]!);
                    selectKey(first);
                    setTopKey(first);
                  },
                }}
                check={{
                  batch,
                  blockedReason,
                  connect: connectAgent,
                  onCheck: () => startSettle(batch),
                  progress,
                  onStop: activeTurn ? () => workRuns.stopRun(`turn:${activeTurn.id}`) : null,
                }}
                settled={shownCheck ? shownCheck.settled : null}
                outcome={shownOutcome}
                copy={askedCount > 0 ? { label: t('copyQuestions', { count: askedCount }), onPress: () => void copyQuestions() } : null}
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
                    topKey={topKey}
                    heightsKey={rootPath && `${rootPath}:unknowns:list`}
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
                      fresh={shownCheck?.fresh.has(statementKey(selected)) ?? false}
                      labels={labels}
                      domainOf={domainTitleOf}
                      siblings={siblings}
                      unreadPlace={unreadPlace}
                      onCheckLine={connectAgent || blockedReason ? null : () => startSettle([selected])}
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
          onTurnEnded={handlePanelEnded}
          onOpeningRequestUnsent={handleRequestUnsent}
          onTurnWorkChange={observeWork}
          onTerminalToolObservation={observeTool}
          chatWidth={chatWidth}
        />
      ) : null}
    </div>
  );
}
