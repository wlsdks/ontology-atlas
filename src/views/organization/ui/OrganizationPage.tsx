import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Building2, Copy, FilePlus2 } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import type { TalkEvent, TalkTurnCompletion, TalkTurnStart } from '@/features/agent-talk';
import { useDataSourceMode, useLocalVaultActions, useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { SourceCopyStrip } from '@/features/library';
import {
  turnScreen,
  useActiveTurn,
  useTurnStage,
  useWorkRunSnapshot,
  workRuns,
  type TurnWorkReport,
} from '@/features/work-run';
import { measureNamesByGoal } from '@/shared/lib/agent-request/organization-request';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import { useOpenWhereWaiting } from '@/shared/lib/agent-chat/open-where-waiting';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { JobList } from '@/shared/contract/organization';
import { cn } from '@/shared/lib/cn';
import { documentNotice } from '@/shared/ui/toast/document-notice';
import { compareText } from '@/shared/lib/locale-text/text-order';
import { askForJob } from '@/shared/lib/organization/job-request';
import { taughtJobs } from '@/shared/lib/organization/taught-jobs';
import { useFolderRead } from '@/shared/lib/organization/use-folder-read';
import type { OrganizationSearch } from '@/shared/lib/navigation/screen-searches';
import { readTaughtJobPreference } from '@/shared/lib/preferences/taught-job-preference';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { withinAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { hasKeptScroll, useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';
import {
  nativeOrganizationLogRead,
  nativeOrganizationMeasures,
  nativeOrganizationRestore,
  nativeOrganizationRule,
  organizationErrorCode,
  type OrganizationOverview,
  type OrganizationRuling,
  type OverviewAnswer,
  type OverviewDocument,
  type OverviewRelation,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { isOrganizationFolder } from '@/shared/lib/vault-folder/folder-contents';
import { Button, FeatureStage, PageHeaderBar, useToast, WaitStage } from '@/shared/ui';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { ACTIONS_AS_ICONS } from '@/shared/ui/layout/page-header-bar';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { Area } from '@/shared/ui/surfaces/area';
import { PAGE_FRAME, PAGE_LEDE, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';
import { ORGANIZATION_TURN_SILENCE_MS, OrganizationAgentDock, OrganizationConversationDoor, organizationDocumentWritten, organizationKeepKey, isOutsideOrganization, type OrganizationTurnWrite, stopConversationTurn, toolPathInFolder, turnToolEvents, useChatWidth, useLendsItsDock, useOrganizationAgent, useOrganizationRequestPress } from '@/widgets/agent-talk-panel';

import { AddByHandLink, holderOf, useAddSources, UnreadFilesNote } from '@/widgets/organization-claim';
import { ClosePromiseDialog, type OpenPromise, type PromiseChange } from '@/widgets/organization-hand-form';

import { composed, shownBody } from '../model/start-body';
import { buildReadSourcesRequest, sourcesToSend } from '../lib/read-sources-request';
import { buildRepairRequest, problemsToRepair } from '../lib/repair-request';
import {
  arrivalSelection,
  documentKey,
  documentsBySlug,
  isAccountPair,
  organizationCounts,
  rowRelation,
  selectionCount,
  selectionGroups,
  type GroupHeading,
  type ListRow,
  type Selection,
} from '../model/organization-lists';
import { addressOfRoom, roomOfAddress, toggleSeat } from '../model/meeting-room';
import { addressOfView, landingView, viewOfAddress, type OrganizationView } from '../model/organization-view';
import { useOrganizationChart } from '../model/use-organization-chart';
import { readDifference, type ReadDifference } from '../model/read-difference';
import { citedSources } from '@/shared/lib/organization/cited-sources';
import { rulingFailure } from '@/shared/lib/organization/ruling-failure';
import { factNames, relationLabel as labelOfRelation, type RelationWords } from '@/shared/lib/organization/relation-label';
import { holderUnread, unreadFiles } from '@/shared/lib/organization/unread-files';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import { sourcesReadInTurn } from '../model/sources-read';
import { useOpenedGone } from '../model/use-opened-gone';
import { todayStamp, useOrganizationOverview } from '../model/use-organization-overview';
import { whatToAsk } from '../model/what-to-ask';
import { OrganizationChartView } from './chart/OrganizationChartView';
import { OrganizationNoteVaultDialog } from './OrganizationNoteVaultDialog';
import { OrganizationDetail } from './OrganizationDetail';
import { useAnswerCertainty } from '../model/use-answer-certainty';
import type { BriefLineTarget } from './MeetingBriefSections';
import { OrganizationList } from './OrganizationList';
import { OrganizationMeeting } from './OrganizationMeeting';
import { OrganizationRow } from './OrganizationRow';
import { OrganizationStart } from './OrganizationStart';
import { ConnectAgent, type StartReading } from './reading-press';
import { AnswersCompared } from './by-work/AnswersCompared';
import { comparePart, type BandActs } from './by-work/BandRows';
import { OrganizationFoot } from './by-work/OrganizationFoot';
import { ORGANIZATION_LIST_HEADING_ID, OrganizationRecords } from './by-work/OrganizationRecords';
import { isPressed, OrganizationStrip, useOrganizationChips } from './by-work/OrganizationStrip';
import { knownWords } from './by-work/known-words';
import { useBandWords } from './by-work/use-band-words';
import { WorkBands } from './by-work/WorkBands';
import { useHeldBands } from '../model/use-held-bands';
import { differKey, knownKey } from '../model/work-bands';
import { jobToOpen, workToTeach } from '../model/work-to-teach';
import { OrganizationTypeGlyph } from '@/shared/ui/marks/organization-type-glyph';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

const NO_DOCUMENTS: ReadonlyMap<string, OverviewDocument> = new Map();
const NOTHING_DIFFERS: ReadonlySet<string> = new Set();
/** Below this width of the page the header's second acts keep their marks only, so the view switch keeps its line. */
/** Below this one, as beside the open conversation, the first act keeps its mark only too. */
/** The list view fills the page between the toolbar and the window's foot; only its middle scrolls. */
const BODY_FRAME = 'flex min-h-0 min-w-0 flex-1 flex-col';
const NOTHING_WAITING: readonly string[] = [];
const NOTHING_OPENED: Readonly<Record<string, boolean>> = {};
const NOTHING_READ: ReadonlySet<string> = new Set();
const NO_JOBS: JobList = { jobs: [], notRead: [] };

/** The destination's mark on the open-a-folder and empty stages. */
function OrganizationArtwork() {
  return (
    <div className="flex aspect-[2/1] items-center justify-center text-[color:var(--color-text-tertiary)]">
      <Building2 size={96} strokeWidth={1.25} aria-hidden />
    </div>
  );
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

/** The jobs taught in the folder, by name as Teach the AI has its tabs. */
async function readJobs(rootPath: string): Promise<JobList> {
  const reply = await taughtJobs(rootPath);
  if (reply.kind === 'failed') throw new Error(reply.failure.code);
  return { ...reply.value, jobs: [...reply.value.jobs].sort((a, b) => compareText(a.name, b.name)) };
}

/** A turn this page started, from its start to the end of what follows it, and what it has written so far. */
interface PageTurn {
  /** Tells this turn from the one after it. */
  serial: number;
  rootPath: string;
  kind: StartingRequest['kind'];
  /** The sources its request names, folder-relative, in its order. */
  asked: readonly string[];
  /** The same, composed. */
  sent: ReadonlySet<string>;
  /** The sent sources it has read so far. */
  read: ReadonlySet<string>;
  /** The organization documents it has written, by slug. */
  written: ReadonlySet<string>;
  /** The folder held no document when it was asked for. */
  fromEmpty: boolean;
}

/** A reading found running by a page that was closed meanwhile: which one, and whether documents stood when the page came back. */
interface FoundReading {
  rootPath: string;
  turnId: number;
  fromEmpty: boolean;
}

/** The document that stays in the detail, and what of it is marked. */
interface HeldDetail {
  slug: string;
  relation: string;
  questions?: boolean;
}

const bandRowPress = (key: string) =>
  [...window.document.querySelectorAll<HTMLElement>('[data-testid="organization-band-row"]')].find((row) => row.dataset.key === key)?.querySelector('button');
const compareTitle = (slug: string, says: string) =>
  [...window.document.querySelectorAll<HTMLElement>('[data-testid="organization-compare"]')].find((place) => place.dataset.slug === slug && place.dataset.says === says)?.querySelector<HTMLElement>('[data-compare-title]');
const detailTitle = () => window.document.querySelector<HTMLElement>('[data-testid="organization-detail-title"]');

/** A document opened from the meeting brief: where it was opened, and the room Back returns to. */
interface OpenedFromView extends BriefLineTarget {
  rootPath: string;
  back: { view: 'meeting'; room: string[] };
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
  const knownFailure = useKnownFailure();
  const focusIntent = useFocusIntent();
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status', 'manifest');
  const { markSelfWrite } = useLocalVaultActions();
  const folder = useVaultSessionIdentityScope();
  // Read per render: a memo keyed on the manifest keeps a switched-away folder alive (`vault-switch-release`).
  const organizationFolder = isOrganizationFolder(vault.manifest);
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  // A folder switching for another: the first opening keeps the open-a-folder stage, its button busy.
  const vaultLoading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  // Any other open folder is never read, and nothing here writes organization documents into it.
  const codebaseFolder = mode === 'local' && !vaultLoading && !organizationFolder;
  // One writer per folder: any turn of it, whichever screen started it, blocks both acts here.
  const activeTurn = useActiveTurn(folder);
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
  // Both requests hand the agent the shape file: a press reads, makes the file current, then sends.
  const { preparing, prepare } = useOrganizationRequestPress(rootPath);
  const running = (rootPath !== null && turnRootPath === rootPath) || activeTurn !== null || startingHere !== null || preparing;
  const { overview, failed, readNow } = useOrganizationOverview(
    mode === 'local' && !vaultLoading && organizationFolder ? rootPath : null,
    vault.manifest,
    running,
  );
  const documents = useMemo(() => (overview ? documentsBySlug(overview) : NO_DOCUMENTS), [overview]);
  const { bands: heldBands, arrangeAgain, arrived: bandArrived } = useHeldBands(rootPath, overview, documents);
  // The page's own state went with it when it was closed: the folder's turn is what is left to say so.
  const foundTurn = activeTurn?.door === 'read-sources' && pageTurnHere === null && startingHere === null ? activeTurn : null;
  const [found, setFound] = useState<FoundReading | null>(null);
  const foundHere = found !== null && found.rootPath === rootPath ? found : null;
  if (foundTurn && overview && rootPath && foundHere?.turnId !== foundTurn.id) {
    setFound({ rootPath, turnId: foundTurn.id, fromEmpty: overview.documents.length === 0 });
  }
  const foundEnded = foundHere !== null && foundTurn === null ? foundHere : null;
  useEffect(() => {
    if (!foundEnded) return;
    // It stands until the folder was read again, as a reading of the page's own does.
    void readNow().then((after) => {
      if (after) arrangeAgain(after, foundEnded.rootPath);
    }).finally(() => setFound((current) => (current === foundEnded ? null : current)));
  }, [arrangeAgain, foundEnded, readNow]);
  // While a read-the-sources request starts and runs, the page says how far it has come instead of what blocks it.
  const phase: StartReading['phase'] = startingHere !== null || activeTurn?.phase === 'running' ? 'running'
    : activeTurn?.phase === 'asking' || activeTurn?.phase === 'stopping' ? activeTurn.phase : 'ending';
  const reading: (StartReading & { fromEmpty: boolean }) | null = pageTurnHere?.kind === 'read-sources'
    ? { sent: pageTurnHere.asked, read: pageTurnHere.read, written: pageTurnHere.written.size, phase, fromEmpty: pageTurnHere.fromEmpty }
    : startingHere?.kind === 'read-sources' ? { sent: startingHere.sent, read: NOTHING_READ, written: 0, phase, fromEmpty: startingHere.before.documents.length === 0 }
      : foundHere ? { sent: null, read: NOTHING_READ, written: 0, phase, fromEmpty: foundHere.fromEmpty } : null;
  const { sources, openAdding, openSource, dialogs: addDialogs } = useAddSources({
    rootPath: mode === 'local' && organizationFolder ? rootPath : null,
    readNow,
    drops: true,
    cited: useMemo(() => citedSources(overview), [overview]),
  });
  // The vault confirm stays mounted after its first drop, so it closes with its exit.
  const [noteVaultDialog, setNoteVaultDialog] = useState(false);
  if (sources.droppedNoteVault && !noteVaultDialog) setNoteVaultDialog(true);
  const certainty = useAnswerCertainty(rootPath, overview);
  const counts = useMemo(() => (overview ? organizationCounts(overview) : null), [overview]);

  // The selection follows the arrival rule until the person picks one, per folder.
  // What the person picked, the view and the page's place wait for their return, by Back or by the menu.
  const [picked, setPicked] = useArrivalMemory<Selection | null>(rootPath && `${rootPath}:organization-selection`, null);
  // Another screen (the map's Open in Organization, a Deliverables citation) opens one document in
  // the list, with one relation marked when it names one: read once, then dropped from the address,
  // so a reload does not hold the list still.
  const arrivingDocument = search.document && overview && documents.has(search.document) ? search.document : null;
  const arrivingRelation = search.says ?? '';
  const hasWork = overview !== null && overview.workBands.length > 0;
  const selection: Selection = arrivingDocument ? 'everything'
    : ((picked === 'work' && !hasWork) || (picked === 'problems' && overview?.problems.length === 0) ? null : picked) ?? (counts ? arrivalSelection(counts, hasWork) : 'everything');
  const groups = useMemo(() => (overview && selection !== 'work' ? selectionGroups(overview, selection) : []), [overview, selection]);
  const [selectedKey, setSelectedKey] = useArrivalMemory<string | null>(rootPath && `${rootPath}:organization-row`, null);
  const rowsByKey = useMemo(() => {
    const byKey = new Map<string, ListRow>();
    for (const group of groups) for (const row of group.rows) byKey.set(row.key, row);
    return byKey;
  }, [groups]);
  // After a ruling its document stays in the detail, even once the place it was listed for is gone.
  const [heldDetail, setHeldDetail] = useArrivalMemory<HeldDetail | null>(rootPath && `${rootPath}:organization-held`, null);
  const held = useMemo(
    (): HeldDetail | null => (arrivingDocument ? { slug: arrivingDocument, relation: arrivingRelation } : heldDetail && documents.has(heldDetail.slug) ? heldDetail : null),
    [arrivingDocument, arrivingRelation, documents, heldDetail],
  );
  const firstRow = groups[0]?.rows[0] ?? null;
  const selectedRow = held ? null : (selectedKey !== null ? rowsByKey.get(selectedKey) : undefined) ?? firstRow;
  const selectedDocument = held ? documents.get(held.slug) ?? null : selectedRow?.slug ? documents.get(selectedRow.slug) ?? null : null;
  const [openedFromView, setOpenedFromView] = useArrivalMemory<OpenedFromView | null>(rootPath && `${rootPath}:organization-from-brief`, null);
  const fromView = openedFromView && openedFromView.rootPath === rootPath && !held && selectedDocument?.slug === openedFromView.slug ? openedFromView : null;
  const detailMarks = held
    ? { relation: held.relation || null, questions: held.questions ?? false }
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
    setPicked(next);
  };
  const selectRow = (key: string) => {
    setHeldDetail(null);
    setSelectedKey(key);
  };
  const showDocument = (slug: string) => {
    select('everything');
    setSelectedKey(documentKey(slug));
  };
  /** From a band: the document among the records, at what the pressed row was about. */
  const openRecord = (slug: string, says?: string) => {
    showDocument(slug);
    setHeldDetail({ slug, relation: says ?? '', questions: says === undefined });
  };

  const [openedParts, setOpenedParts] = useArrivalMemory<Readonly<Record<string, boolean>>>(rootPath && `${rootPath}:organization-opened`, NOTHING_OPENED);
  const isPartOpen = (part: string) => openedParts[part]
    ?? (heldBands !== null && ((heldBands.compared !== null && part === comparePart(heldBands.compared)) || part === `band:${heldBands.first}`));
  const togglePart = (part: string) => {
    const opens = !isPartOpen(part);
    setOpenedParts({ ...openedParts, [part]: opens });
    // The press gives its place to what it opened; the focus goes on from there.
    if (part.startsWith('band:')) focusIntent.focus(() => window.document.querySelector<HTMLElement>(`[data-band-toggle="${CSS.escape(part.slice('band:'.length))}"]`), { preventScroll: true });
    else if (opens && part.startsWith('compare:')) {
      const [, slug = '', says = ''] = part.split('\u0000');
      focusIntent.focus(() => compareTitle(slug, says), { preventScroll: true });
    }
  };

  // The address keeps the view the person switched to and, with Before a meeting, its room;
  // leaving that view keeps the room here to reopen with.
  const navigate = useNavigate({ from: '/$locale' });
  const replaceSearch = useReplaceSearch<OrganizationSearch>();
  // The menu opens Organization by its plain address: it lands on the view this folder was left on.
  const [leftOn, setLeftOn] = useArrivalMemory<OrganizationView | null>(rootPath && `${rootPath}:organization-view`, null);
  const view: OrganizationView = viewOfAddress(search, landingView(overview), leftOn);
  const isListed = useMemo(() => {
    if (!overview) return null;
    const unread = new Set(unreadFiles(overview.problems));
    return (slug: string) => documents.has(slug) || unread.has(slug);
  }, [documents, overview]);
  useOpenedGone({
    folder: rootPath,
    opened: view === 'list' && selection !== 'work' && selectedDocument ? { key: selectedDocument.slug, title: selectedDocument.title || selectedDocument.slug } : null,
    isListed,
    onGone: ({ key, title }) => toast.show(t('openedGone', { title }), 'info', undefined, { offer: documentNotice(key) }),
  });
  useEffect(() => {
    if (search.view !== undefined) setLeftOn(search.view);
  }, [search.view, setLeftOn]);
  const { chart, failed: chartFailed, readNow: readChartNow } = useOrganizationChart(rootPath, overview, view === 'chart' && !failed);
  const [keptRoomText, setKeptRoomText] = useArrivalMemory<string>(rootPath && `${rootPath}:organization-room`, '');
  const keptRoom = useMemo(() => roomOfAddress(keptRoomText), [keptRoomText]);
  const room = useMemo(() => roomOfAddress(search.room ?? (view === 'meeting' ? keptRoomText : '')), [keptRoomText, search.room, view]);
  const roomUnwritten = view === 'meeting' && search.room === undefined && keptRoomText !== '';
  useEffect(() => {
    if (search.room !== undefined) setKeptRoomText(search.room);
    // Ticks are read from the address, so a kept room goes back into it.
    else if (roomUnwritten) replaceSearch((previous) => addressOfView(previous, 'meeting', keptRoomText));
  }, [keptRoomText, replaceSearch, roomUnwritten, search.room, setKeptRoomText]);
  const writeRoom = useCallback((next: readonly string[]) => {
    replaceSearch((previous) => ({ ...previous, view: 'meeting', room: addressOfRoom(next) }));
  }, [replaceSearch]);
  // Read from the address being written, so two ticks faster than a navigation both count.
  const toggleRoomSeat = (slug: string) => {
    replaceSearch((previous) => ({ ...previous, view: 'meeting', room: addressOfRoom(toggleSeat(roomOfAddress(previous.room), slug)) }));
  };
  const switchView = (next: OrganizationView) => {
    if (next === view) return;
    replaceSearch((previous) => addressOfView(previous, next, addressOfRoom(view === 'meeting' ? room : keptRoom)));
  };
  const addToMeeting = (slug: string) => {
    const next = keptRoom.includes(slug) ? keptRoom : [...keptRoom, slug];
    replaceSearch((previous) => addressOfView(previous, 'meeting', addressOfRoom(next)));
  };
  const openBriefLine = (target: BriefLineTarget) => {
    if (!rootPath) return;
    replaceSearch((previous) => addressOfView(previous, 'list', ''));
    showDocument(target.slug);
    setOpenedFromView({ ...target, rootPath, back: { view: 'meeting', room } });
  };
  const goBack = () => {
    if (!fromView) return;
    setOpenedFromView(null);
    writeRoom(fromView.back.room);
  };

  useEffect(() => {
    if (!arrivingDocument) return;
    setPicked('everything');
    setHeldDetail({ slug: arrivingDocument, relation: arrivingRelation });
    replaceSearch((previous) => ({ ...previous, view: 'list', room: undefined, document: undefined, says: undefined }));
  }, [arrivingDocument, arrivingRelation, replaceSearch, setHeldDetail, setPicked]);
  // An address that names a document lands on it, not where the page was left.
  const [namedOnArrival] = useState(search.document !== undefined);
  const landsElsewhere = useCallback(() => namedOnArrival, [namedOnArrival]);
  const pageScroll = useKeptScroll(rootPath && `${rootPath}:organization:${view}`, undefined, landsElsewhere);
  const bandsPlace = rootPath && `${rootPath}:organization:work`;
  const bandsScroll = useKeptScroll(bandsPlace);
  const recordsPlace = rootPath && `${rootPath}:organization:records:${selection}`;
  const recordsScroll = useKeptScroll(recordsPlace, undefined, landsElsewhere);
  const listScroll = useKeptScroll(recordsPlace && `${recordsPlace}:list`, undefined, landsElsewhere);
  // The detail scrolls itself to its marked relation: only a place the person left there comes before that.
  // An address names its answer once: coming back to that document later in the visit finds the kept place.
  const arrivingAt = useRef(search.document);
  const detailSlug = selectedDocument?.slug;
  // Kept for the row that was pressed: another row of the same document names another relation to land on.
  const detailPlace = rootPath && detailSlug ? `${rootPath}:organization:detail:${detailSlug}:${detailMarks.relation ?? ''}` : null;
  const detailScroll = useKeptScroll(detailPlace, undefined, useCallback(() => {
    if (detailPlace === null) return false;
    const isArriving = arrivingAt.current === detailSlug;
    if (isArriving) arrivingAt.current = undefined;
    return isArriving || !hasKeptScroll(detailPlace);
  }, [detailPlace, detailSlug]));

  const agent = useOrganizationAgent(rootPath);
  useOpenWhereWaiting(agent.runtime ? rootPath : null, DESTINATION_ADDRESS.organization, () => agent.setOpen(true), agent.open);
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

  useLendsItsDock(agent.route === 'unavailable' && organizationFolder);
  const dockReady = agent.route === 'agent' && Boolean(agent.runtime && rootPath) && organizationFolder;
  // Detecting the agent is a moment, not a refusal; only with none set up does the screen offer the setup.
  const agentConnecting = organizationFolder && !dockReady && agent.route !== 'unavailable';
  const agentMissing = !running && !dockReady && !agentConnecting;
  const blockedReason = running ? t('turnRunning') : dockReady ? null : agentConnecting ? tConnect('connecting') : tConnect('title');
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
    const read = async (): Promise<StartingRequest> => {
      // Measures are left out of the overview; a goal's names are read so the agent reuses them, and
      // a failed read only leaves them out.
      const measures = await nativeOrganizationMeasures(rootPath, todayStamp()).catch((error: unknown) => {
        reportWebviewError('unhandledrejection', error);
        return null;
      });
      const measureNames = measureNamesByGoal(measures);
      const text = buildReadSourcesRequest({
        vaultRoot: rootPath,
        sources: toSend,
        documents: overview.documents.map((doc) => ({
          slug: doc.slug,
          type: doc.type,
          title: doc.title,
          holder: doc.type === 'role' ? holderOf(documents, doc.slug) : '',
          facts: factNames(doc.relations),
          measures: measureNames.get(doc.slug) ?? [],
        })),
        locale,
      });
      return { rootPath, kind: 'read-sources', text, shown: t('readSourcesLine', { count: toSend.length }), sent: toSend, before: overview };
    };
    void prepare(rootPath, read, send);
  };
  const repairable = overview ? problemsToRepair(overview.problems) : [];
  const startRepair = () => {
    if (!rootPath || !overview || repairable.length === 0 || blockedReason) return;
    const request: StartingRequest = { rootPath, kind: 'repair', text: buildRepairRequest({ vaultRoot: rootPath, problems: overview.problems, locale }), shown: t('repairLine', { count: repairable.length }), sent: [], before: overview };
    void prepare(rootPath, async () => request, send);
  };
  // A request the session did not start, or one the person closed the dock on, is taken back.
  const { withdraw, goesOn } = agent;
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
  const handleTurnStarted = useCallback((start: TalkTurnStart) => {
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
      changePageTurn(() => ({ serial, rootPath: startedIn, kind: pending.kind, asked: pending.sent, sent: new Set(pending.sent.map(composed)), read: new Set(), written: new Set(), fromEmpty: pending.before.documents.length === 0 }));
    }
    const turnId = startedIn
      ? workRuns.beginTurn({
          folder,
          folderName: vault.handle?.name ?? '',
          owner,
          runtimeId: start.runtimeId,
          agent: agent.runtime?.label ?? '',
          door: pending ? 'read-sources' : 'typed-organization',
          request: pending ? '' : start.text,
          startedAt: Date.now(),
          stop: () => stopConversationTurn(organizationKeepKey(startedIn, start.runtimeId)),
        })
      : null;
    const finish = async (completion: TalkTurnCompletion) => {
      const isOpen = openRootRef.current === startedIn;
      const again = isOpen && pending !== null && goesOn(openingNonce);
      // The log names only the files the turn shows it read, and only when it completed, so a
      // source that yields no claim is not offered again and one left unread is.
      const read = startedIn && isOpen && !again && pending?.kind === 'read-sources' ? sourcesReadInTurn(completion, pending.sent, startedIn) : [];
      // Logged before the turn is over: a page that came back meanwhile reads the folder at its end.
      // Unlogged, a source read this turn is offered again next time.
      if (startedIn && read.length > 0) await nativeOrganizationLogRead(startedIn, read, agentName, new Date().toISOString()).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
      if (turnId !== null && startedIn) {
        workRuns.finishTurn(turnId, { outcome: completion.outcome, events: turnToolEvents(completion), vaultRoot: startedIn }, Date.now());
      }
      setTurnRootPath((current) => (current === startedIn ? null : current));
      // A turn that ends after the folder was switched says nothing about the folder now open.
      if (!startedIn || openRootRef.current !== startedIn) return;
      if (again) {
        startingRef.current = pending;
        setStarting(pending);
      }
      if (!pending || again) {
        await readNow();
        return;
      }
      const after = await readNow();
      if (!after || openRootRef.current !== startedIn) return;
      // Shape is judged by reading: one repair turn per press, in this dock, before the sentence.
      const toRepair = problemsToRepair(after.problems);
      if (pending.kind === 'read-sources' && completion.outcome === 'completed' && toRepair.length > 0) {
        const repair: StartingRequest = { rootPath: startedIn, kind: 'repair', text: buildRepairRequest({ vaultRoot: startedIn, problems: toRepair, locale }), shown: t('repairLine', { count: toRepair.length }), sent: [], before: pending.before };
        if (await prepare(startedIn, async () => repair, send)) return;
      }
      // The sentence of what changed waits on the list; the view the person is on stays theirs. An
      // address naming no view follows the folder, so the view it showed before the read is written.
      setDifference({ rootPath: startedIn, value: readDifference(pending.before, after) });
      arrangeAgain(after, startedIn);
      const shownBefore = landingView(pending.before);
      replaceSearch((previous) => (previous.view || previous.room !== undefined ? previous : addressOfView(previous, shownBefore, '')));
    };
    // The reading line stands until the read after the turn has replaced it.
    return async (completion: TalkTurnCompletion) => {
      try {
        await finish(completion);
      } finally {
        changePageTurn((current) => (current?.serial === serial ? null : current));
      }
    };
  }, [agent.runtime?.label, agentName, arrangeAgain, changePageTurn, folder, goesOn, locale, openingNonce, owner, prepare, readNow, replaceSearch, send, t, vault.handle?.name]);

  const observeWork = useCallback((work: TurnWorkReport | null) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null) workRuns.observeTurnWork(turnId, work, Date.now());
  }, [owner]);
  /*
   * A document this page's turn writes is counted on the page, not announced by the folder's
   * change toasts: marking it as the app's own write keeps it out of them.
   */
  const quietWrite = useCallback((slug: string | null) => {
    const turn = pageTurnRef.current;
    if (!slug || !turn || turn.rootPath !== rootPath) return;
    markSelfWrite(slug);
    if (!turn.written.has(slug)) changePageTurn((current) => (current?.serial === turn.serial ? { ...current, written: new Set(current.written).add(slug) } : current));
  }, [changePageTurn, markSelfWrite, rootPath]);
  const observeTool = useCallback((event: Extract<TalkEvent, { kind: 'tool' }>) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null && rootPath) workRuns.observeTurnTool(turnId, event, rootPath);
    if (rootPath) quietWrite(organizationDocumentWritten(event, rootPath));
    // A sent source read to the end moves the stage's line from reading on to writing.
    const turn = pageTurnRef.current;
    if (!rootPath || !turn || turn.rootPath !== rootPath || turn.kind !== 'read-sources') return;
    if (event.status !== 'completed' || event.toolKind.trim().toLowerCase() !== 'read') return;
    const path = toolPathInFolder(event.rawInput, rootPath);
    if (!path || !turn.sent.has(path) || turn.read.has(path)) return;
    changePageTurn((current) => (current?.serial === turn.serial ? { ...current, read: new Set(current.read).add(path) } : current));
  }, [changePageTurn, owner, quietWrite, rootPath]);
  const isOutsidePlace = useCallback((request: OrganizationTurnWrite) => rootPath !== null && isOutsideOrganization(request, rootPath), [rootPath]);

  const unreadHolders = useMemo(() => holderUnread(overview?.problems ?? []), [overview]);
  const titleOf = useCallback((slug: string) => documents.get(slug)?.title || slug, [documents]);
  const relationLabel = useCallback((says: string) => labelOfRelation(says, t.raw('relations') as RelationWords), [t]);
  const answerLabel = useCallback(
    (says: string, answer: string) => (says === 'state' && t.has(`states.${answer}`) ? t(`states.${answer}`) : answer),
    [t],
  );

  const copyAsk = async () => {
    if (!overview) return;
    const text = whatToAsk(overview, { titleOf, relationLabel, nobodySaid: (says) => t('nobodySaidOf', { says, relation: relationLabel(says) }), nobodyNamed: t('nobodyNamed'), holderUnread: t('unread.holder'), ruledOut: (date) => t('ruledOut', { date }), namesGone: (says, values) => t('paperNamesGone', { title: values.map((value) => (documents.has(value) ? titleOf(value) : answerLabel(says, value))).join(', ') }), saidDifferently: t('meeting.betweenThem'), answerLabel });
    if (await copyText(text)) toast.show(t('copied'), 'info');
  };

  // After a changed file or a refusal the folder is read again before anything is shown.
  const commandFailed = async (error: unknown) => {
    const code = organizationErrorCode(error);
    if (code === 'organization-file-changed' || code === 'organization-hand-changed-since' || code === 'organization-ruling-refused' || code === 'organization-not-a-document') await readNow();
    const words = t(`errors.${rulingFailure(error)}`);
    const reason = code === null ? knownFailure(error) : undefined;
    toast.show(words, 'error', undefined, reason ? { description: reason } : undefined);
  };
  const rulingBlockedReason = running ? t('turnRunning') : null;
  /**
   * Rules on `slug`'s relation. The place keeps still: a band's comparison becomes the answer that
   * stands, the list keeps its document in the detail. The focus goes to what took the press's
   * place, and back to the comparison with Undo.
   */
  const rule = async (slug: string, relation: OverviewRelation, answer: OverviewAnswer, from: 'band' | 'list' | 'chart') => {
    if (!rootPath || rulingBlockedReason || ruling) return;
    const says = relation.says;
    if (from === 'list') {
      // The list holds still under the person's hand: the arrival rule no longer moves it.
      setPicked(selection);
      setHeldDetail({ slug, relation: says });
    }
    setRuling(true);
    try {
      const ruled = await withinAppWriteWindow(rootPath, () => nativeOrganizationRule(rootPath, { slug, says, answer: answer.to ?? answer.answer, shown: relation.answers.flatMap((given) => given.claimIds), today: todayStamp() }), slug);
      await readNow();
      if (!ruled) return;
      focusIntent.focus(() => (from === 'band' ? bandRowPress(knownKey(slug, says)) : null) ?? detailTitle(), { preventScroll: true });
      // Undo puts back this ruling's claims only, never an earlier ruling of the same relation.
      // The words name answers, each of which may carry several of the claims that were marked.
      const otherAnswers = relation.answers.filter((other) => other.claimIds.some((id) => ruled.claims.includes(id))).length;
      toast.show(t('ruledOutToast', { count: otherAnswers }), 'success', {
        label: t('undo'),
        onClick: () => {
          void withinAppWriteWindow(rootPath, () => nativeOrganizationRestore(rootPath, slug, ruled), slug).then(async () => {
            await readNow();
            focusIntent.focus(() => compareTitle(slug, says) ?? detailTitle(), { preventScroll: true });
          }, commandFailed);
        },
      }, { description: `${titleOf(slug)} · ${relationLabel(says)}` });
    } catch (error) {
      await commandFailed(error);
    } finally {
      setRuling(false);
    }
  };

  /** Takes back a ruling the document still holds, long after its message left; refused when its claims changed since. */
  const putBack = async (slug: string, says: string, made: OrganizationRuling, from: 'list' | 'chart') => {
    if (!rootPath || rulingBlockedReason || ruling) return;
    if (from === 'list') {
      setPicked(selection);
      setHeldDetail({ slug, relation: says });
    }
    setRuling(true);
    try {
      await withinAppWriteWindow(rootPath, () => nativeOrganizationRestore(rootPath, slug, made), slug);
      await readNow();
      focusIntent.focus(() => compareTitle(slug, says) ?? detailTitle(), { preventScroll: true });
      toast.show(t('putBackToast'), 'success', undefined, { description: `${titleOf(slug)} · ${relationLabel(says)}` });
    } catch (error) {
      await commandFailed(error);
    } finally {
      setRuling(false);
    }
  };

  // The folder is kept with the promise: one switched under the form closes it.
  const [ending, setEnding] = useState<{ rootPath: string; promise: OpenPromise; from: 'band' | 'list' | 'chart' } | null>(null);
  const roles = useMemo(() => [...documents.values()].filter(({ type }) => type === 'role').map(({ slug, title }) => ({ slug, title: title || slug })), [documents]);
  const askOutcome = ({ slug, title }: OverviewDocument, from: 'band' | 'list' | 'chart') => {
    if (rootPath) setEnding({ rootPath, promise: { slug, title: title || slug }, from });
  };
  /** After recording from the list it holds still with the promise in its detail, its new state marked, as after a ruling. */
  const promiseChanged = (change: PromiseChange) => {
    if (change === 'closed' && ending?.from === 'list') {
      setPicked(selection);
      setHeldDetail({ slug: ending.promise.slug, relation: 'state' });
    }
    return readNow();
  };

  const dockCoversPage = useViewportBelow(1280) && dockReady && agent.open;
  const hasDocuments = (overview?.documents.length ?? 0) > 0;
  const waiting = overview?.sourcesUnread ?? NOTHING_WAITING;
  const sourcesWaiting = waiting.length > 0;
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
          : shownBody({ hasDocuments, waiting: waiting.length, reading });
  const hasRows = state === 'rows';
  const startShown = state === 'empty' || state === 'sources';
  const jobs = useFolderRead(startShown ? rootPath : null, vault.manifest, readJobs, NO_JOBS);
  const stopReading = () => {
    if (startingHere) {
      if (openingNonce !== null) giveBackRequest(openingNonce);
    } else if (activeTurn) workRuns.stopRun(`turn:${activeTurn.id}`);
  };
  const meetingShown = hasRows && view === 'meeting' && rootPath !== null;
  const chartShown = hasRows && view === 'chart' && rootPath !== null;

  const readButton = (testId: string, look: 'header' | 'foot' | 'large' = 'header') => (
    <Button
      size={look === 'large' ? 'lg' : 'sm'}
      variant={look === 'foot' ? 'outline' : undefined}
      data-testid={testId}
      // From its press to the start of the turn it keeps its look and the focus.
      busy={preparing}
      disabled={blockedReason !== null || toSend.length === 0}
      aria-describedby={blockedReason ? 'organization-read-blocked' : undefined}
      onClick={startReading}
      className="gap-2"
    >
      {t('readSources')}
      {look !== 'foot' && overview && overview.sourcesUnread.length > 0 ? (
        <span data-testid="organization-unread-count" className="tabular-nums">{overview.sourcesUnread.length}</span>
      ) : null}
    </Button>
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
        {type ? <OrganizationTypeGlyph type={type} /> : null}
        <span className="min-w-0 truncate">{headingLabel(heading)}</span>
      </>
    );
  };
  const addButton = (testId: string, size: 'sm' | 'lg' = 'sm') => (
    <Button
      size={size}
      variant={size === 'sm' ? 'outline' : undefined}
      data-testid={testId}
      disabled={!rootPath}
      aria-haspopup="dialog"
      onClick={openAdding}
      title={size === 'sm' ? t('addSources') : undefined}
      className="gap-2"
    >
      <FilePlus2 size={ICON_SIZE.sm} aria-hidden />
      <span className={size === 'sm' ? ACTIONS_AS_ICONS.words : undefined}>{t('addSources')}</span>
    </Button>
  );
  const unreadNote = (className: string) => (overview ? <UnreadFilesNote problems={overview.problems} className={className} /> : null);
  const bodyShown = hasRows && !meetingShown && !chartShown;
  const canCopyAsk = counts !== null && (counts.notKnown > 0 || counts.differ > 0);
  const bandWords = useBandWords({ documents, holderUnread: unreadHolders, titleOf, relationLabel, answerLabel });
  const chips = useOrganizationChips(counts, overview?.problems.length ?? 0, hasWork, selection);
  const ruleOn = (slug: string, says: string, answer: OverviewAnswer, from: 'band' | 'list') => {
    const relation = documents.get(slug)?.relations.find((candidate) => candidate.says === says);
    if (relation) void rule(slug, relation, answer, from);
  };
  const bandActs: BandActs = {
    isOpen: isPartOpen,
    toggle: togglePart,
    blockedReason: rulingBlockedReason,
    canRecord: rootPath !== null,
    onRule: (slug, says, answer) => ruleOn(slug, says, answer, 'band'),
    onRecordOutcome: (slug) => {
      const promise = documents.get(slug);
      if (promise) askOutcome(promise, 'band');
    },
    onOpen: openRecord,
    onTeach: (band) => {
      if (!rootPath) return;
      const { path, ...handed } = workToTeach(band, {
        title: titleOf(band.slug),
        known: (row) => knownWords(band, row, bandWords),
        subject: ({ slug, says }) => bandWords.subject(slug, says, band.slug),
        answers: ({ slug, says }) => bandWords.standing(slug, says),
        list: bandWords.list,
        subjectWithAnswers: (subject, answers) => t('band.subjectAnswers', { subject, answers }),
        andMore: (subjects, count) => t('band.subjectsMore', { subjects, count }),
      });
      void navigate({ to: '/$locale/teach/', search: { work: path }, state: { workToTeach: { rootPath, ...handed } } });
    },
    onOpenTaught: (jobs) => {
      const job = rootPath && jobToOpen(jobs, readTaughtJobPreference(rootPath).used);
      if (!job) return;
      askForJob(rootPath, job.path);
      void navigate({ to: '/$locale/teach/' });
    },
  };
  /** The marked relation as its answers side by side, when they differ. */
  const marked = detailMarks.relation;
  const comparedSlug = detailSlug !== undefined && marked !== null && differingByDocument.get(detailSlug)?.has(marked) ? detailSlug : null;
  const comparedKey = comparedSlug !== null && marked !== null ? differKey(comparedSlug, marked) : '';
  const comparison = comparedSlug !== null && marked !== null ? (
    <AnswersCompared
      key={comparedKey}
      slug={comparedSlug}
      says={marked}
      subject={relationLabel(marked)}
      answers={bandWords.answers(comparedSlug, marked)}
      words={bandWords}
      blockedReason={rulingBlockedReason}
      isEarlierShown={(part) => isPartOpen(`earlier:${comparedKey}:${part}`)}
      onToggleEarlier={(part) => togglePart(`earlier:${comparedKey}:${part}`)}
      onRule={(answer) => ruleOn(comparedSlug, marked, answer, 'list')}
      onOpen={showDocument}
    />
  ) : null;

  return (
    <div ref={pageScroll} className="atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]">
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
          '@container/organization-page flex min-w-0 flex-1 flex-col text-[color:var(--color-text-primary)] outline-2 -outline-offset-4 outline-dashed outline-transparent transition-[outline-color,background-color] duration-[var(--motion-base)] ease-[var(--motion-ease)]',
          bodyShown ? 'h-full min-h-0' : 'min-h-full self-start',
          sources.over && !startShown && 'bg-[color:var(--color-indigo-a06)] outline-[color:var(--color-indigo-accent)]',
        )}
      >
        <PageHeaderBar
          title={t('title')}
          door={dockReady ? <OrganizationConversationDoor screen="organization" agent={agent} onClose={closeDock} /> : null}
          tabsTestId="organization-view-switch-slot"
          tabs={hasRows && rootPath ? (
            <SegmentedControl<OrganizationView>
              ariaLabel={t('view.label')}
              testId="organization-view-switch"
              value={view}
              onChange={switchView}
              options={[
                { value: 'list', label: t('view.list'), testId: 'organization-view-list' },
                { value: 'chart', label: t('view.chart'), testId: 'organization-view-chart' },
                { value: 'meeting', label: t('view.meeting'), testId: 'organization-view-meeting' },
              ]}
            />
          ) : undefined}
          actions={hasRows ? (
            <>
              {addButton('organization-add-sources')}
              {bodyShown ? null : (
                <>
                  <AddByHandLink rootPath={rootPath} kind="unit" size="sm" testId="organization-add-by-hand" labelClassName={ACTIONS_AS_ICONS.words} />
                  <Button variant="outline" size="sm" data-testid="organization-copy-ask" title={t('copyAsk')} disabled={!canCopyAsk} onClick={() => void copyAsk()}>
                    <Copy size={ICON_SIZE.sm} aria-hidden />
                    <span className={ACTIONS_AS_ICONS.words}>{t('copyAsk')}</span>
                  </Button>
                  {/* Who reads is missing, so the press that would read becomes the way to connect it. */}
                  {sourcesWaiting && !reading ? (agentMissing ? <ConnectAgent /> : readButton('organization-read-sources')) : null}
                </>
              )}
            </>
          ) : null}
        />
        <div className={bodyShown ? BODY_FRAME : cn(PAGE_FRAME, ((!hasRows && !startShown) || meetingShown || (chartShown && !chart)) && PAGE_STAGE_FILL)}>
          {state === 'loading' || state === 'reading' ? (
            <WaitStage
              mark="reading"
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
              action={<OpenVaultCta testId="organization-open-vault" />}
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
                <Button size="sm" data-testid="organization-read-again" onClick={() => void readNow()}>
                  {t('readAgain')}
                </Button>
              )}
            />
          ) : startShown ? (
            <>
              <p className={`max-w-prose ${PAGE_LEDE}`}>{t('lede')}</p>
              <OrganizationStart
                key={rootPath}
                rootPath={rootPath}
                agent={foundTurn?.agent || agent.runtime?.label || ''}
                agentMissing={agentMissing}
                blockedReason={preparing ? null : blockedReason}
                waiting={waiting}
                toSend={toSend}
                isBusy={running || reading !== null}
                reading={reading}
                isOver={sources.over}
                jobs={jobs}
                readPress={readButton('organization-read-sources')}
                onAdd={openAdding}
                onOpen={openSource}
                onStop={stopReading}
              />
            </>
          ) : meetingShown && rootPath ? (
            <>
            {unreadNote('pb-4')}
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
              noSeatsAction={toSend.length > 0 ? readButton('organization-meeting-read-sources', 'large') : addButton('organization-meeting-add-sources', 'lg')}
            />
            </>
          ) : chartShown && rootPath ? (
            chart ? (
              <>
              {unreadNote('pb-4')}
              <OrganizationChartView
                key={rootPath}
                chart={chart}
                rootPath={rootPath}
                holderUnread={unreadHolders}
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
                      certainty={certainty}
                      rulingBlockedReason={rulingBlockedReason}
                      onRule={(relation, answer) => void rule(document.slug, relation, answer, 'chart')}
                      onPutBack={(relation, made) => void putBack(document.slug, relation.says, made, 'chart')}
                      onRecordOutcome={() => askOutcome(document, 'chart')}
                      onShowDocument={onShowDocument}
                    />
                  ) : null;
                }}
              />
              </>
            ) : chartFailed ? (
              <FeatureStage
                data-testid="organization-chart-failed"
                art={() => <OrganizationArtwork />}
                title={t('readFailed')}
                action={(
                  <Button size="sm" data-testid="organization-chart-read-again" onClick={readChartNow}>
                    {t('readAgain')}
                  </Button>
                )}
              />
            ) : (
              <WaitStage mark="reading" delayed data-testid="organization-chart-loading" className={PAGE_WAIT_LIFT} title={t('view.chart')} />
            )
          ) : overview && counts ? (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col @container/bands">
              <OrganizationStrip chips={chips} selection={selection} onSelect={select} rootPath={rootPath} canCopy={canCopyAsk} onCopy={() => void copyAsk()} />
              {unreadNote('flex min-h-10 flex-none items-center px-6 pb-2')}
              {selection === 'work' ? (
                <Area top="bar" left="sheet" right="sheet" className="flex-1">
                  <div ref={bandsScroll} className="atlas-scroll-quiet min-h-0 flex-1 overflow-y-auto">
                    {heldBands ? <WorkBands key={rootPath} overview={overview} held={heldBands} words={bandWords} acts={bandActs} placeKey={bandsPlace} onSettled={bandArrived} /> : null}
                  </div>
                </Area>
              ) : (
                <OrganizationRecords
                  key={isAccountPair(selection) ? 'differ' : selection}
                  word={chips.find((chip) => isPressed(chip.selection, selection))?.word ?? ''}
                  count={selectionCount(counts, selection, overview.documents.length, overview.problems.length)}
                  counts={counts}
                  selection={selection}
                  onSelect={select}
                  repair={repairable.length > 0 ? { blockedReason, onStart: startRepair } : null}
                  scrollRef={recordsScroll}
                  listRef={listScroll}
                  detailRef={detailScroll}
                  list={(
                    <OrganizationList
                      groups={groups}
                      labelledBy={ORGANIZATION_LIST_HEADING_ID}
                      selectedKey={selectedRow?.key ?? (held && selection === 'everything' ? documentKey(held.slug) : null)}
                      revealsOnArrival={held !== null || namedOnArrival}
                      onSelect={selectRow}
                      renderHeading={renderHeading}
                      headingLabel={headingLabel}
                      renderRow={(row) => <OrganizationRow row={row} holderUnread={unreadHolders} documents={documents} titleOf={titleOf} relationLabel={relationLabel} />}
                    />
                  )}
                  detail={selectedDocument ? (
                    <OrganizationDetail
                      document={selectedDocument}
                      documents={documents}
                      marks={detailMarks}
                      differing={differingByDocument.get(selectedDocument.slug) ?? NOTHING_DIFFERS}
                      rootPath={rootPath}
                      certainty={certainty}
                      rulingBlockedReason={rulingBlockedReason}
                      onRule={(relation, answer) => void rule(selectedDocument.slug, relation, answer, 'list')}
                      onPutBack={(relation, made) => void putBack(selectedDocument.slug, relation.says, made, 'list')}
                      onRecordOutcome={() => askOutcome(selectedDocument, 'list')}
                      onShowDocument={showDocument}
                      back={fromView ? { to: 'brief', onBack: goBack } : undefined}
                      body={{ comparison }}
                    />
                  ) : null}
                />
              )}
              <OrganizationFoot
                rootPath={rootPath}
                agent={foundTurn?.agent || agent.runtime?.label || ''}
                agentMissing={agentMissing}
                blockedReason={preparing ? null : blockedReason}
                waiting={waiting}
                toSend={toSend}
                reading={reading}
                isRepairing={pageTurnHere?.kind === 'repair' || startingHere?.kind === 'repair'}
                difference={shownDifference}
                readPress={readButton('organization-read-sources', 'foot')}
                onOpen={openSource}
                onStop={stopReading}
              />
            </div>
          ) : null}
        </div>
        <div className="pointer-events-none sticky bottom-0 z-10 h-0">
          <SourceCopyStrip scope={sources.scope} t={tLibrary} />
        </div>
      </main>
      {dockReady && agent.runtime && rootPath ? (
        <OrganizationAgentDock
          askDoor={DESTINATION_ADDRESS.organization}
          open={agent.open}
          runtime={agent.runtime}
          runtimes={agent.runtimes}
          onRuntimeChange={agent.setRuntimeId}
          vaultRoot={rootPath}
          mcpServers={agent.mcpServers}
          openingRequest={agent.openingRequest}
          sentSources={sentSources}
          onClose={closeDock}
          isOutsidePlace={isOutsidePlace}
          onTurnStarted={handleTurnStarted}
          onOpeningRequestUnsent={giveBackRequest}
          onTurnWorkChange={observeWork}
          onTerminalToolObservation={observeTool}
          // A read or repair this screen sent writes dozens of documents in one answer, quiet meanwhile.
          turnSilenceLimitMs={pageTurnHere || startingHere ? ORGANIZATION_TURN_SILENCE_MS : undefined}
          chatWidth={chatWidth}
        />
      ) : null}
      {addDialogs}
      {ending && ending.rootPath === rootPath ? (
        <ClosePromiseDialog
          promise={ending.promise}
          roles={roles}
          rootPath={ending.rootPath}
          onChanged={promiseChanged}
          onRecorded={() => {
            setEnding(null);
            focusIntent.focus(() => (ending.from === 'band' ? bandRowPress(knownKey(ending.promise.slug, 'state')) : null) ?? detailTitle(), { preventScroll: true });
          }}
          onClose={() => setEnding(null)}
        />
      ) : null}
      {noteVaultDialog && rootPath ? (
        <OrganizationNoteVaultDialog
          handle={vault.handle ?? null}
          rootPath={rootPath}
          vault={sources.droppedNoteVault}
          busy={sources.busy}
          onClose={sources.closeNoteVault}
          onAddFiles={sources.addFiles}
          onCopy={sources.copyNoteVault}
        />
      ) : null}
    </div>
  );
}
