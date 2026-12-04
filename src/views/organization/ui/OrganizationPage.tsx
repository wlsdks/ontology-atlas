import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Building2, FilePlus2 } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import type { AcpEvent, AcpTurnCompletion, AcpTurnStart } from '@/features/acp-session';
import { useDataSourceMode, useLocalVaultActions, useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { LargeCopyConfirm, SourceCopyStrip } from '@/features/library';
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
import type { OrganizationSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import {
  nativeOrganizationLogRead,
  nativeOrganizationRestore,
  nativeOrganizationRule,
  organizationErrorCode,
  type OrganizationOverview,
  type OverviewAnswer,
  type OverviewDocument,
  type OverviewRelation,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { revealTauriSourcesFolder } from '@/shared/lib/vault-folder/native-vault/tauri-library-sources';
import { createTauriVaultTextFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { isOrganizationFolder } from '@/shared/lib/vault-folder/vault-shape';
import { Button, FeatureStage, PageHeaderBar, useToast, WaitStage } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PAGE_FRAME, PAGE_LEDE, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';
import { useChatWidth } from '@/widgets/acp-chat-panel';

import { saveNoteSource } from '../lib/note-source';
import { buildReadSourcesRequest, sourcesToSend } from '../lib/read-sources-request';
import { readSourcesScope, type ReadSourcesScopeRequest } from '../lib/read-sources-scope';
import { buildRepairRequest, problemsToRepair } from '../lib/repair-request';
import {
  arrivalSelection,
  documentKey,
  documentsBySlug,
  holderOf,
  organizationCounts,
  rowRelation,
  selectionCount,
  selectionGroups,
  type GroupHeading,
  type ListRow,
  type Selection,
} from '../model/organization-lists';
import { addressOfRoom, roomOfAddress, toggleSeat } from '../model/meeting-room';
import { addressOfView, hasPlacesToDraw, viewOfAddress, type OrganizationView } from '../model/organization-view';
import { useOrganizationChart } from '../model/use-organization-chart';
import { useOrganizationReport } from '../model/use-organization-report';
import { reportStage } from '../model/report-stage';
import { readDifference, type ReadDifference } from '../model/read-difference';
import { factNames, relationLabel as labelOfRelation, type RelationWords } from '../model/relation-label';
import { organizationDocumentSlug, organizationDocumentWritten } from '../model/documents-written';
import { ORGANIZATION_TURN_SILENCE_MS, readingStep, readsFewerThanWait } from '../model/reading-progress';
import { sourcesReadInTurn } from '../model/sources-read';
import { toolPathInFolder } from '../model/tool-path';
import { useOrganizationSources } from '../model/use-organization-sources';
import { todayStamp, useOrganizationOverview } from '../model/use-organization-overview';
import { useOrganizationAgent } from '../model/use-organization-agent';
import { whatToAsk } from '../model/what-to-ask';
import { OrganizationChartView } from './chart/OrganizationChartView';
import { AddSourcesDialog } from './AddSourcesDialog';
import { OrganizationAgentDock } from './OrganizationAgentDock';
import { OrganizationDetail } from './OrganizationDetail';
import type { BriefLineTarget } from './MeetingBriefSections';
import { OrganizationDrawing } from './OrganizationDrawing';
import { OrganizationList } from './OrganizationList';
import { OrganizationMeeting } from './OrganizationMeeting';
import { OrganizationReport } from './OrganizationReport';
import type { ReportLineTarget } from './ReportSections';
import { fileManager } from './file-manager';
import { ORGANIZATION_LIST_HEADING_ID, OrganizationListHeading } from './OrganizationListHeading';
import { OrganizationRow } from './OrganizationRow';
import { problemReasonKey } from './problem-reason';
import { TypeGlyph } from './type-mark';

const TOUCH = 'atlas-touch-floor atlas-touch-floor-wide';
const NO_DOCUMENTS: ReadonlyMap<string, OverviewDocument> = new Map();
const NOTHING_DIFFERS: ReadonlySet<string> = new Set();

/** The destination's mark on the open-a-folder and empty stages. */
function OrganizationArtwork() {
  return (
    <div className="flex aspect-[2/1] items-center justify-center text-[color:var(--color-text-tertiary)]">
      <Building2 size={96} strokeWidth={1.25} aria-hidden />
    </div>
  );
}

function turnToolEvents(completion: AcpTurnCompletion): TurnToolEvent[] {
  const tools: TurnToolEvent[] = [];
  for (const event of completion.events) {
    if (event.kind === 'tool') tools.push({ id: event.id, toolKind: event.toolKind, status: event.status, title: event.title, rawInput: event.rawInput });
  }
  return tools;
}

/**
 * A request from its press until its turn starts or the session does not start it. `read-sources`
 * reads `sent`; `repair` asks the agent to correct what the overview set aside. `before` is the read
 * the difference sentence is measured from: the one before the press, through its repair turn.
 */
interface StartingRequest {
  rootPath: string;
  kind: 'read-sources' | 'repair';
  text: string;
  /** The one line the conversation shows in place of `text`. */
  shown: string;
  sent: string[];
  before: OrganizationOverview;
}

/** A turn this page started, from its start to the end of what follows it, and what it has written so far. */
interface PageTurn {
  /** Tells this turn from the one after it. */
  serial: number;
  rootPath: string;
  kind: StartingRequest['kind'];
  /** The sources its request names, folder-relative. */
  sent: ReadonlySet<string>;
  /** The sent sources it has read so far. */
  read: ReadonlySet<string>;
  /** The organization documents it has written, by slug. */
  written: ReadonlySet<string>;
}

/**
 * A document opened from the meeting brief or the report: where it was opened, and where Back
 * returns, the brief for `room` or the report with the line it came from focused, `top` pixels
 * below the top of the page's scroller as it was.
 */
interface OpenedFromView extends BriefLineTarget {
  rootPath: string;
  back: { view: 'meeting'; room: string[] } | { view: 'report'; line: string; top: number };
}

/**
 * How the open organization folder runs: where accounts differ, what was passed on, what nobody
 * knows, and what is late; and, before a meeting, the brief for the seats in the room.
 */
export function OrganizationPage({ search }: { search: OrganizationSearch }) {
  const t = useTranslations('organization');
  const tSwitch = useTranslations('vaultSwitch');
  const tConnect = useTranslations('agentConnect');
  const tLibrary = useTranslations('library');
  const locale = useLocale();
  const toast = useToast();
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status', 'manifest');
  const { markSelfWrite, unmarkSelfWrite } = useLocalVaultActions();
  const folder = useVaultSessionIdentityScope();
  // Read per render: a memo keyed on the manifest keeps a switched-away folder alive (`vault-switch-release`).
  const organizationFolder = isOrganizationFolder(vault.manifest?.docs ?? []);
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  // A folder switching for another: the first opening keeps the open-a-folder stage, its button busy.
  const vaultLoading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  // Any other open folder is never read, and nothing here writes organization documents into it.
  const codebaseFolder = mode === 'local' && !vaultLoading && !organizationFolder;
  // One writer per folder: any turn of it, whichever screen started it, blocks both acts here.
  const folderTurnActive = useActiveTurn(folder) !== null;
  // The folder a turn this dock started runs in; a turn of another folder never blocks this one.
  const [turnRootPath, setTurnRootPath] = useState<string | null>(null);
  const [starting, setStarting] = useState<StartingRequest | null>(null);
  const startingHere = starting !== null && starting.rootPath === rootPath ? starting : null;
  // A ref beside the state: a write is reported before the render that started its turn runs effects.
  const [pageTurn, setPageTurn] = useState<PageTurn | null>(null);
  const pageTurnRef = useRef<PageTurn | null>(null);
  const pageTurnSerialRef = useRef(0);
  const changePageTurn = useCallback((change: (current: PageTurn | null) => PageTurn | null) => {
    const next = change(pageTurnRef.current);
    pageTurnRef.current = next;
    setPageTurn(next);
  }, []);
  const pageTurnHere = pageTurn !== null && pageTurn.rootPath === rootPath ? pageTurn : null;
  // While a read-the-sources request starts and runs, the page says how far it has come instead of what blocks it.
  const reading = pageTurnHere?.kind === 'read-sources'
    ? { sources: pageTurnHere.sent.size, read: pageTurnHere.read.size, written: pageTurnHere.written.size }
    : startingHere?.kind === 'read-sources' ? { sources: startingHere.sent.length, read: 0, written: 0 } : null;
  const running = (rootPath !== null && turnRootPath === rootPath) || folderTurnActive || startingHere !== null;
  const { overview, failed, readNow } = useOrganizationOverview(
    mode === 'local' && !vaultLoading && organizationFolder ? rootPath : null,
    vault.manifest,
    running,
  );
  // One dialog adds a note or files; it closes once something went in, and returns focus to its opener.
  const [adding, setAdding] = useState(false);
  const closeAdding = useCallback(() => setAdding(false), [setAdding]);
  const sources = useOrganizationSources(mode === 'local' && organizationFolder ? rootPath : null, readNow, closeAdding);
  const documents = useMemo(() => (overview ? documentsBySlug(overview) : NO_DOCUMENTS), [overview]);
  const counts = useMemo(() => (overview ? organizationCounts(overview) : null), [overview]);

  // The selection follows the arrival rule until the person picks one, per folder.
  const [picked, setPicked] = useState<{ rootPath: string | null; selection: Selection } | null>(null);
  // An address naming a document this folder holds (the map's Open in Organization) arrives on it.
  const arrivalDocument = search.document && documents.has(search.document) ? search.document : null;
  const selection: Selection = picked && picked.rootPath === rootPath ? picked.selection : arrivalDocument ? 'everything' : counts ? arrivalSelection(counts) : 'everything';
  const groups = useMemo(() => (overview ? selectionGroups(overview, selection) : []), [overview, selection]);
  const [selectedKey, setSelectedKey] = useState<string | null>(() => (search.document ? documentKey(search.document) : null));
  const rowsByKey = useMemo(() => {
    const byKey = new Map<string, ListRow>();
    for (const group of groups) for (const row of group.rows) byKey.set(row.key, row);
    return byKey;
  }, [groups]);
  // After a ruling its document stays in the detail, even once the place it was listed for is gone.
  const [heldDetail, setHeldDetail] = useState<{ rootPath: string | null; slug: string; relation: string } | null>(null);
  const held = heldDetail && heldDetail.rootPath === rootPath ? heldDetail : null;
  const firstRow = groups[0]?.rows[0] ?? null;
  const selectedRow = held ? null : (selectedKey !== null ? rowsByKey.get(selectedKey) : undefined) ?? firstRow;
  const selectedDocument = held ? documents.get(held.slug) ?? null : selectedRow?.slug ? documents.get(selectedRow.slug) ?? null : null;
  const [openedFromView, setOpenedFromView] = useState<OpenedFromView | null>(null);
  const fromView = openedFromView && openedFromView.rootPath === rootPath && !held && selectedDocument?.slug === openedFromView.slug ? openedFromView : null;
  const detailMarks = held
    ? { relation: held.relation, questions: false }
    : fromView
      ? { relation: fromView.relation, questions: fromView.questions }
      : { relation: selectedRow ? rowRelation(selectedRow) : null, questions: selectedRow?.kind === 'question' };
  const differingByDocument = useMemo(() => {
    const bySlug = new Map<string, Set<string>>();
    for (const row of overview?.accountsDiffer ?? []) bySlug.set(row.slug, (bySlug.get(row.slug) ?? new Set()).add(row.says));
    return bySlug;
  }, [overview]);

  const select = (next: Selection) => {
    setHeldDetail(null);
    setPicked({ rootPath, selection: next });
  };
  const selectRow = (key: string) => {
    setHeldDetail(null);
    setSelectedKey(key);
  };
  const showDocument = (slug: string) => {
    select('everything');
    setSelectedKey(documentKey(slug));
  };

  // The address keeps the view the person switched to and, with Before a meeting, its room;
  // leaving that view keeps the room here to reopen with.
  const replaceSearch = useReplaceSearch<OrganizationSearch>();
  const view: OrganizationView = viewOfAddress(search, overview ? hasPlacesToDraw(overview.documents) : false);
  const { chart, failed: chartFailed, readNow: readChartNow } = useOrganizationChart(rootPath, overview, view === 'chart' && !failed);
  // Read here, not in the view, so a document opened from the report returns to it as it was.
  const { report, failed: reportFailed, readNow: readReportNow } = useOrganizationReport(rootPath, overview, view === 'report' && !failed, running);
  const room = useMemo(() => roomOfAddress(search.room), [search.room]);
  const [closedRoom, setClosedRoom] = useState<{ rootPath: string | null; room: string[] } | null>(null);
  const keptRoom = closedRoom && closedRoom.rootPath === rootPath ? closedRoom.room : [];
  const writeRoom = useCallback((next: readonly string[]) => {
    replaceSearch((previous) => ({ ...previous, view: 'meeting', room: addressOfRoom(next) }));
  }, [replaceSearch]);
  // Read from the address being written, so two ticks faster than a navigation both count.
  const toggleRoomSeat = (slug: string) => {
    replaceSearch((previous) => ({ ...previous, view: 'meeting', room: addressOfRoom(toggleSeat(roomOfAddress(previous.room), slug)) }));
  };
  const switchView = (next: OrganizationView) => {
    if (next === view) return;
    if (view === 'meeting') setClosedRoom({ rootPath, room });
    replaceSearch((previous) => addressOfView(previous, next, addressOfRoom(view === 'meeting' ? room : keptRoom)));
  };
  const addToMeeting = (slug: string) => {
    const next = keptRoom.includes(slug) ? keptRoom : [...keptRoom, slug];
    replaceSearch((previous) => addressOfView(previous, 'meeting', addressOfRoom(next)));
  };
  const openBriefLine = (target: BriefLineTarget) => {
    if (!rootPath) return;
    setClosedRoom({ rootPath, room });
    replaceSearch((previous) => addressOfView(previous, 'list', ''));
    showDocument(target.slug);
    setOpenedFromView({ ...target, rootPath, back: { view: 'meeting', room } });
  };
  // The report's place is kept by its line, not by a scroll offset: the report draws only the lines
  // near the view, so the heights above a line are not the same when it comes back.
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [reportReturn, setReportReturn] = useState<{ line: string; top: number } | null>(null);
  const openReportLine = ({ line, ...target }: ReportLineTarget) => {
    if (!rootPath) return;
    const scroller = scrollerRef.current;
    const opened = scroller?.querySelector<HTMLElement>(`[data-report-line="${CSS.escape(line)}"]`);
    const top = scroller && opened ? opened.getBoundingClientRect().top - scroller.getBoundingClientRect().top : 0;
    replaceSearch((previous) => addressOfView(previous, 'list', addressOfRoom(keptRoom)));
    showDocument(target.slug);
    setOpenedFromView({ ...target, rootPath, back: { view: 'report', line, top } });
    scroller?.scrollTo({ top: 0 });
  };
  /** Back in the report: the line where it stood in the window, focused. */
  const reachReportLine = useCallback((element: HTMLElement) => {
    const scroller = scrollerRef.current;
    if (!reportReturn || !scroller) return;
    const { line, top } = reportReturn;
    const place = () => {
      const off = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - top;
      if (Math.abs(off) >= 0.5) scroller.scrollTop += off;
      return Math.abs(off) < 0.5;
    };
    place();
    element.querySelector<HTMLElement>(`[data-report-line-key="${CSS.escape(line)}"]`)?.focus({ preventScroll: true });
    setReportReturn(null);
    // Lines drawn above it after this are measured only then and push it; no scroll anchoring holds
    // it (the list's padding changes with them, and WebKit has none), so it is held for a few frames.
    let frames = 0;
    let still = 0;
    const hold = () => {
      if (!element.isConnected) return;
      still = place() ? still + 1 : 0;
      frames += 1;
      if (still < 3 && frames < 30) requestAnimationFrame(hold);
    };
    requestAnimationFrame(hold);
  }, [reportReturn]);
  const goBack = () => {
    if (!fromView) return;
    setOpenedFromView(null);
    const back = fromView.back;
    if (back.view === 'meeting') {
      writeRoom(back.room);
      return;
    }
    setReportReturn({ line: back.line, top: back.top });
    replaceSearch((previous) => addressOfView(previous, 'report', addressOfRoom(keptRoom)));
  };

  const agent = useOrganizationAgent(rootPath);
  const chatWidth = useChatWidth();
  const owner = `organization:${rootPath ?? ''}:${agent.runtime?.id ?? ''}`;
  useTurnStage(owner, agent.open);
  const snapshot = useWorkRunSnapshot();
  const [ruling, setRuling] = useState(false);

  // A read-the-sources turn's card opens this screen; its conversation stands in the dock.
  const { setOpen: setDockOpen } = agent;
  useEffect(() => {
    const door = snapshot.turnDoor;
    const entry = door ? snapshot.runs.get(`turn:${door.turnId}`) : null;
    if (!door || entry?.kind !== 'turn' || turnScreen(entry.run) !== 'organization' || entry.run.folder !== folder) return;
    workRuns.takeTurnDoor(door.turnId);
    setDockOpen(true);
  }, [folder, setDockOpen, snapshot]);

  const [difference, setDifference] = useState<{ rootPath: string | null; value: ReadDifference } | null>(null);
  const shownDifference = difference && difference.rootPath === rootPath ? difference.value : null;
  const [sentSources, setSentSources] = useState<readonly string[]>([]);
  const startingRef = useRef(starting);
  const openRootRef = useRef(rootPath);
  useEffect(() => {
    startingRef.current = starting;
    openRootRef.current = rootPath;
  }, [rootPath, starting]);

  const dockReady = agent.route === 'agent' && Boolean(agent.runtime && rootPath) && organizationFolder;
  const blockedReason = running ? t('turnRunning') : dockReady ? null : tConnect('title');
  const toSend = useMemo(() => sourcesToSend(overview?.sourcesUnread ?? []), [overview]);

  const { start: startAgent } = agent;
  const send = useCallback((next: StartingRequest) => {
    // The ref too: a session already ready starts the turn before the next render.
    startingRef.current = next;
    setStarting(next);
    if (next.kind === 'read-sources') setSentSources(next.sent);
    startAgent(next.text, next.shown);
  }, [startAgent]);
  const startReading = () => {
    if (!rootPath || !overview || toSend.length === 0 || blockedReason) return;
    const text = buildReadSourcesRequest({
      vaultRoot: rootPath,
      sources: toSend,
      documents: overview.documents.map((doc) => ({ slug: doc.slug, type: doc.type, title: doc.title, holder: doc.type === 'role' ? holderOf(documents, doc.slug) : '', facts: factNames(doc.relations) })),
      locale,
    });
    send({ rootPath, kind: 'read-sources', text, shown: t('readSourcesLine', { count: toSend.length }), sent: toSend, before: overview });
  };
  const repairable = overview ? problemsToRepair(overview.problems) : [];
  const startRepair = () => {
    if (!rootPath || !overview || repairable.length === 0 || blockedReason) return;
    send({ rootPath, kind: 'repair', text: buildRepairRequest({ vaultRoot: rootPath, problems: overview.problems, locale }), shown: t('repairLine', { count: repairable.length }), sent: [], before: overview });
  };
  // A request the session did not start, or one the person closed the dock on, is taken back.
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

  const agentName = agent.runtime ? `agent:${agent.runtime.id}` : 'agent';
  const handleTurnStarted = useCallback((start: AcpTurnStart) => {
    const pending = startingRef.current?.text === start.text ? startingRef.current : null;
    if (pending) {
      startingRef.current = null;
      setStarting(null);
    }
    const startedIn = start.vaultRoot;
    setTurnRootPath(startedIn);
    setDifference(null);
    const serial = (pageTurnSerialRef.current += 1);
    if (pending && startedIn) {
      changePageTurn(() => ({ serial, rootPath: startedIn, kind: pending.kind, sent: new Set(pending.sent.map((source) => source.normalize('NFC'))), read: new Set(), written: new Set() }));
    }
    const turnId = pending && startedIn
      ? workRuns.beginTurn({
          folder,
          folderName: vault.handle?.name ?? '',
          owner,
          runtimeId: start.runtimeId,
          agent: agent.runtime?.label ?? '',
          door: 'read-sources',
          request: '',
          startedAt: Date.now(),
        })
      : null;
    const finish = async (completion: AcpTurnCompletion) => {
      if (turnId !== null && startedIn) {
        workRuns.finishTurn(turnId, { outcome: completion.outcome, events: turnToolEvents(completion), vaultRoot: startedIn }, Date.now());
      }
      setTurnRootPath((current) => (current === startedIn ? null : current));
      // A turn that ends after the folder was switched says nothing about the folder now open.
      if (!startedIn || openRootRef.current !== startedIn) return;
      if (!pending) {
        await readNow();
        return;
      }
      // The log names only the files the turn shows it read, and only when it completed, so a
      // source that yields no claim is not offered again and one left unread is.
      const read = pending.kind === 'read-sources' ? sourcesReadInTurn(completion, pending.sent, startedIn) : [];
      if (read.length > 0) await nativeOrganizationLogRead(startedIn, read, agentName, new Date().toISOString()).catch(() => undefined);
      const after = await readNow();
      if (!after || openRootRef.current !== startedIn) return;
      // Shape is judged by reading: one repair turn per press, in this dock, before the sentence.
      const toRepair = problemsToRepair(after.problems);
      if (pending.kind === 'read-sources' && completion.outcome === 'completed' && toRepair.length > 0) {
        send({ rootPath: startedIn, kind: 'repair', text: buildRepairRequest({ vaultRoot: startedIn, problems: toRepair, locale }), shown: t('repairLine', { count: toRepair.length }), sent: [], before: pending.before });
        return;
      }
      // The sentence of what changed waits on the list; the view the person is on stays theirs. An
      // address naming no view follows the folder, so the view it showed before the read is written.
      setDifference({ rootPath: startedIn, value: readDifference(pending.before, after) });
      const shownBefore = hasPlacesToDraw(pending.before.documents) ? 'chart' : 'list';
      replaceSearch((previous) => (previous.view || previous.room !== undefined ? previous : addressOfView(previous, shownBefore, '')));
    };
    // The reading line stands until the read after the turn has replaced it.
    return async (completion: AcpTurnCompletion) => {
      try {
        await finish(completion);
      } finally {
        changePageTurn((current) => (current?.serial === serial ? null : current));
      }
    };
  }, [agent.runtime?.label, agentName, changePageTurn, folder, locale, owner, readNow, replaceSearch, send, t, vault.handle?.name]);

  const observeWork = useCallback((work: TurnWorkReport | null) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null) workRuns.observeTurnWork(turnId, work, Date.now());
  }, [owner]);
  /*
   * A document this page's turn writes is counted on the page, not announced by the folder's
   * change toasts: marking it as the app's own write keeps it out of them. It is marked when its
   * write is asked for, before the file changes, and again when the write ends, for an agent that
   * writes without asking.
   */
  const quietWrite = useCallback((slug: string | null, written: boolean) => {
    const turn = pageTurnRef.current;
    if (!slug || !turn || turn.rootPath !== rootPath) return;
    markSelfWrite(slug);
    if (written && !turn.written.has(slug)) changePageTurn((current) => (current?.serial === turn.serial ? { ...current, written: new Set(current.written).add(slug) } : current));
  }, [changePageTurn, markSelfWrite, rootPath]);
  const observeTool = useCallback((event: Extract<AcpEvent, { kind: 'tool' }>) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null && rootPath) workRuns.observeTurnTool(turnId, event, rootPath);
    if (rootPath) quietWrite(organizationDocumentWritten(event, rootPath), true);
    // A sent source read to the end moves the stage's line from reading on to writing.
    const turn = pageTurnRef.current;
    if (!rootPath || !turn || turn.rootPath !== rootPath || turn.kind !== 'read-sources') return;
    if (event.status !== 'completed' || event.toolKind.trim().toLowerCase() !== 'read') return;
    const path = toolPathInFolder(event.rawInput, rootPath);
    if (!path || !turn.sent.has(path) || turn.read.has(path)) return;
    changePageTurn((current) => (current?.serial === turn.serial ? { ...current, read: new Set(current.read).add(path) } : current));
  }, [changePageTurn, owner, quietWrite, rootPath]);
  const autoDecide = useCallback((request: ReadSourcesScopeRequest) => {
    if (!rootPath) return null;
    if (request.toolKind === 'edit') quietWrite(organizationDocumentSlug(request.filePath, rootPath), false);
    return readSourcesScope(request, rootPath);
  }, [quietWrite, rootPath]);

  const titleOf = useCallback((slug: string) => documents.get(slug)?.title || slug, [documents]);
  const relationLabel = useCallback((says: string) => labelOfRelation(says, t.raw('relations') as RelationWords), [t]);
  const answerLabel = useCallback(
    (says: string, answer: string) => (says === 'state' && t.has(`states.${answer}`) ? t(`states.${answer}`) : answer),
    [t],
  );

  const copyAsk = async () => {
    if (!overview) return;
    const text = whatToAsk(overview, { titleOf, relationLabel, nobodySaid: t('nobodySaid'), nobodyNamed: t('nobodyNamed') });
    if (await copyText(text)) toast.show(t('copied'), 'info');
  };

  // After a changed file or a refusal the folder is read again before anything is shown.
  const commandFailed = async (error: unknown) => {
    const code = organizationErrorCode(error);
    if (code === 'organization-file-changed' || code === 'organization-ruling-refused' || code === 'organization-not-a-document') await readNow();
    const words = code === 'organization-file-changed'
      ? t('errors.fileChanged')
      : code === 'organization-not-utf8'
        ? t('errors.notUtf8')
        : code === null ? t('errors.failed') : t('errors.refused');
    toast.show(words, 'error');
  };
  const rulingBlockedReason = running || ruling ? t('turnRunning') : null;
  /** Rules on `slug`'s relation; from the list, the list then holds still with the document in its detail. */
  const rule = async (slug: string, relation: OverviewRelation, answer: OverviewAnswer, fromList: boolean) => {
    if (!rootPath || rulingBlockedReason) return;
    const says = relation.says;
    if (fromList) {
      // The list holds still under the person's hand: the arrival rule no longer moves it.
      setPicked({ rootPath, selection });
      setHeldDetail({ rootPath, slug, relation: says });
    }
    const otherAnswers = relation.answers.filter((other) => other.standing && other !== answer).length;
    setRuling(true);
    try {
      const ruled = await nativeOrganizationRule(rootPath, { slug, says, answer: answer.to ?? answer.answer, today: todayStamp() });
      await readNow();
      if (!ruled) return;
      // Undo puts back this ruling's claims only, never an earlier ruling of the same relation.
      // The words name answers; a ruled-out answer may carry several claims.
      toast.show(t('ruledOutToast', { count: otherAnswers }), 'success', {
        label: t('undo'),
        onClick: () => {
          void nativeOrganizationRestore(rootPath, slug, ruled).then(() => readNow(), commandFailed);
        },
      }, { description: `${titleOf(slug)} · ${relationLabel(says)}` });
    } catch (error) {
      await commandFailed(error);
    } finally {
      setRuling(false);
    }
  };

  const dockCoversPage = useViewportBelow(1280) && dockReady && agent.open;
  const hasDocuments = (overview?.documents.length ?? 0) > 0;
  const sourcesWaiting = (overview?.sourcesUnread.length ?? 0) > 0;
  const state = vaultLoading
    ? 'loading'
    : mode === 'no-folder'
      ? 'no-folder'
      : codebaseFolder
        ? 'codebase'
        : failed
        ? 'failed'
        : overview === null
          ? 'reading'
          : hasDocuments
            ? 'rows'
            : toSend.length > 0 ? 'sources' : 'empty';
  const hasRows = state === 'rows';
  const meetingShown = hasRows && view === 'meeting' && rootPath !== null;
  const chartShown = hasRows && view === 'chart' && rootPath !== null;
  const reportShown = hasRows && view === 'report' && rootPath !== null;
  const reportOnPage = reportShown && reportStage(report, reportFailed) === 'report';

  const readButton = (testId: string, size: 'sm' | 'lg' = 'sm') => (
    <Button
      size={size}
      data-testid={testId}
      disabled={blockedReason !== null || toSend.length === 0}
      aria-describedby={blockedReason ? 'organization-read-blocked' : undefined}
      onClick={startReading}
      className={cn('gap-2', size === 'lg' ? TOUCH : 'atlas-touch-floor')}
    >
      {t('readSources')}
      {overview && overview.sourcesUnread.length > 0 ? (
        <span data-testid="organization-unread-count" className="tabular-nums">{overview.sourcesUnread.length}</span>
      ) : null}
    </Button>
  );
  const readNote = (
    <div data-testid="organization-read-note" className="flex max-w-[28rem] flex-col gap-1 text-label text-[color:var(--color-text-tertiary)]">
      {blockedReason ? (
        <p id="organization-read-blocked">{blockedReason}</p>
      ) : readsFewerThanWait(toSend.length, overview?.sourcesUnread.length ?? 0) ? (
        <p data-testid="organization-read-scope">{t('readScope', { count: toSend.length, total: overview?.sourcesUnread.length ?? 0 })}</p>
      ) : null}
      <p>{t('transfer')}</p>
    </div>
  );

  const headingLabel = (heading: GroupHeading): string => {
    if (!heading) return '';
    if (heading.kind === 'type') return t(`types.${heading.type}`);
    if (heading.kind === 'ask') return heading.slug ? titleOf(heading.slug) : t('nobodyNamed');
    return titleOf(heading.slug);
  };
  const renderHeading = (heading: GroupHeading) => {
    if (!heading) return null;
    const type = heading.kind === 'type' ? heading.type : heading.slug ? documents.get(heading.slug)?.type : undefined;
    return (
      <>
        {type ? <TypeGlyph type={type} /> : null}
        <span className="min-w-0 truncate">{headingLabel(heading)}</span>
      </>
    );
  };
  const step = reading ? readingStep({ sent: reading.sources, read: reading.read, written: reading.written }) : null;
  const readingLine = reading
    ? step === 'written' ? t('readingWritten', { count: reading.written }) : step === 'allRead' ? t('readingAllRead') : t('readingSources', { count: reading.sources })
    : null;
  // The folder's own sources folder: the Wiki's Sources tab speaks of wiki pages this folder never has.
  const openSourcesFolder = (folderRoot: string) => {
    void revealTauriSourcesFolder(folderRoot).catch((error: unknown) => {
      toast.show(tLibrary('sources.revealFailed', {
        fileManagerName: tLibrary('start.fileManagerName', { fileManager: fileManager() }),
        reason: error instanceof Error ? error.message : String(error),
      }), 'error');
    });
  };
  /*
   * A note is a source like a file: written once under `sources/notes/`, never over another. The
   * toast is the add flow's own, so the folder's change toasts do not announce it a second time.
   */
  const saveNote = async (date: string, text: string): Promise<boolean> => {
    if (!rootPath) return false;
    const tried: string[] = [];
    try {
      await saveNoteSource((relativePath, content) => {
        const slug = relativePath.replace(/\.md$/u, '');
        tried.push(slug);
        markSelfWrite(slug);
        return createTauriVaultTextFile(rootPath, relativePath, content);
      }, date, text);
      for (const slug of tried.slice(0, -1)) unmarkSelfWrite(slug);
      toast.show(tLibrary('sources.added', { count: 1 }), 'success');
      await readNow();
      return true;
    } catch (error) {
      for (const slug of tried) unmarkSelfWrite(slug);
      toast.show(tLibrary('sources.failedReason', { reason: error instanceof Error ? error.message : String(error) }), 'error');
      return false;
    }
  };
  const addButton = (testId: string, size: 'sm' | 'lg' = 'sm') => (
    <Button
      size={size}
      variant={size === 'sm' ? 'outline' : undefined}
      data-testid={testId}
      disabled={!rootPath}
      aria-haspopup="dialog"
      onClick={() => setAdding(true)}
      className={cn('gap-2', size === 'lg' ? TOUCH : 'atlas-touch-floor')}
    >
      <FilePlus2 size={ICON_SIZE.sm} aria-hidden />
      {t('addSources')}
    </Button>
  );
  const listCount = counts && overview ? selectionCount(counts, selection, overview.documents.length, overview.problems.length) : 0;
  const firstProblem = overview?.problems[0];

  return (
    <div ref={scrollerRef} className="atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]">
      <main
        id="main"
        tabIndex={-1}
        inert={dockCoversPage}
        data-testid="organization"
        data-organization-state={state}
        data-organization-selection={hasRows ? selection : undefined}
        data-organization-meeting={meetingShown || undefined}
        data-organization-view={hasRows ? view : undefined}
        data-drop-over={sources.over || undefined}
        className={cn(
          'flex min-h-full min-w-0 flex-1 flex-col self-start text-[color:var(--color-text-primary)] outline-2 -outline-offset-4 outline-dashed outline-transparent transition-[outline-color,background-color] duration-[var(--motion-base)] ease-[var(--motion-ease)]',
          sources.over && 'bg-[color:var(--color-indigo-a06)] outline-[color:var(--color-indigo-accent)]',
        )}
      >
        <PageHeaderBar
          frame="page"
          title={t('title')}
          tabsTestId="organization-view-switch-slot"
          tabs={hasRows && rootPath ? (
            <SegmentedControl<OrganizationView>
              ariaLabel={t('view.label')}
              testId="organization-view-switch"
              size="md"
              value={view}
              onChange={switchView}
              options={[
                { value: 'list', label: t('view.list'), testId: 'organization-view-list' },
                { value: 'chart', label: t('view.chart'), testId: 'organization-view-chart' },
                { value: 'meeting', label: t('view.meeting'), testId: 'organization-view-meeting' },
                { value: 'report', label: t('view.report'), testId: 'organization-view-report' },
              ]}
            />
          ) : undefined}
          actions={hasRows || state === 'sources' ? (
            <>
              {addButton('organization-add-sources')}
              {hasRows ? <Button variant="outline" size="sm" data-testid="organization-copy-ask" disabled={!counts || counts.notKnown === 0} onClick={() => void copyAsk()} className="atlas-touch-floor">
                {t('copyAsk')}
              </Button> : null}
              {hasRows && sourcesWaiting && !reading ? readButton('organization-read-sources') : null}
            </>
          ) : null}
        />
        <div className={cn(PAGE_FRAME, (!hasRows || meetingShown || (chartShown && !chart) || (reportShown && !reportOnPage)) && PAGE_STAGE_FILL)}>
          {state === 'loading' || state === 'reading' ? (
            <WaitStage
              mark="mascot"
              delayed
              data-testid="organization-loading"
              className={PAGE_WAIT_LIFT}
              title={vault.handle?.name ? tSwitch('openingNamed', { name: vault.handle.name }) : tSwitch('openingUnnamed')}
            />
          ) : state === 'no-folder' ? (
            <FeatureStage
              data-testid="organization-no-folder"
              art={() => <OrganizationArtwork />}
              title={t('lede')}
              action={<OpenVaultCta testId="organization-open-vault" className={TOUCH} />}
            />
          ) : state === 'codebase' ? (
            <FeatureStage
              data-testid="organization-codebase-folder"
              art={() => <OrganizationArtwork />}
              title={t('codebaseTitle')}
              body={t('codebaseBody')}
            />
          ) : state === 'failed' ? (
            <FeatureStage
              data-testid="organization-failed"
              art={() => <OrganizationArtwork />}
              title={t('readFailed')}
              action={(
                <Button size="sm" data-testid="organization-read-again" onClick={() => void readNow()} className="atlas-touch-floor">
                  {t('readAgain')}
                </Button>
              )}
            />
          ) : state === 'empty' || state === 'sources' ? (
            <>
              <p className={`max-w-prose ${PAGE_LEDE}`}>{t('lede')}</p>
              <FeatureStage
                data-testid="organization-empty"
                data-organization-reading={reading ? true : undefined}
                art={() => <OrganizationArtwork />}
                title={readingLine ? t('readingTitle') : t('emptyTitle')}
                body={sources.over ? tLibrary('start.drop.over') : readingLine ?? (state === 'sources' ? t('sourcesWaitingBody', { count: overview?.sourcesUnread.length ?? 0 }) : t('emptyAddBody'))}
                action={readingLine ? undefined : state === 'sources' ? (
                  <div className="flex flex-col items-center gap-3">
                    {readButton('organization-read-sources', 'lg')}
                    {readNote}
                  </div>
                ) : addButton('organization-add-sources-stage', 'lg')}
                note={rootPath ? (
                  <button
                    type="button"
                    data-testid="organization-open-sources"
                    onClick={() => openSourcesFolder(rootPath)}
                    className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: 'atlas-touch-floor' })}
                  >
                    {t('openSources')}
                  </button>
                ) : undefined}
              />
            </>
          ) : meetingShown && rootPath ? (
            <OrganizationMeeting
              rootPath={rootPath}
              room={room}
              turnRunning={running}
              documents={documents}
              titleOf={titleOf}
              relationLabel={relationLabel}
              answerLabel={answerLabel}
              onRoomChange={writeRoom}
              onToggleSeat={toggleRoomSeat}
              onOpenLine={openBriefLine}
            />
          ) : reportShown ? (
            <OrganizationReport
              report={report}
              failed={reportFailed}
              readNow={readReportNow}
              relationLabel={relationLabel}
              answerLabel={answerLabel}
              onOpenLine={openReportLine}
              returnTo={reportReturn?.line ?? null}
              onReached={reachReportLine}
            />
          ) : chartShown && rootPath ? (
            chart ? (
              <OrganizationChartView
                key={rootPath}
                chart={chart}
                rootPath={rootPath}
                turnRunning={running}
                documents={documents}
                titleOf={titleOf}
                relationLabel={relationLabel}
                answerLabel={answerLabel}
                onAddToMeeting={addToMeeting}
                renderDocument={(target, onShowDocument) => {
                  const document = documents.get(target.slug);
                  return document ? (
                    <OrganizationDetail
                      key={document.slug}
                      document={document}
                      documents={documents}
                      marks={{ relation: target.relation, questions: target.questions }}
                      differing={differingByDocument.get(document.slug) ?? NOTHING_DIFFERS}
                      rootPath={rootPath}
                      rulingBlockedReason={rulingBlockedReason}
                      onRule={(relation, answer) => void rule(document.slug, relation, answer, false)}
                      onShowDocument={onShowDocument}
                    />
                  ) : null;
                }}
              />
            ) : chartFailed ? (
              <FeatureStage
                data-testid="organization-chart-failed"
                art={() => <OrganizationArtwork />}
                title={t('readFailed')}
                action={(
                  <Button size="sm" data-testid="organization-chart-read-again" onClick={readChartNow} className="atlas-touch-floor">
                    {t('readAgain')}
                  </Button>
                )}
              />
            ) : (
              <WaitStage mark="mascot" delayed data-testid="organization-chart-loading" className={PAGE_WAIT_LIFT} title={t('view.chart')} />
            )
          ) : overview && counts ? (
            <div className="@container/organization flex min-w-0 flex-col gap-6">
              <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-2">
                <p className={`max-w-prose ${PAGE_LEDE}`}>{t('lede')}</p>
                {sourcesWaiting && !reading ? readNote : null}
              </div>
              <OrganizationDrawing counts={counts} selected={selection} onSelect={select} running={running} />
              {readingLine ? (
                <p data-testid="organization-reading" role="status" className="text-body text-[color:var(--color-text-secondary)]">
                  {readingLine}
                </p>
              ) : shownDifference ? (
                <p data-testid="organization-after-turn" role="status" className="text-body text-[color:var(--color-text-secondary)]">
                  {t('afterTurn', { ...shownDifference })}
                </p>
              ) : null}
              {firstProblem ? (
                <div data-testid="organization-problems-line" className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <button
                    type="button"
                    data-testid="organization-set-aside"
                    aria-pressed={selection === 'problems'}
                    onClick={() => select('problems')}
                    className={cn(
                      'text-left text-label underline-offset-2 hover:underline',
                      selection === 'problems' ? 'text-[color:var(--color-text-primary)] underline' : 'text-[color:var(--color-text-tertiary)]',
                    )}
                  >
                    {t('setAsideReason', { count: overview.problems.length, reason: t(problemReasonKey(firstProblem.code), { key: firstProblem.code.split(':')[1] ?? '' }) })}
                  </button>
                  {repairable.length > 0 ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      data-testid="organization-repair"
                      disabled={blockedReason !== null}
                      aria-describedby={blockedReason ? 'organization-read-blocked' : undefined}
                      onClick={startRepair}
                      className="atlas-touch-floor"
                    >
                      {t('repair')}
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <div className="grid min-w-0 gap-6 @[44rem]/organization:grid-cols-[minmax(16rem,24rem)_minmax(0,1fr)]">
                <div className="flex min-w-0 flex-col gap-2">
                  <OrganizationListHeading selection={selection} count={listCount} onShowEverything={() => select('everything')} />
                  <OrganizationList
                    groups={groups}
                    labelledBy={ORGANIZATION_LIST_HEADING_ID}
                    selectedKey={selectedRow?.key ?? null}
                    onSelect={selectRow}
                    renderHeading={renderHeading}
                    headingLabel={headingLabel}
                    renderRow={(row) => <OrganizationRow row={row} documents={documents} titleOf={titleOf} relationLabel={relationLabel} />}
                  />
                </div>
                <div className="min-w-0 @[44rem]/organization:sticky @[44rem]/organization:top-19 @[44rem]/organization:max-h-[calc(100dvh-6rem)] @[44rem]/organization:self-start @[44rem]/organization:overflow-y-auto">
                  {selectedDocument ? (
                    <OrganizationDetail
                      document={selectedDocument}
                      documents={documents}
                      marks={detailMarks}
                      differing={differingByDocument.get(selectedDocument.slug) ?? NOTHING_DIFFERS}
                      rootPath={rootPath}
                      rulingBlockedReason={rulingBlockedReason}
                      onRule={(relation, answer) => void rule(selectedDocument.slug, relation, answer, true)}
                      onShowDocument={showDocument}
                      back={fromView ? { to: fromView.back.view === 'meeting' ? 'brief' : 'report', onBack: goBack } : undefined}
                    />
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>
        <div className="pointer-events-none sticky bottom-0 z-10 h-0">
          <SourceCopyStrip scope={sources.scope} t={tLibrary} />
        </div>
      </main>
      {dockReady && agent.runtime && rootPath ? (
        <OrganizationAgentDock
          open={agent.open}
          runtime={agent.runtime}
          runtimes={agent.runtimes}
          onRuntimeChange={agent.setRuntimeId}
          vaultRoot={rootPath}
          mcpServers={agent.mcpServers}
          openingRequest={agent.openingRequest}
          sentSources={sentSources}
          onClose={closeDock}
          autoDecide={autoDecide}
          onTurnStarted={handleTurnStarted}
          onOpeningRequestUnsent={giveBackRequest}
          onTurnWorkChange={observeWork}
          onTerminalToolObservation={observeTool}
          // A read or repair this screen sent writes dozens of documents in one answer, quiet meanwhile.
          turnSilenceLimitMs={pageTurnHere || startingHere ? ORGANIZATION_TURN_SILENCE_MS : undefined}
          chatWidth={chatWidth}
        />
      ) : null}
      <AddSourcesDialog
        open={adding}
        onClose={closeAdding}
        sources={sources}
        canAdd={rootPath !== null}
        onSaveNote={saveNote}
        onOpenSources={rootPath ? () => openSourcesFolder(rootPath) : null}
      />
      <LargeCopyConfirm request={sources.confirming} onConfirm={sources.confirmCopy} onCancel={sources.cancelCopy} t={tLibrary} />
    </div>
  );
}
