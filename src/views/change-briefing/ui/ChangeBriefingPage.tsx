import { useEffect, useId, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, FolderGit2, RefreshCw, Settings2 } from 'lucide-react';
import type { VaultDoc } from '@/entities/docs-vault';
import { useLocalVaultActions, useLocalVaultState, useReviewMark, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useBoundCodeFolder } from '@/features/harness-report';
import { projectSlugsOfDocs } from '@/features/project-source-binding';
import { useScheduledStage } from '@/features/work-run';
import type { SchedulesRunnerValue } from '@/features/library-rounds';
import { cutHistories, useOpenFolderRoot } from '@/features/vault-ontology';
import { topologyReturnAddress } from '@/entities/knowledge-graph';
import { Link } from '@/shared/ui/routing/link';
import type { WhichLook } from '@/shared/contract/git-history';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useKeepsOwnTalk } from '@/shared/lib/agent-chat/own-talk';
import { useFoldedList } from '@/shared/lib/navigation/use-folded-list';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import type { ReviewSearch } from '@/shared/lib/navigation/screen-searches';
import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { contentsOfFolder } from '@/shared/lib/vault-folder/folder-contents';
import { Button, Dialog, Disclosure, IconButton, PageHeaderBar, RowButton, Select, TabBar } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PageListButton } from '@/shared/ui/layout/page-list-button';
import { PAGE_FRAME, PAGE_FRAME_FORM, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';
import { WaitStage } from '@/shared/ui/status/wait-stage';
import { cn } from '@/shared/lib/cn';
import { ReadFailedStage } from '@/shared/ui/status/read-failed-stage';
import { gitBriefingRepositories, gitChangeBriefing, gitSourceBriefing, type BriefingCommit } from '@/shared/lib/git/tauri-change-briefing';
import { briefingRange, groupSourceAreas, isOfConcept, localDate, movePeriod, NOT_LOOKED_AT, periodLabel, type BriefingPeriod } from '../model/briefing-model';
import { findLatestChangeDay } from '../model/latest-change-day';
import { timelineUnit } from '../model/digest-timeline';
import { sinceRange } from '../model/since-period';
import { useBriefing } from '../model/use-briefing';
import { useLookKept } from '../model/use-look-kept';
import { useMergedPeriod, type MergedPeriod } from '../model/use-merged-period';
import { useEnclosingRepository } from '../model/use-enclosing-repository';
import { useStartProjectGit } from '../model/use-start-project-git';
import { historyRead, historySource } from '@/shared/lib/project-source/history-source';
import { useChangeDigest } from '../model/use-change-digest';
import { useReleaseReading } from '../model/use-release-reading';
import { BriefingPatch } from './sources/BriefingPatch';
import { BriefingFileList } from './sources/BriefingFileList';
import { BriefingOriginFiles } from './sources/BriefingOriginFiles';
import { BriefingNarrative, type BriefingReadingMode } from './narrative/BriefingNarrative';
import { BriefingSettings } from './BriefingSettings';
import { BriefingOverview } from './BriefingOverview';
import { CommitInventory } from './CommitInventory';
import { BriefingRepositoryStage } from './BriefingRepositoryStage';
import { RecheckSection } from './recheck/RecheckSection';
import { LastWorkSection } from './last-work/LastWorkSection';
import { useRecheckTabLabel } from './recheck/recheck-copy';
import { useRecheck } from '../model/use-recheck';
import { useLastWork } from '../model/use-last-work';
import { useOpeningTab } from '../model/use-opening-tab';
import { useReviewSteps, type StepAddress } from '../model/use-review-steps';
import { useCorrectedRows } from '../model/use-corrections';
import { useRecheckBoard } from '../model/use-recheck-board';
import { useAgentReadings } from '../model/use-agent-readings';
import { useReviewQueue } from '../model/use-review-queue';
import { fillsPage } from './recheck/asks-now';
import { ChangeDigest, EmptyDigest, type DigestSelection } from './digest/ChangeDigest';
import { PublicPullInventory } from './PublicPullInventory';
import { NoCommitsStage } from './NoCommitsStage';
import { SinceLines, SinceSteps } from './SincePeriodBar';
import { NoTagsStage } from './releases/NoTagsStage';
import { ReleasesView } from './releases/ReleasesView';
import { briefingStatus, digestPartialCount, isReadFailure, isUngranted, needsSourceChoice, releaseStatus } from '../model/briefing-status';

/** Merged so the stage's bottom breath wins over the form frame's: the repository stages share the wait's centre. */
const STAGE_FRAME = cn(PAGE_FRAME_FORM, PAGE_STAGE_FILL);

const NO_DOCS: VaultDoc[] = [];
const PERIODS: BriefingPeriod[] = ['day', 'week', 'month', 'year', 'custom'];
type BriefingSection = 'prs' | 'commits' | 'files' | 'mixed';
type Grouping = 'date' | 'release';

type ReviewTab = 'recheck' | 'unverified' | 'merged';

/**
 * The Unverified tab, drawn by the screen that owns those lines: its line count, and the tab itself
 * under Review's title and tabs. `hidden` keeps it mounted while another tab shows, and then it is
 * handed no tabs, so one set of tab ids stands in the page.
 */
interface UnverifiedTab {
  count: number | null;
  render: (frame: { title: string; tabs: ReactNode; hidden: boolean }) => ReactNode;
}

const NO_STEPS: StepAddress = {};

export function ChangeBriefingPage({ runner, addressedTab, addressedStep = NO_STEPS, addressedRead, unverified }: { runner: SchedulesRunnerValue | null; addressedTab?: ReviewSearch['view']; addressedStep?: StepAddress; addressedRead?: ReviewSearch['read']; unverified: UnverifiedTab }) {
  const t = useTranslations('changeBriefing');
  const git = useTranslations('gitBriefing');
  const review = useTranslations('prBriefing');
  const digestCopy = useTranslations('changeDigest');
  const releaseCopy = useTranslations('releases');
  const locale = useLocale();
  const vault = useLocalVaultState('handle', 'lastLoadedAt', 'manifest', 'example');
  const { open: openFolder } = useLocalVaultActions();
  const identity = useVaultSessionIdentityScope();
  const [clearedAt, setClearedAt] = useArrivalMemory('git-pr:cleared-at', 0);
  const [sourceChoice, setSourceChoice] = useArrivalMemory<string | null>("source-briefing:repository", null);
  const memory = sourceChoice ? `source-briefing:${sourceChoice}` : vault.handle ? `${identity}:change-briefing` : "source-briefing:unselected";
  const hydrated = useHydrated();
  const today = localDate(new Date());
  const [grouping, setGrouping] = useArrivalMemory<Grouping>(`${memory}:grouping`, 'date');
  const byRelease = grouping === 'release';
  const [chosenAnchor, setAnchor] = useArrivalMemory<string | null>(memory && `${memory}:anchor:${today}`, null);
  const [latest, setLatest] = useState<{ key: string; day: string | null } | null>(null);
  const steps = useReviewSteps(addressedStep);
  /** What the page shows with no step open; a step stands over it and leaves it as it is. */
  const [viewUnder, setView] = useArrivalMemory<'digest' | 'originals'>(`${memory}:view:${today}`, 'digest');
  const view = steps.key === null ? viewUnder : 'originals';
  const [originalsOpened, setOriginalsStarted] = useArrivalMemory(`${memory}:originals-started`, false);
  const originalsStarted = originalsOpened || steps.key !== null;
  /** The digest list a commit was opened from, and the control the files were. */
  const openedFromList = useRef<string | null>(null);
  const filesPress = useRef<HTMLElement | null>(null);
  const originalsButtonRef = useRef<HTMLButtonElement>(null);
  const digestRef = useRef<HTMLDivElement>(null);
  const [from, setFrom] = useArrivalMemory(memory && `${memory}:from`, chosenAnchor ?? today);
  const [to, setTo] = useArrivalMemory(memory && `${memory}:to`, chosenAnchor ?? today);
  const [custom, setCustom] = useArrivalMemory<{ from: string; to: string } | null>(memory && `${memory}:custom`, null);
  const [projectChoice, setProjectChoice] = useArrivalMemory(memory && `${memory}:project`, '');
  const [selection, setSelection] = useArrivalMemory<{ scope: string; group: string; area: string | null; path: string | null } | null>(memory && `${memory}:selection`, null);
  const [rows, setRows] = useArrivalMemory(memory && `${memory}:rows`, { files: 40, net: 40 });
  const [modeUnder, setMode] = useArrivalMemory<BriefingReadingMode>(`${memory}:reading-mode`, 'summary');
  const mode = steps.files ? 'code' : modeUnder;
  const [sectionUnder, setSection] = useArrivalMemory<BriefingSection>(`${memory}:review-section`, 'prs');
  const section = steps.files ? 'files' : steps.commit ? 'commits' : sectionUnder;
  const [publicRead, setPublicRead] = useState<AbortController | null>(null);
  const [commitActivity, setCommitActivity] = useState<{ busy: string; stop: () => void } | null>(null);
  const [mixedActivity, setMixedActivity] = useState<{ busy: string; stop: () => void } | null>(null);
  const [returnToExplanation, setReturnToExplanation] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [datesOpen, setDatesOpen] = useState(false);
  const [coverageSeat, setCoverageSeat] = useState<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const intent = useFocusIntent();
  const modesRef = useRef<HTMLDivElement>(null);
  const mixedEntryRef = useRef<HTMLButtonElement>(null);
  const mixedHeadingRef = useRef<HTMLHeadingElement>(null);
  const codeOrigin = useRef<{ mode: BriefingReadingMode; section: BriefingSection; element: HTMLElement | null } | null>(null);
  const groupRefs = useRef(new Map<string, HTMLButtonElement>());
  const evidenceRef = useRef<HTMLElement>(null);
  const patchRef = useRef<HTMLDivElement>(null);
  const filesRef = useRef<HTMLDivElement>(null);
  const layoutMarkerRef = useRef<HTMLSpanElement>(null);
  const fileScrollPositions = useRef(readArrivalMemory<Map<string, number>>('source-briefing:file-scrolls') ?? new Map<string, number>());
  const fileLimits = useRef(readArrivalMemory<Map<string, number>>('source-briefing:file-limits') ?? new Map<string, number>());
  const [showNarrowFiles, setShowNarrowFiles] = useState(false);
  const docs = useMemo(() => vault.manifest?.docs ?? [], [vault.manifest]);
  const { shape } = contentsOfFolder(vault.manifest);
  /** A README beside code is a document too, and no map or wiki a change could be matched with. */
  const hasConcepts = shape.map || shape.wiki;
  const reviews = useReviewMark();
  const recheck = useRecheck(runner);
  const board = useRecheckBoard(recheck.recheck, reviews, recheck.availability === 'measured' && !recheck.unread, useCorrectedRows(useOpenFolderRoot()));
  const agent = useAgentReadings(runner);
  const listRead = !recheck.reading && !board.readingCauses && agent.isRead;
  const queue = useReviewQueue(board, listRead, agent);
  const askedConcepts = useMemo(() => new Set(queue.heaps.flatMap(({ questions }) => questions.map(({ key }) => key))), [queue.heaps]);
  // What an agent is still to read does not wait for the person yet.
  const stillToRead = agent.handover === null ? 0 : (queue.heaps.find(({ name }) => name === 'unread')?.questions.length ?? 0);
  const recheckTab = useRecheckTabLabel(recheck, board.triage.total - stillToRead);
  /*
   * The page opens on To review (decision 11505f44); Merged is the evidence behind it, two tabs over.
   * With no tab chosen and nothing to ask there, it opens on Merged, which begins with the last work
   * (`useOpeningTab`). An address that names a tab (`?view=unverified`) opens on it and counts as the
   * folder's choice.
   */
  const [chosenTab, setTab] = useArrivalMemory<ReviewTab | null>(`${identity}:changes-tab`, null);
  const replaceSearch = useReplaceSearch<ReviewSearch>();
  useEffect(() => {
    if (addressedTab) setTab(addressedTab);
    else if (steps.key !== null) setTab('merged');
    else if (addressedRead) setTab('recheck');
  }, [addressedRead, addressedTab, setTab, steps.key]);
  /*
   * Unverified draws the tab strip in its own title bar, so a switch into or out of it remounts the
   * strip and drops a keyboard focus to the body. A switch made in the strip keeps focus on the
   * chosen tab once it is drawn selected, which an addressed tab reaches only when its address clears.
   */
  function chooseTab(next: ReviewTab) {
    const fromTabs = document.activeElement?.closest('[data-testid="changes-tabs"]') != null;
    setTab(next);
    leaveSteps();
    if (addressedTab || addressedRead) replaceSearch(({ view: _addressed, read: _read, ...rest }) => rest);
    if (!fromTabs) return;
    intent.step(() => {
      const chosen = document.getElementById(`changes-tab-${next}`);
      if (!chosen?.isConnected || chosen.getAttribute('aria-selected') !== 'true') return false;
      if (document.activeElement !== chosen) chosen.focus({ preventScroll: true });
      return true;
    });
  }
  const hasTabs = vault.handle !== null || vault.example;
  const lastWork = useLastWork();
  const opening = useOpeningTab(identity, hasTabs ? {
    asksSomething: recheck.recheck.total > 0 || board.settled > 0 || cutHistories(recheck.untold).length > 0,
    isListRead: listRead,
  } : null);
  const tab = addressedTab ?? (steps.key !== null ? 'merged' : addressedRead ? 'recheck' : chosenTab ?? opening);
  const showsRecheck = hasTabs && tab === 'recheck';
  useScheduledStage('review', showsRecheck);
  const showsUnverified = hasTabs && tab === 'unverified';
  useKeepsOwnTalk(showsUnverified);
  const isOpening = hasTabs && tab === null;
  const mainScroll = useKeptScroll<HTMLElement>(`${identity}:review:${tab}:${mode}:${steps.key ?? ''}`, mainRef);
  /* Once opened for a folder, the Unverified tab stays mounted behind the others (`UnverifiedTab`). */
  const [unverifiedOpenedFor, setUnverifiedOpenedFor] = useState<string | null>(null);
  if (showsUnverified && unverifiedOpenedFor !== identity) setUnverifiedOpenedFor(identity);
  /* Without a folder there is no map to recheck: the page is the merged history the door names. */
  const pageTitle = hasTabs ? t('title') : git('title');
  const projects = docs.filter(doc => doc.frontmatter.kind === 'project');
  const project = sourceChoice ? '' : projects.some(doc => doc.slug === projectChoice) ? projectChoice : projects[0]?.slug ?? '';
  /* The connection is recorded under the name the map gives the project: its `slug` field, which may differ from its document's path. */
  const boundSlug = projectSlugsOfDocs(projects.filter(doc => doc.slug === project))[0] ?? '';
  /* `project` is the map the changes land on; `readProject` is what the native read names, empty for a picked or enclosing repository. */
  const vaultPath = hydrated && vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const picked = hydrated ? sourceChoice : null;
  const { enclosing, untrackedProject, ask: askEnclosing, askAgain: askEnclosingAgain } = useEnclosingRepository(vaultPath, boundSlug);
  const startGit = useStartProjectGit(vaultPath, boundSlug, askEnclosingAgain);
  const target = historyRead({ picked, vault: vaultPath, project: boundSlug, enclosing });
  const root = target?.root ?? null;
  const readProject = target?.project ?? '';
  const { isOfOpenRepository } = useBoundCodeFolder();
  /** Without a project's own code folder the repository read is the one around the open folder. */
  const opensGit = !picked && (readProject === '' || isOfOpenRepository);
  const latestKey = JSON.stringify([root, readProject, today]);
  const latestDay = latest?.key === latestKey ? latest.day : undefined;
  const anchor = chosenAnchor ?? latestDay ?? today;
  const merged = useMergedPeriod(root, vault.handle && !sourceChoice ? readProject : null, memory, view === 'originals');
  const { period, choose: setPeriod } = merged;
  const since = byRelease ? null : merged.since;
  const isDeciding = !byRelease && merged.isDeciding;
  const sinceChanges = since?.changes ?? null;
  const range = since ? sinceRange(Date.parse(since.start.at), sinceChanges?.data ?? null, today) : briefingRange(period === 'since' ? 'day' : period, anchor, custom?.from, custom?.to);
  const invalidDraft = period === 'custom' && !briefingRange('custom', anchor, from, to);
  const dated = useBriefing(root, readProject, byRelease || isDeciding || sinceChanges ? null : range, vault.lastLoadedAt);
  const releases = useReleaseReading(root, readProject, byRelease, memory);
  const source = historySource({ picked, vault: vaultPath, project: boundSlug, enclosing, readStatus: byRelease ? releases.list?.status : (sinceChanges ?? dated).data?.status });
  const resolving = source.kind === 'resolving';
  useEffect(() => { if (resolving) askEnclosing(); }, [resolving, askEnclosing]);
  const isTurning = since?.isTurning ?? false;
  const shown = sinceChanges ?? dated;
  const data = byRelease ? releases.span : isTurning ? null : shown.data;
  const loading = byRelease ? releases.spanLoading : isDeciding || isTurning || shown.loading;
  const error = byRelease ? releases.spanError : !isTurning && shown.error;
  const refresh = byRelease ? releases.refresh : () => { since?.refresh(); dated.refresh(); };
  /* A read not bound to one project is of a repository every project here may lie in. */
  const { conceptGroups, conceptTitles, conceptDomains, digest, hasWork } = useChangeDigest(data, sourceChoice ? NO_DOCS : docs, locale, readProject ? project : null, vaultPath, { digest: view === 'digest', files: section === 'files' });
  const grouped = section === 'files' ? conceptGroups : null;
  const scopeKey = JSON.stringify([root, readProject, range?.startEpoch, range?.endEpoch, data?.snapshot, data?.head, data?.base, data?.tip]);
  const openedCommit = steps.commit === undefined ? undefined : data?.commits.find(commit => commit.hash === steps.commit);
  const originPaths = steps.files === 'prs' ? data?.commits.flatMap(commit => commit.paths) : steps.files ? openedCommit?.paths : undefined;
  const activeFileOrigin = originPaths && { kind: steps.files === 'prs' ? 'prs' as const : 'commits' as const, paths: [...new Set(originPaths)] };
  const [commitExplainUnder, setCommitExplain] = useArrivalMemory(`${scopeKey}:commit-explain`, false);
  const commitExplain = commitExplainUnder && steps.commit === undefined;
  const [commitExplainStarted, setCommitExplainStarted] = useArrivalMemory(`${scopeKey}:commit-explain-started`, false);
  const [mixedStarted, setMixedStarted] = useArrivalMemory(`${scopeKey}:mixed-started`, false);
  const current = data && selection?.scope === scopeKey ? selection : null;
  const selected = grouped?.groups.find(group => group.id === current?.group);
  const areas = selected?.id === 'unmapped' ? groupSourceAreas(selected) : [];
  const readingGroup = areas.find(area => area.id === current?.area) ?? selected;
  const selectedGroup = selected?.id;
  useEffect(() => {
    const marker = layoutMarkerRef.current;
    if (!marker || !current?.path || section !== 'files') return;
    let wide = marker.getBoundingClientRect().width === 0;
    let owner: 'files' | 'back' | 'patch' | null = null;
    const updateOwner = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement) || target === document.body) return;
      owner = filesRef.current?.contains(target) ? 'files' : target.hasAttribute('data-return-files') ? 'back' : patchRef.current?.contains(target) ? 'patch' : null;
    };
    const rememberFocus = (event: FocusEvent) => updateOwner(event.target);
    updateOwner(document.activeElement);
    document.addEventListener('focusin', rememberFocus);
    const observer = new ResizeObserver(() => {
      const nextWide = marker.getBoundingClientRect().width === 0;
      if (wide === nextWide) return;
      wide = nextWide;
      if (!wide && !showNarrowFiles && owner === 'files') {
        patchRef.current?.querySelector<HTMLButtonElement>('[data-return-files]')?.focus({ preventScroll: true });
      } else if ((wide && owner === 'back') || (!wide && showNarrowFiles && (owner === 'patch' || owner === 'back'))) {
        (filesRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? filesRef.current?.querySelector<HTMLElement>('input[type="search"]'))?.focus({ preventScroll: true });
      }
    });
    observer.observe(marker);
    return () => { observer.disconnect(); document.removeEventListener('focusin', rememberFocus); };
  }, [selectedGroup, current?.path, section, showNarrowFiles]);
  const [fileQueries, setFileQueries] = useArrivalMemory<Record<string, string>>(`${memory}:${range?.startEpoch}:${range?.endEpoch}:file-queries`, {});
  const queryKey = JSON.stringify([scopeKey, selected?.id ?? '', current?.area ?? '']);
  const fileQuery = fileQueries[queryKey] ?? '';
  const needle = fileQuery.trim().toLowerCase();
  const matchingPaths = (readingGroup?.paths ?? []).filter(path => !needle || path.toLowerCase().includes(needle));
  const title = (slug: string) => {
    const doc = projects.find(item => item.slug === slug);
    const display = doc?.frontmatter[`display_${locale}`];
    return typeof display === 'string' ? display : doc?.title ?? slug;
  };
  const [positions, setPositions] = useArrivalMemory<Partial<Record<BriefingReadingMode, number>>>(`${memory}:${range?.startEpoch}:${range?.endEpoch}:scroll`, {});
  const explanationMode = mode === 'code' ? 'summary' : mode;
  const repositoryMemory = data ? `${JSON.stringify(['source-narrative', data.sourceRoot, data.snapshot, range ? `${range.start} – ${range.end}` : ''])}:repository` : null;
  const [repository, setRepository] = useArrivalMemory(repositoryMemory, '');
  const codeHeadingRef = useRef<HTMLHeadingElement>(null);
  function changePeriod(next: MergedPeriod) {
    if (next === 'custom' && !custom) {
      const initial = { from: range?.start ?? anchor, to: range?.end ?? anchor };
      setFrom(initial.from);
      setTo(initial.to);
      setCustom(initial);
    }
    setPeriod(next);
    setDatesOpen(next === 'custom');
  }
  function changeMode(next: BriefingReadingMode) {
    if (next === modeUnder) return;
    setPositions({ ...positions, [modeUnder]: mainRef.current?.scrollTop ?? 0 });
    setMode(next);
    intent.step(() => {
      if (mainRef.current) mainRef.current.scrollTop = positions[next] ?? 0;
      return true;
    });
  }
  function changeSection(next: BriefingSection) {
    if (steps.key !== null) { openOriginals(); leaveSteps(); }
    setSection(next);
    if (next === 'files') { setReturnToExplanation(false); changeMode('code'); }
    else if ((next === 'commits' || next === 'mixed') && modeUnder === 'code') changeMode(codeOrigin.current?.mode === 'sources' ? 'sources' : 'summary');
  }
  function openOriginalFiles(of: 'prs' | 'commit') {
    filesPress.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    steps.openFiles(of);
  }
  /** Leaves the open steps for a place the person chose, which keeps the focus its own press gave it. */
  function leaveSteps() {
    if (steps.key === null) return;
    choseElsewhere.current = true;
    steps.leave();
  }
  const choseElsewhere = useRef(false);
  /* Each step is entered and left by its own press or by Back alike, so the focus follows the address. */
  const stood = useRef<StepAddress | null>(null);
  useEffect(() => {
    const before = stood.current;
    const now = { commit: steps.commit, files: steps.files };
    stood.current = now;
    if (before === null || (before.commit === now.commit && before.files === now.files)) return;
    if (choseElsewhere.current) { choseElsewhere.current = false; return; }
    const inMain = (selector: string) => mainRef.current?.querySelector<HTMLElement>(selector);
    if (now.files) return intent.focus(() => inMain('[data-origin-files-heading]'));
    if (before.files) return intent.step(() => {
      const pressed = filesPress.current;
      const back = pressed?.isConnected && !pressed.closest('[hidden]') ? pressed : inMain(now.commit ? '[data-commit-reader]' : '[data-testid="briefing-prs"]');
      back?.focus({ preventScroll: true });
      return true;
    });
    if (now.commit) return intent.focus(() => inMain('[data-commit-reader]'), { preventScroll: true });
    const hash = CSS.escape(before.commit ?? '');
    intent.step(() => {
      const list = openedFromList.current;
      const row = viewUnder === 'originals' ? inMain(`[data-commit-hash="${hash}"]`) : digestRef.current?.querySelector<HTMLElement>(`${list ? `[data-digest-list="${CSS.escape(list)}"] ` : ''}[data-change-hash="${hash}"]`);
      (row ?? originalsButtonRef.current)?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: 'nearest' });
      return true;
    });
  }, [intent, steps.commit, steps.files, viewUnder]);
  function openCode() {
    codeOrigin.current = { mode, section, element: document.activeElement instanceof HTMLElement ? document.activeElement : null };
    setReturnToExplanation(true);
    setSection('files');
    changeMode('code');
    intent.focus(codeHeadingRef, { scroll: { block: 'start' } });
  }
  function closeCode() {
    const origin = codeOrigin.current;
    setSection(origin?.section === 'mixed' ? 'mixed' : 'commits');
    changeMode(origin?.mode === 'sources' ? 'sources' : 'summary');
    codeOrigin.current = null;
    setReturnToExplanation(false);
    intent.step(() => {
      if (origin?.element?.isConnected && !origin.element.closest('[hidden]')) origin.element.focus();
      else modesRef.current?.querySelector<HTMLElement>('[data-testid="briefing-source-browser"]')?.focus();
      return true;
    });
  }
  function refreshCode() {
    modesRef.current?.querySelector<HTMLElement>('[data-testid="briefing-source-browser"]')?.focus({ preventScroll: true });
    if (mainRef.current) mainRef.current.scrollTop = 0;
    refresh();
  }
  const entryRef = useRef<string | null>(null);
  function chooseGroup(id: string, area?: string) {
    if (!data) return;
    entryRef.current = area ? `area:${area}` : id;
    setSelection({ scope: scopeKey, group: id, area: area ?? null, path: null });
    setShowNarrowFiles(false);
    setRows({ files: fileLimits.current.get(JSON.stringify([scopeKey, id, area ?? ''])) ?? 40, net: 40 });
    intent.focus(evidenceRef, { scroll: { block: 'start' } });
  }
  function back() {
    if (!current) return;
    const target = entryRef.current ?? (current.area ? 'area:' + current.area : current.group);
    const group = current.group;
    setSelection(null);
    intent.focus(() => groupRefs.current.get(target) ?? groupRefs.current.get(group));
  }
  function chooseArea(area: string | null) {
    if (!selected) return;
    setSelection({ scope: scopeKey, group: selected.id, area, path: null });
    setRows({ files: fileLimits.current.get(JSON.stringify([scopeKey, selected.id, area ?? ''])) ?? 40, net: 40 });
    setShowNarrowFiles(false);
  }
  function revealSelectedFile() {
    const list = filesRef.current?.querySelector<HTMLElement>('[data-testid="briefing-file-list"]');
    const selectedFile = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!list || !selectedFile) return;
    const bounds = list.getBoundingClientRect();
    const row = selectedFile.getBoundingClientRect();
    if (row.top < bounds.top) list.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
  }
  function changeFileQuery(value: string) {
    const query = value.trim().toLowerCase();
    const matches = (readingGroup?.paths ?? []).filter(path => !query || path.toLowerCase().includes(query));
    const index = matches.indexOf(current?.path ?? '');
    const limit = Math.max(40, Math.ceil((index + 1) / 40) * 40);
    setFileQueries({ ...fileQueries, [queryKey]: value });
    fileLimits.current.set(queryKey, limit);
    writeArrivalMemory('source-briefing:file-limits', fileLimits.current);
    setRows({ ...rows, files: limit });
    fileScrollPositions.current.set(queryKey, 0);
    const list = filesRef.current?.querySelector<HTMLElement>('[data-testid="briefing-file-list"]');
    if (list) list.scrollTop = 0;
    if (!query && index >= 0) intent.step(() => { revealSelectedFile(); return true; });
  }
  function choosePath(path: string, direction?: 'previous' | 'next') {
    if (!data || !selected) return;
    setShowNarrowFiles(false);
    const index = matchingPaths.indexOf(path);
    if (index >= rows.files) {
      const limit = Math.ceil((index + 1) / 40) * 40;
      fileLimits.current.set(queryKey, limit);
      writeArrivalMemory('source-briefing:file-limits', fileLimits.current);
      setRows({ ...rows, files: limit });
    }
    setSelection({ scope: scopeKey, group: selected.id, area: current?.area ?? null, path });
    intent.step(() => {
      revealSelectedFile();
      const action = direction ? patchRef.current?.querySelector<HTMLButtonElement>(`[data-file-direction="${direction}"]`) : null;
      if (action && !action.disabled) action.focus({ preventScroll: true });
      else patchRef.current?.focus({ preventScroll: true });
      patchRef.current?.scrollIntoView({ block: 'start' });
      return true;
    });
  }
  function openFilePicker() {
    const index = matchingPaths.indexOf(current?.path ?? '');
    const limit = Math.max(rows.files, Math.ceil((index + 1) / 40) * 40);
    fileLimits.current.set(queryKey, limit);
    writeArrivalMemory('source-briefing:file-limits', fileLimits.current);
    setRows({ ...rows, files: limit });
    setShowNarrowFiles(true);
    intent.step(() => {
      const selectedFile = filesRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
      (selectedFile ?? filesRef.current?.querySelector<HTMLElement>('button') ?? filesRef.current?.querySelector<HTMLElement>('input[type="search"]'))?.focus({ preventScroll: true });
      selectedFile?.scrollIntoView({ block: 'center' });
      if (!selectedFile) filesRef.current?.scrollIntoView({ block: 'start' });
      return true;
    });
  }
  function showMore(kind: keyof typeof rows, event: MouseEvent<HTMLButtonElement>) {
    const container = event.currentTarget.parentElement;
    const before = rows[kind];
    if (kind === 'files') {
      fileLimits.current.set(queryKey, before + 40);
      writeArrivalMemory('source-briefing:file-limits', fileLimits.current);
    }
    setRows({ ...rows, [kind]: rows[kind] + 40 });
    intent.focus(() => container?.querySelectorAll<HTMLElement>('[data-control="row"]')[before], { preventScroll: true });
  }
  const isHistoryCut = digestPartialCount(data) === 'history-cut';
  const validData = data && (data.status === 'measured' || data.status === 'partial');
  /* While the folder's work tree is asked for, the bound read's `no-source` is not the answer yet. */
  const status = resolving ? 'loading' : byRelease ? releaseStatus(root, releases) : briefingStatus({ root, hasRange: Boolean(range), error, loading, data });
  /* The summary counts work, so a period with only Atlas's own commits is as empty there as one with none. */
  const summaryStatus = status === null && !byRelease && data?.status === 'measured' && !hasWork ? 'empty' : status;
  const readHistory = (start: number, end: number) => !root ? Promise.resolve(null) : readProject ? gitChangeBriefing(root, readProject, start, end) : gitSourceBriefing(root, start, end);
  const seekingLatest = !byRelease && !since && chosenAnchor === null && period === 'day' && latestDay === undefined && summaryStatus === 'empty';
  useEffect(() => {
    if (!seekingLatest || !root) return;
    let cancelled = false;
    const read = (start: number, end: number) => readProject ? gitChangeBriefing(root, readProject, start, end) : gitSourceBriefing(root, start, end);
    void findLatestChangeDay(read, today).then(day => { if (!cancelled) setLatest({ key: latestKey, day }); }, () => { if (!cancelled) setLatest({ key: latestKey, day: null }); });
    return () => { cancelled = true; };
  }, [seekingLatest, root, readProject, today, latestKey]);
  const isNothingNew = since !== null && data !== null && summaryStatus === 'empty';
  /* The person is taken to have seen the newest commit of the list drawn: the latest look's, or any day's on a first visit. */
  const tellsNews = !byRelease && (since ? since.which === 'latest' : merged.isFirstVisit);
  const isListDrawn = view === 'digest' && Boolean(validData) && !loading && !seekingLatest && (digest !== null || summaryStatus === 'empty');
  const isLookKept = useLookKept(tab === 'merged' && vaultPath && merged.line ? { vaultPath, line: merged.line, tip: tellsNews && isListDrawn ? data?.head ?? null : null } : null);
  const [pullRepository, setPullRepository] = useState<{ scope: string; repository: string | null } | null>(null);
  const wantsPullLinks = Boolean(digest?.groups.some(group => group.changes.some(change => change.number !== null)));
  useEffect(() => {
    if (!wantsPullLinks || !data) return;
    let cancelled = false;
    void gitBriefingRepositories(data).then(list => { if (!cancelled) setPullRepository({ scope: scopeKey, repository: list.length === 1 ? list[0] : null }); }, () => { if (!cancelled) setPullRepository({ scope: scopeKey, repository: null }); });
    return () => { cancelled = true; };
  }, [wantsPullLinks, data, scopeKey]);
  const githubRepository = pullRepository?.scope === scopeKey ? pullRepository.repository : null;
  const clockFormat = new Intl.DateTimeFormat(locale, !byRelease && (since ? range?.start === range?.end : period === 'day') ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { month: 'short', day: 'numeric' });
  const formatTime = (committedAt: string) => { const at = new Date(committedAt); return Number.isNaN(at.getTime()) ? '' : clockFormat.format(at); };
  function readAgain() {
    setLatest(null);
    refresh();
  }
  async function goLatest() {
    const day = latestDay !== undefined ? latestDay : await findLatestChangeDay(readHistory, today);
    setLatest({ key: latestKey, day });
    if (!day) return;
    if (period === 'custom' || period === 'since') setPeriod('day');
    setAnchor(day);
  }
  function openOriginals() {
    setOriginalsStarted(true);
    setView('originals');
  }
  function backToSummary() {
    setView('digest');
    if (steps.key !== null) return steps.leave();
    intent.focus(originalsButtonRef, { preventScroll: true });
  }
  function openChange(commit: BriefingCommit) {
    openedFromList.current = document.activeElement?.closest('[data-digest-list]')?.getAttribute('data-digest-list') ?? null;
    steps.openCommit(commit.hash);
  }
  const isGoneFromPeriod = steps.commit !== undefined && Boolean(validData) && !loading && !seekingLatest && openedCommit === undefined;
  const { drop: dropSteps } = steps;
  useEffect(() => { if (isGoneFromPeriod) dropSteps(); }, [isGoneFromPeriod, dropSteps]);
  const [digestSelection, setDigestSelection] = useArrivalMemory<DigestSelection>(`${scopeKey}:digest-selection`, { group: null, change: null, shown: {} });
  /** `ungranted` is the repository already read here: choosing it again grants it and reads it, no other change. */
  async function chooseRepository(ungranted?: string) {
    const path = await pickTauriSourceDirectory(git('chooseRepository'));
    if (!path) {
      mainRef.current?.querySelector<HTMLButtonElement>('[data-briefing-choose]')?.focus({ preventScroll: true });
      return;
    }
    if (path !== ungranted) {
      setSourceChoice(path);
      setSection('prs');
      setCommitExplain(false);
      setMode('summary');
    }
    refresh();
  }
  const tabs = hasTabs ? <nav data-testid="changes-tabs" className="flex min-w-0">
    <TabBar placement="toolbar" idPrefix="changes" ariaLabel={t('tabs.label')} activeKey={tab ?? ''} onSelect={key => chooseTab(key === 'merged' || key === 'unverified' ? key : 'recheck')} onReselect={() => { if (tab) chooseTab(tab); }}
      items={[
        { key: 'recheck', label: recheckTab, testId: 'changes-tab-recheck' },
        { key: 'unverified', label: unverified.count === null ? t('tabs.unverifiedUncounted') : t('tabs.unverified', { count: unverified.count }), testId: 'changes-tab-unverified' },
        { key: 'merged', label: merged.newCount > 0 ? t('tabs.mergedNew', { count: merged.newCount }) : t('tabs.merged'), testId: 'changes-tab-merged' },
      ]} />
  </nav> : undefined;
  const unverifiedTab = hasTabs && (showsUnverified || unverifiedOpenedFor === identity)
    ? unverified.render({ title: pageTitle, tabs: showsUnverified ? tabs : null, hidden: !showsUnverified })
    : null;
  /* The Unverified tab stands first in one fragment, so switching tabs never remounts it. */
  const withUnverified = (briefing: ReactNode) => <>{unverifiedTab}{showsUnverified ? null : briefing}</>;
  const questionListId = useId();
  const questionList = useFoldedList(true, '[data-review-row]');
  const reviewConcept = (id: string) => {
    queue.choose(id);
    chooseTab('recheck');
  };
  /* Its list and what is chosen there fill the page, and each scrolls on its own. */
  const isAsking = showsRecheck && !isOpening && fillsPage(recheck, board, queue, agent);
  const listButton = isAsking ? <PageListButton list={questionList} controls={questionListId} name="waiting" count={queue.listed.length} /> : undefined;
  const settingsButton = <IconButton label={git('briefingSettings')} data-testid="briefing-settings" onClick={event => { event.currentTarget.focus({ preventScroll: true }); setSettingsOpen(true); }}>
    <Settings2 size={16} aria-hidden />
  </IconButton>;
  const openingPanel = <div className={cn(PAGE_STAGE_FILL, 'relative')}>
    <WaitStage mark="reading" delayed data-testid="changes-opening" className={PAGE_WAIT_LIFT} title={t('recheck.listReading')} />
  </div>;
  const recheckPanel = isOpening ? openingPanel : <div role="tabpanel" id="changes-tabpanel-recheck" aria-labelledby="changes-tab-recheck" className={isAsking ? 'flex min-h-0 flex-1 flex-col' : cn(PAGE_FRAME, 'flex flex-1 flex-col pt-0 md:pt-0')}>
    <RecheckSection reading={recheck} board={board} queue={queue} agent={agent} runner={runner} addressedRead={addressedRead} list={questionList} listId={questionListId} onOpenFolder={vault.example ? null : () => void openFolder()} onSeeMerged={() => chooseTab('merged')} />
  </div>;
  /* Merged's panel, named by its tab only when the page has tabs. */
  const mergedPanel = hasTabs ? { role: 'tabpanel', id: 'changes-tabpanel-merged', 'aria-labelledby': 'changes-tab-merged' } : {};
  /* The exported HTML cannot know the folder, so it holds the frame and no stage: the folder-less stage would flash at a restored one. */
  if (!hydrated) return withUnverified(<main ref={mainRef} id="main" data-briefing-surface className="flex min-h-full flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]">
    <PageHeaderBar title={pageTitle} />
    <div className={STAGE_FRAME} />
  </main>);
  /* The example is held in memory with no repository behind it: To recheck reads its documents, and the digest has no history to read. */
  if (vault.example) return withUnverified(<main ref={mainRef} id="main" data-briefing-surface data-briefing-example className={cn(isAsking ? 'h-full min-h-0 overflow-hidden' : 'min-h-full', 'flex flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]')}>
    <PageHeaderBar title={pageTitle} tabs={tabs} list={listButton} />
    {showsRecheck || isOpening ? recheckPanel : <div {...mergedPanel} className={`${PAGE_FRAME} flex flex-1 flex-col gap-10`}>
      <section aria-labelledby="change-digest-title" className="space-y-3">
        <h2 id="change-digest-title" data-testid="change-digest-title" className="text-title font-[var(--font-weight-strong)]">{t('digestTitle')}</h2>
        <p data-testid="change-example-no-history" className="max-w-[72ch] text-body text-[color:var(--color-text-secondary)]">{t('recheck.exampleNoHistory')}</p>
      </section>
    </div>}
  </main>);
  if (!root && !resolving) return withUnverified(<main ref={mainRef} id="main" data-briefing-surface className={cn(isAsking ? 'h-full min-h-0 overflow-hidden' : 'min-h-full', 'flex flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]')}>
    <PageHeaderBar title={pageTitle} tabs={tabs} list={listButton} actions={settingsButton} />
    {showsRecheck || isOpening ? recheckPanel : <div {...mergedPanel} className={STAGE_FRAME}>
      <BriefingRepositoryStage vaultHandle={vault.handle ?? null} projectSlug={boundSlug || null} docs={docs} onConnected={refresh} untrackedProject={untrackedProject} startGit={startGit} onChoose={() => void chooseRepository()} />
    </div>}
    <BriefingSettings showFolderEntry={!vault.handle} open={settingsOpen} close={() => setSettingsOpen(false)} repository={repository} onCleared={() => setClearedAt(Date.now())} />
  </main>);
  /* The control pressed has nowhere left to go, so the focus passes to the arrow that leads back. */
  const turnLook = (which: WhichLook) => {
    merged.turn(which);
    intent.focus(() => mainRef.current?.querySelector<HTMLElement>(`[data-look="${which === 'before' ? 'latest' : 'before'}"]`));
  };
  const moveAnchor = (direction: number) => { if (period !== 'since') setAnchor(movePeriod(period, anchor, direction)); };
  const groupingControl = <SegmentedControl<Grouping> className="-my-0.5" size="md" ariaLabel={releaseCopy('grouping')} value={grouping} onChange={setGrouping} testId="change-grouping"
    options={[{ value: 'date', label: releaseCopy('byDate') }, { value: 'release', label: releaseCopy('byRelease') }]} />;
  const periodBar = <section aria-label={t('period')} className="flex min-w-0 flex-wrap items-center gap-2">
    {groupingControl}
    {since && <SinceSteps since={since} today={today} onTurn={turnLook} />}
    {!byRelease && !since && <div className="flex min-h-8 min-w-0 items-center gap-1 basis-auto">
      {period !== 'custom' && <IconButton label={t('previous')} onClick={() => moveAnchor(-1)}><ChevronLeft size={16} /></IconButton>}
      <p data-testid="briefing-range" className="min-w-0 break-words px-1 text-title font-[var(--font-weight-strong)]">{range && period !== 'since' ? periodLabel(period, range, locale, today) : t('invalidRange')}</p>
      {period !== 'custom' && <IconButton label={t('next')} onClick={() => moveAnchor(1)}><ChevronRight size={16} /></IconButton>}
    </div>}
    {!byRelease && <Select size="md" ariaLabel={t('period')} value={period} onChange={value => changePeriod(value as MergedPeriod)} options={[...(merged.canSince ? [{ value: 'since', label: t('sinceLook') }] : []), ...PERIODS.map(value => ({ value, label: t(value) }))]} />}
    {since && isNothingNew && (since.which === 'latest' && since.look.hasBefore ? <Button variant="ghost" size="sm" onClick={() => turnLook('before')}>{t('since.seenBefore')}</Button>
      : latestDay !== null && <Button variant="ghost" size="sm" onClick={() => void goLatest()}>{digestCopy('goLatest')}</Button>)}
    {!byRelease && !since && <>
    <IconButton label={t('chooseDates')} aria-haspopup="dialog" aria-expanded={datesOpen} onClick={event => { event.currentTarget.focus({ preventScroll: true }); setDatesOpen(true); }}><CalendarDays size={16} /></IconButton>
    {period !== 'custom' && range && (today < range.start || today > range.end) && <Button variant="ghost" size="sm" onClick={() => setAnchor(today)}>{t('today')}</Button>}
    </>}
    <IconButton label={t('refresh')} onClick={readAgain}><RefreshCw size={16} /></IconButton>
  </section>;
  const digestStatus = byRelease ? null : seekingLatest ? 'loading' : summaryStatus === 'empty' ? null : summaryStatus;
  const repositoryName = (sourceChoice ?? (data?.sourceRoot || (readProject ? null : root)))?.split('/').at(-1);
  /* The bar already says the folder's name: a repository of the same name is not said again, only the way to another. */
  const crumbRepository = repositoryName && repositoryName !== vault.handle?.name ? repositoryName : null;
  /* With no repository, or one this Mac has not granted, there is no period to move through: the page is the stage that chooses one,
     with no scroll padding under it, so it shares the wait's centre. */
  const sourceMissing = (status === 'noSource' || isUngranted(status)) && !seekingLatest;
  const ungrantedRoot = isUngranted(status) ? data?.sourceRoot || releases.list?.sourceRoot : undefined;
  return withUnverified(<main ref={mainScroll} id="main" data-briefing-surface className={cn('flex h-full min-h-0 scroll-pt-[calc(var(--app-title-bar-height)+var(--page-header-below,0px))] flex-col overflow-y-auto bg-[color:var(--color-canvas)] text-body text-[color:var(--color-text-primary)]', isAsking ? 'overflow-hidden' : !sourceMissing && 'pb-8')}>
    <PageHeaderBar
      title={pageTitle}
      tabs={tabs}
      list={listButton}
      meta={sourceMissing || showsRecheck || isOpening ? undefined : <span className="flex items-baseline">
        <Button variant="ghost" size="sm" aria-label={repositoryName ? `${repositoryName}, ${git('changeRepository')}` : undefined} onClick={() => void chooseRepository()}>{crumbRepository ?? git(repositoryName ? 'changeRepository' : 'chooseRepository')}</Button>
      </span>}
      actions={<>
        {sourceMissing || showsRecheck || isOpening ? null : <Button ref={originalsButtonRef} variant="ghost" size="sm" aria-pressed={view === 'originals'} data-testid="change-originals" onClick={view === 'originals' ? backToSummary : openOriginals}>{digestCopy('originals')}</Button>}
        {settingsButton}
      </>}
    />
    {/* The stage takes the page's one stage frame, as every other first-run stage does, so it fits a 720-high window. */}
    {(showsRecheck || isOpening) && recheckPanel}
    <div {...mergedPanel} hidden={showsRecheck || isOpening} className="flex flex-1 flex-col">
    <div ref={digestRef} hidden={view !== 'digest'} className={sourceMissing ? STAGE_FRAME : `${PAGE_FRAME} flex flex-1 flex-col gap-10`}>
      {view === 'digest' && !sourceMissing && !isDeciding && <div className={since ? 'space-y-2' : 'space-y-3'}>
        <h2 data-testid="change-digest-title" className={hasTabs ? 'sr-only' : 'text-title font-[var(--font-weight-strong)]'}>{t('digestTitle')}</h2>
        {periodBar}
        {since && <SinceLines since={since} isEmpty={isNothingNew} opensGit={since.look.isOfOpenRepository} />}
        {!byRelease && merged.isFirstVisit && <p role="status" data-testid="since-first" className="min-h-5 text-body text-[color:var(--color-text-tertiary)] [word-break:keep-all]">{isLookKept ? t('since.first') : null}</p>}
      </div>}
      {view === 'digest' && sourceMissing && <BriefingRepositoryStage vaultHandle={vault.handle ?? null} projectSlug={boundSlug || null} docs={docs} onConnected={refresh} ungrantedRoot={ungrantedRoot} newerGrants={status === 'sourceUngrantedNewer'} untrackedProject={ungrantedRoot ? null : untrackedProject} startGit={startGit} onChoose={() => void chooseRepository(ungrantedRoot)} onChooseOther={() => void chooseRepository()} />}
      {view === 'digest' && digestStatus === 'loading' && <div className={`${PAGE_STAGE_FILL} relative`}>
        <WaitStage mark="reading" delayed data-testid="briefing-status" className={PAGE_WAIT_LIFT} title={t('loading')} />
      </div>}
      {view === 'digest' && !sourceMissing && digestStatus && isReadFailure(digestStatus) && <div className={PAGE_STAGE_FILL}>
        <ReadFailedStage data-testid="briefing-status" data-briefing-failure={digestStatus} title={t(`failed.${digestStatus}.title`)} body={t(`failed.${digestStatus}.body`)}
          action={needsSourceChoice(digestStatus)
            ? { label: git('chooseRepository'), onClick: () => void chooseRepository(), icon: <FolderGit2 size={ICON_SIZE.md} aria-hidden /> }
            : { label: t('retry'), onClick: readAgain, icon: <RefreshCw size={ICON_SIZE.md} aria-hidden /> }} />
      </div>}
      {view === 'digest' && !sourceMissing && digestStatus === 'noCommits' && <NoCommitsStage testId="briefing-status" onRefresh={readAgain} />}
      {view === 'digest' && !sourceMissing && digestStatus && digestStatus !== 'loading' && digestStatus !== 'noCommits' && digestStatus !== 'noTags' && !isReadFailure(digestStatus) && <section role="status" data-testid="briefing-status" className="space-y-3 py-6">
        <h2 className="text-title font-[var(--font-weight-strong)]">{t(digestStatus)}</h2>
      </section>}
      {view === 'digest' && !byRelease && !since && !digestStatus && summaryStatus === 'empty' && range && <EmptyDigest title={digestCopy('empty')}
        action={latestDay !== null && <Button size="lg" onClick={() => void goLatest()}>{digestCopy('goLatest')}</Button>} />}
      {view === 'digest' && byRelease && !sourceMissing && <ReleasesView reading={releases} digest={digest} groups={conceptGroups?.groups ?? null} showConcepts={!sourceChoice && hasConcepts}
        selection={digestSelection} onSelection={setDigestSelection} conceptTitle={id => conceptTitles.get(id) ?? id} conceptDomain={id => conceptDomains.get(id) ?? null} formatTime={formatTime}
        pullUrl={number => githubRepository ? `https://github.com/${githubRepository}/pull/${number}` : null} onOpen={openChange} onChooseRepository={() => void chooseRepository()} />}
      {!byRelease && !digestStatus && digest && range && <ChangeDigest digest={digest} range={range} saysPurpose={!since} unit={timelineUnit(period, range)} selection={digestSelection} onSelection={setDigestSelection} partialCount={since?.start.kind === 'cut' && isHistoryCut ? null : digestPartialCount(data)}
        conceptTitle={id => conceptTitles.get(id) ?? id} conceptDomain={id => conceptDomains.get(id) ?? null} mapless={Boolean(sourceChoice) || !hasConcepts} formatTime={formatTime}
        pullUrl={number => githubRepository ? `https://github.com/${githubRepository}/pull/${number}` : null} onOpen={openChange} />}
      {view === 'digest' && !byRelease && !digestStatus && data?.status === 'partial' && !hasWork && <p role="status" className="text-body text-[color:var(--color-status-warning)]">{isHistoryCut ? digestCopy('partialHistoryCut') : t('partial')}</p>}
      {view === 'digest' && !sourceMissing && !isDeciding && digestStatus !== 'loading' && hasTabs && !sourceChoice ? <LastWorkSection last={lastWork} saysCodeUnreached={recheck.unreached.length > 0} asked={askedConcepts} onReview={reviewConcept} /> : null}
    </div>
    {originalsStarted && <div hidden={view !== 'originals'} className="mx-auto w-full max-w-screen-xl space-y-4 pt-5 px-8">
      <header className="space-y-4 border-b border-[color:var(--color-border-soft)] pb-5">
      <button type="button" data-testid="change-back-to-summary" className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: 'gap-2' })} onClick={backToSummary}><ArrowLeft size={ICON_SIZE.md} aria-hidden />{digestCopy('backToSummary')}</button>
      {view === 'originals' && periodBar}
      </header>
      <div ref={modesRef} className="flex flex-wrap items-center justify-between gap-3">
        {section !== 'mixed' ? <SegmentedControl<Exclude<BriefingSection, 'mixed'>> ariaLabel={git('readingModes')} value={section} onChange={changeSection} options={[
          { value: 'prs', label: review('prTab'), testId: 'briefing-prs' },
          { value: 'commits', label: review('commitsTab'), testId: 'briefing-commits' },
          { value: 'files', label: review('filesTab'), testId: 'briefing-source-browser' },
        ]} /> : <Button variant="ghost" size="sm" onClick={() => { changeSection('prs'); intent.focus(mixedEntryRef, { preventScroll: true }); }}>{review('backToPrs')}</Button>}
        {validData && data.commits.length > 0 && section !== 'mixed' && <Button variant="ghost" size="sm" data-testid="briefing-mixed" ref={mixedEntryRef} onClick={() => { setMixedStarted(true); changeSection('mixed'); intent.focus(mixedHeadingRef, { preventScroll: true }); }}>{review('previousCombined')}</Button>}
        <div hidden={!(section === 'mixed' || (section === 'commits' && commitExplain))} ref={setCoverageSeat} />
      </div>
      {publicRead && section !== 'prs' && <div role="status" className="flex flex-wrap items-center gap-3"><p>{review('prLoading')}</p><Button variant="outline" size="sm" onClick={() => publicRead.abort()}>{git('stop')}</Button></div>}
      {commitActivity && (section !== 'commits' || !commitExplain) && <div role="status" className="flex flex-wrap items-center gap-3"><p>{review('commitRunning')}</p><Button variant="outline" size="sm" disabled={commitActivity.busy === 'cancelling'} onClick={commitActivity.stop}>{git('stop')}</Button></div>}
      {mixedActivity && section !== 'mixed' && <div role="status" className="flex flex-wrap items-center gap-3"><p>{review('combinedRunning')}</p><Button variant="outline" size="sm" disabled={mixedActivity.busy === 'cancelling'} onClick={mixedActivity.stop}>{git('stop')}</Button></div>}
      {status === 'noCommits' && <NoCommitsStage testId="briefing-status" onRefresh={refresh} />}
      {status === 'noTags' && <NoTagsStage onRefresh={refresh} />}
      {status && status !== 'noCommits' && status !== 'noTags' && !(status === 'empty' && (section === 'prs' || activeFileOrigin)) && <section role="status" data-testid="briefing-status" className="space-y-3 py-6">
        <h2 className="text-title font-[var(--font-weight-strong)]">{t(status)}</h2>
        {status === 'empty' && <p>{t('emptyHint')}</p>}
        {needsSourceChoice(status) && <div className="flex flex-wrap gap-3"><Button variant="outline" onClick={() => { void pickTauriSourceDirectory(t('repository')).then(path => { if (path) { setSourceChoice(path); refresh(); } }); }}>{status === 'sourceUnavailable' ? t('retry') : git('chooseRepository')}</Button><Link className={controlClass({ shape: 'chip', hoverSurface: 'lift', hoverInk: 'strong' })} to="/$locale/projects/">{t('openProjects')}</Link></div>}
        {(status === 'readError' || status === 'stale' || status === 'gitRefused') && <Button variant="outline" onClick={refresh}>{t('retry')}</Button>}
      </section>}
      {validData && <>
        {data.status === 'partial' && section !== 'prs' && <div role="status" className="space-y-1 rounded-panel border border-[color:var(--color-border-soft)] p-[var(--card-pad)] text-[color:var(--color-status-warning)]">{isHistoryCut ? <p>{digestCopy('partialHistoryCut')}</p> : <><p>{t('partial')}</p><p className="text-body">{t('limit', { limit: data.limit })}</p></>}</div>}
        <div hidden={section !== 'prs'}><PublicPullInventory data={data} memory={scopeKey} onActivity={setPublicRead} onFiles={() => openOriginalFiles('prs')} /></div>
        {data.commits.length > 0 && <>
          <div hidden={section !== 'commits' || commitExplain}><CommitInventory data={data} opened={openedCommit ?? null} backLabel={viewUnder === 'digest' ? digestCopy('backToSummary') : review('backToCommits')} onOpen={openChange} opensGit={opensGit} onBack={steps.leave} onFiles={() => openOriginalFiles('commit')} onExplain={() => { setCommitExplainStarted(true); setCommitExplain(true); changeMode('summary'); }} /></div>
          {commitExplainStarted && <div hidden={section !== 'commits' || !commitExplain} className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><Button variant="ghost" size="sm" onClick={() => setCommitExplain(false)}>{review('backToCommits')}</Button><SegmentedControl<'summary' | 'sources'> ariaLabel={git('readingModes')} value={explanationMode === 'sources' ? 'sources' : 'summary'} onChange={changeMode} options={[{ value: 'summary', label: git('summaryMode') }, { value: 'sources', label: git('sourcesMode') }]} /></div><BriefingNarrative key={scopeKey} data={data} clearedAt={clearedAt} period={range ? `${range.start} – ${range.end}` : ''} mode={explanationMode} onMode={changeMode} repository={repository} setRepository={setRepository} onReadCode={openCode} coverageSeat={section === 'commits' && commitExplain ? coverageSeat : null} commitOnly onActivity={setCommitActivity} /></div>}
          {(mixedStarted || section === 'mixed') && <div hidden={section !== 'mixed'} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 ref={mixedHeadingRef} tabIndex={-1} className="text-body-lg font-[var(--font-weight-strong)]">{review('previousCombined')}</h2><p className="text-label text-[color:var(--color-text-secondary)]">{review('previousCombinedScope')}</p></div>
              <SegmentedControl<'summary' | 'sources'> ariaLabel={git('readingModes')} value={explanationMode === 'sources' ? 'sources' : 'summary'} onChange={changeMode} options={[{ value: 'summary', label: git('summaryMode'), testId: 'briefing-summary-mode' }, { value: 'sources', label: git('sourcesMode'), testId: 'briefing-originals' }]} />
            </div>
            <BriefingNarrative key={`mixed:${scopeKey}`} data={data} clearedAt={clearedAt} period={range ? `${range.start} – ${range.end}` : ''} mode={explanationMode} onMode={changeMode} repository={repository} setRepository={setRepository} onReadCode={openCode} coverageSeat={section === 'mixed' ? coverageSeat : null} onActivity={setMixedActivity} />
          </div>}
        </>}
      </>}
      <div className="space-y-4 [&>.ai-row-disclosure]:overflow-clip">
        {validData && activeFileOrigin && section === 'files' && root && <BriefingOriginFiles key={`${scopeKey}:${steps.key}`} data={data} root={root} project={readProject} kind={activeFileOrigin.kind} paths={activeFileOrigin.paths} onBack={steps.leaveFiles} onRefresh={refreshCode} />}
        {validData && <section hidden={section !== 'files' || Boolean(activeFileOrigin)} className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 ref={codeHeadingRef} tabIndex={-1} data-testid="briefing-code-heading" className="text-title font-[var(--font-weight-strong)]">{git('readPeriodCode')}</h2>
              {returnToExplanation && <Button variant="outline" size="sm" onClick={closeCode}>{git('closeCode')}</Button>}
            </div>
          {grouped && <>
        <Disclosure animated summary={t('readBasis')} summaryTestId="briefing-read-basis">
          <section aria-label={t('repository')} className="space-y-2 py-3">
          {!sourceChoice && projects.length > 0 && <Select ariaLabel={t('project')} value={project} onChange={setProjectChoice} options={projects.map(doc => ({ value: doc.slug, label: title(doc.slug) }))} />}

            <p className="break-all text-body">{t('repository')}: {data.sourceRoot} · {data.line ? t('headOnLine', { hash: data.head.slice(0, 8), branch: data.line }) : t('head', { hash: data.head.slice(0, 8) })}</p>
            <p className="text-body text-[color:var(--color-text-secondary)]">{t('scope')}</p>
            <p className="text-body text-[color:var(--color-text-secondary)]">{t('timezone', { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })}</p>
          </section>
        </Disclosure>
        {data.commits.length > 0 && <section className="space-y-8" data-testid="briefing-ready">
          <div hidden={Boolean(selected)}>
            <BriefingOverview sourceOnly={Boolean(sourceChoice)} grouped={grouped} commits={data.commits.length} selected={selected?.id} area={current?.area} groupRefs={groupRefs} onChoose={chooseGroup} />
          </div>
          {selected && readingGroup && <section ref={evidenceRef} tabIndex={-1} aria-label={t('evidence')} className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <h2 className="break-all text-title font-[var(--font-weight-strong)]">{current?.area ? (readingGroup.id === '.' ? t('rootFiles') : readingGroup.title) : selected.id === NOT_LOOKED_AT ? t('lastWork.notLookedAtHeader') : selected.id === 'unmapped' ? (sourceChoice ? git('sourceHeading') : t('unmapped')) : selected.title}</h2>
                <p className="text-label text-[color:var(--color-text-secondary)]">{t('groupCounts', { commits: readingGroup.commits.length, files: readingGroup.paths.length })}</p>
              </div>
              <Button variant="ghost" size="sm" onClick={back}>{t('back')}</Button>
            </div>
            {selected.id === 'unmapped' && <Disclosure animated key={current?.area ?? 'all'} open={!current?.area} summary={t('sourceAreas')}>
              {!sourceChoice && <p className="text-body text-[color:var(--color-text-secondary)]">{t('sourceAreaNote')}</p>}
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" size="sm" aria-pressed={!current?.area} onClick={() => chooseArea(null)}>{t('allUnmapped')}</Button>
                {areas.map(area => <Button key={area.id} variant={current?.area === area.id ? 'outline' : 'ghost'} size="sm" aria-pressed={current?.area === area.id} onClick={() => chooseArea(area.id)}>{area.id === '.' ? t('rootFiles') : area.title} · {area.paths.length}</Button>)}
              </div>
            </Disclosure>}
            {isOfConcept(selected) && <Link {...topologyReturnAddress(selected.id)} className={controlClass({ shape: 'chip', hoverSurface: 'lift', hoverInk: 'strong' })}>{t('openConcept')}</Link>}
              <div className="@container/briefing-files min-w-0">
              <span ref={layoutMarkerRef} aria-hidden className="block h-px w-px @[56rem]/briefing-files:w-0" />
              <div className="grid min-w-0 gap-5 @[56rem]/briefing-files:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
                <div ref={filesRef} className={current?.path && !showNarrowFiles ? 'hidden min-w-0 @[56rem]/briefing-files:block' : 'min-w-0'}>
                  <BriefingFileList paths={readingGroup.paths} selected={current?.path ?? null} limit={rows.files} query={fileQuery} onQuery={changeFileQuery} viewKey={queryKey} scrollPositions={fileScrollPositions} onScrollPosition={() => writeArrivalMemory('source-briefing:file-scrolls', fileScrollPositions.current)} onChoose={choosePath} onMore={event => showMore('files', event)} />
                </div>
                <div className={!current?.path || showNarrowFiles ? 'hidden min-w-0 @[56rem]/briefing-files:block' : 'min-w-0'}>
                  {current?.path && root ? <div ref={patchRef} tabIndex={-1}><BriefingPatch key={[readProject, data.head, data.base, data.tip, current.path].join(':')} root={root} project={readProject} data={data} path={current.path} paths={matchingPaths} query={fileQuery} onNavigate={choosePath} onChooseFile={openFilePicker} onRefresh={refreshCode} /></div> : <p className="rounded-card border border-[color:var(--color-border-soft)] p-[var(--card-pad)] text-body text-[color:var(--color-text-secondary)]">{review('chooseFile')}</p>}
                </div>
              </div>
              </div>
              <Disclosure animated summary={t('netComparison')} summaryTestId="briefing-comparison"><section className="space-y-2"><p className="text-body text-[color:var(--color-text-secondary)]">{t('comparisonScope')}</p><p className="break-all text-body">{t('comparisonBasis', { before: data.base?.slice(0, 8) ?? t('initialTree'), after: data.tip?.slice(0, 8) ?? '' })}</p><p className="text-body text-[color:var(--color-text-secondary)]">{t('comparisonNote')}</p><p>{data.netPaths === null ? t('netUnavailable') : !data.netPaths.length ? t('netEmpty') : t('netFiles', { count: data.netPaths.length })}</p>{data.netPaths && data.netPaths.length > 0 && <Disclosure animated summary={t('paths')} summaryTestId="briefing-net-paths"><div className="space-y-1 pb-2">{data.netPaths.slice(0, rows.net).map(path => <RowButton key={path} aria-label={t('patchAction') + ': ' + path} onClick={() => choosePath(path)}><span className="break-all py-1 text-body">{path}</span></RowButton>)}{data.netPaths.length > rows.net && <Button variant="ghost" size="sm" onClick={event => showMore('net', event)}>{t('showMoreFiles', { count: Math.min(40, data.netPaths.length - rows.net) })}</Button>}</div></Disclosure>}</section></Disclosure>
          </section>}
        </section>}
          </>}
          </section>}
        </div>
    </div>}
    </div>
    <Dialog open={datesOpen} onClose={() => setDatesOpen(false)} aria-label={t('chooseDates')} size="sm" testId="briefing-dates-dialog">
      <div className="space-y-5">
        <h2 className="text-title font-[var(--font-weight-strong)]">{t('chooseDates')}</h2>
        {period !== 'custom' ? <Input label={t('anchorDate')} type="date" value={anchor} onChange={event => setAnchor(event.target.value)} /> : <>
          <Input label={t('startDate')} type="date" value={from} onChange={event => setFrom(event.target.value)} />
          <Input label={t('endDate')} type="date" value={to} onChange={event => setTo(event.target.value)} error={invalidDraft ? t('invalidRange') : undefined} />
        </>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => setDatesOpen(false)}>{t('closeDates')}</Button>
          {period === 'custom' && <Button variant="primary" size="sm" onClick={() => { if (!invalidDraft) { setCustom({ from, to }); setDatesOpen(false); } }}>{t('apply')}</Button>}
        </div>
      </div>
    </Dialog>
    <BriefingSettings showFolderEntry={!vault.handle} open={settingsOpen} close={() => setSettingsOpen(false)} repository={repository} onCleared={() => setClearedAt(Date.now())} />
  </main>);
}
