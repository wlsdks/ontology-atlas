import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { AGENT_TOOL_LABELS, type AgentTool } from '@/entities/agent-files';
import { useHarnessConflicts } from '@/entities/harness-conflicts';
import { useHarnessImprove } from '@/entities/harness-improve';
import { topologyProjectNodeAddress } from '@/entities/project';
import { useDataSourceMode, useLocalVaultState, useOpenFolderManifest } from '@/entities/vault-session';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { harnessImproveAvailable, type HarnessImproveState } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { RefreshCw } from 'lucide-react';

import { Button, CONNECT_STAGE_LINK_CLASS, FeatureStage, PageHeaderBar, RouteLoadingFallback, Select, Surface, TabBar } from '@/shared/ui';
import type { TabBarItem } from '@/shared/ui/controls/tab-bar';
import { Link } from '@/shared/ui/routing/link';
import { BrandPortrait } from '@/shared/ui/marks/moru/brand-portrait';
import { ACTIONS_AS_ICONS } from '@/shared/ui/layout/page-header-bar';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { cn } from '@/shared/lib/cn';

import { HARNESS_VIEWS, harnessSearch } from '@/shared/lib/navigation/screen-searches';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { useSavedRules, useWhyRulesUnread } from '@/shared/lib/started-work/saved-rules';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { useScreenSearch } from '@/shared/lib/navigation/use-screen-search';
import {
  resolveAddressView,
  withExperimentsTesting,
  withHarnessSubject,
  withHarnessView,
  type HarnessSearch,
  type HarnessView,
} from '../lib/harness-view-state';
import { heldList, useHarnessExperiments, useHarnessReport } from '@/features/harness-report';
import { projectSlugsOfDocs } from '@/features/project-source-binding';
import { useOntologyInsight } from '@/features/vault-ontology';
import {
  contextFilesNamed,
  HARNESS_PANES_HOST,
  HarnessOwnFiles,
  subjectsNamingFile,
  HarnessScanProgressPanel,
  HarnessSectionView,
  sectionArea,
  sectionProblemCount,
  useHarnessSetupModel,
  type HarnessSectionTab,
  type MapAnswer,
  type ToolFilter,
} from '@/widgets/harness-setup';
import {
  useHarnessScopes,
  WhereSettingsButton,
  WhereSettingsDialog,
  type WhereSettingsRequest,
} from '@/widgets/harness-scopes';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { NEWER_GRANTS } from '@/shared/lib/vault-folder/newer-grants';
import { useHarnessFixDraft } from '../model/use-harness-fix-draft';
import { HarnessAnotherFolder, type HarnessConnection } from './HarnessAnotherFolder';
import { AgentFileDocument } from './AgentFileDocument';
import { HarnessCodeRepository } from './HarnessCodeRepository';
import { HarnessConnectSource } from './HarnessConnectSource';
import { HarnessGrantSource } from './HarnessGrantSource';
import { HarnessRebindSource } from './HarnessRebindSource';
import { HarnessSkippedLine } from './HarnessSkippedLine';
import { ConflictsHeaderActions } from './conflicts/ConflictsHeaderActions';
import { HarnessConflictsView } from './conflicts/HarnessConflictsView';
import { HarnessExperimentsView } from './experiments/HarnessExperimentsView';
import { HarnessImproveView, ImproveStatusStrip } from './improve/HarnessImproveView';
import { ImproveFirstCheckNotice } from './improve/ImproveFirstCheckNotice';
import { ImproveHeaderActions } from './improve/ImproveHeaderActions';
import { RuleVersionsView } from './rule-versions/RuleVersionsView';
import { RulesNotRead, SaveRules } from './rule-versions/SaveRules';
import { HARNESS_FRAME_CONTAINER, HARNESS_GUTTER_X } from './harness-frame';
import { holdFor } from '@/shared/lib/scheduling/delays';

/**
 * How long a read may take before the progress screen is shown: the app's anti-flash delay, the
 * same 400ms `route-loading-in` waits. No minimum visible duration: holding the panel would delay
 * the answer.
 */
const PROGRESS_REVEAL_MS = 400;

const ALL_TOOLS = 'all';

/** The app refuses the connection record itself, before any file is read; connecting again rewrites it. */
const REFUSED_BINDING_CODES: ReadonlySet<string> = new Set([
  'harness-binding-invalid',
  'harness-binding-changed',
  'harness-binding-ambiguous',
]);

/** The connection record itself could not be read, so whose folder it names is not known. */
const UNREAD_RECORD = 'harness-binding-unreadable';

function isRefusedBinding(code: string | null): code is string {
  return code !== null && REFUSED_BINDING_CODES.has(code);
}

/** The read named no repository the app may read: an ungranted folder, one that is gone, or a refused or unread record. */
function leavesNoReadableRoot(code: string | null) {
  return code === 'source-root-not-granted' || code === 'harness-source-missing' || code === UNREAD_RECORD || isRefusedBinding(code);
}

function failedReasonKey(code: string | null) {
  if (code === 'harness-source-missing') return 'failedMissing';
  if (code === UNREAD_RECORD) return 'failedRecord';
  if (code === 'harness-unsupported-platform') return 'failedUnsupported';
  return 'failedBody';
}

/**
 * The connected repository Improve reads, `null` with none (or one the app may not read), and
 * `undefined` while the binding itself is still being read, so the tab set holds still meanwhile.
 */
function connectedRoot(state: ReturnType<typeof useHarnessReport>): string | null | undefined {
  switch (state.status) {
    case 'ready':
      return state.sourceRoot === '' ? null : state.sourceRoot;
    case 'loading':
      return state.sourceRoot === '' ? undefined : state.sourceRoot;
    case 'failed':
      return leavesNoReadableRoot(state.code) || state.sourceRoot === '' ? null : state.sourceRoot;
    default:
      return null;
  }
}

/** Improve has nothing to show yet: no check has ended, or the last one read no session, note or proposal. */
function nothingToShow(state: HarnessImproveState): boolean {
  return (
    state.status.checkedAtMs === null ||
    (state.read.sessions + state.read.subagents === 0 && state.read.notes === 0 && state.proposals.length === 0)
  );
}

const renderAgentFile = (file: { path: string; text: string }) => <AgentFileDocument {...file} />;

/** What `list_concepts` counts of a map, by kind. O(nodes). */
function answerOfMap(nodes: readonly { kind: string }[]): MapAnswer {
  const count = (kind: string) => nodes.filter((node) => node.kind === kind).length;
  return { domains: count('domain'), capabilities: count('capability'), elements: count('element') };
}

function HarnessPageInner({ search }: { search: HarnessSearch }) {
  const t = useTranslations('harness');
  const connect = useTranslations('codeFolder');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [listSeat, setListSeat] = useState<HTMLElement | null>(null);
  const [isStatusAway, setStatusAway] = useState(false);
  /* The page keeps the last pick: the read it starts unmounts the stage that made it. */
  const [grantPick, setGrantPick] = useState<string | null>(null);
  /* A lens held across the tabs and dropped on leaving Harness; not part of the address. */
  const [filter, setFilter] = useState<ToolFilter>(null);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  // A replace, not a push: a view switch is not a new place, and Back should leave the screen.
  const replaceSearch = useReplaceSearch<HarnessSearch>();
  const rereadHarness = useCallback(() => {
    scroller?.focus({ preventScroll: true });
    setReloadNonce((n) => n + 1);
  }, [scroller]);
  const connected = useCallback(() => {
    setGrantPick(null);
    replaceSearch((previous) => (previous.view === undefined ? withHarnessView(previous, 'context') : previous));
    rereadHarness();
  }, [replaceSearch, rereadHarness]);
  const mode = useDataSourceMode();
  const localVault = useLocalVaultState('handle', 'manifest', 'status');
  const docs = useOpenFolderManifest().docs;
  const projectSlugs = useMemo(() => projectSlugsOfDocs(docs), [docs]);

  /* Read whichever tab shows: the section tabs' counts come from it. With no folder loaded the hook returns `unsupported` at no cost. */
  const reportState = useHarnessReport(
    mode === 'local' && localVault.status === 'loaded' ? localVault.handle : null,
    projectSlugs,
    reloadNonce,
  );
  /* Experiments lists its own folder beside the scan, so the scan never waits on it or fails with it. */
  const experiments = useHarnessExperiments(
    mode === 'local' && localVault.status === 'loaded' ? localVault.handle : null,
    projectSlugs,
    reloadNonce,
  );
  /* A row Experiments opened in Context, selected there on arrival; a pressed tab drops it. */
  const [contextFocus, setContextFocus] = useState<string | null>(null);
  const scopesRead = useHarnessScopes(
    mode === 'local' && localVault.status === 'loaded' ? localVault.handle : null,
    projectSlugs,
    reloadNonce,
  );
  const scopes = scopesRead.state.status === 'ready' ? scopesRead.state.scopes : null;
  const model = useHarnessSetupModel(reportState.status === 'ready' ? reportState.report : null, scopes, filter);
  const vaultRoot = localVault.handle ? (getTauriVaultRootPath(localVault.handle) ?? null) : null;
  const askAgent = useHarnessFixDraft(vaultRoot);
  const [whereRequest, setWhereRequest] = useState<WhereSettingsRequest | null>(null);
  /*
   * Improve exists only for a connected repository in the app (decision 8e69bcb5). The last known
   * answer is held while a re-read resolves the binding again; a render-time update, so no effect
   * cascades.
   */
  const readRoot = harnessImproveAvailable() ? connectedRoot(reportState) : null;
  const [improveRoot, setImproveRoot] = useState<string | null>(null);
  if (readRoot !== undefined && readRoot !== improveRoot) setImproveRoot(readRoot);
  const improve = useHarnessImprove(improveRoot);
  const improveState = improve.load.status === 'ready' ? improve.load.state : null;
  /* Read whichever tab shows: the first answer says whether there is a Conflicts tab at all. */
  const conflicts = useHarnessConflicts(improveRoot);
  /* Judged once per repository, on the first answer: a check that ends while the person is here never moves the page off Improve. */
  const [arrival, setArrival] = useState<{ root: string; empty: boolean } | null>(null);
  if (improveRoot !== null && improveState !== null && arrival?.root !== improveRoot) setArrival({ root: improveRoot, empty: nothingToShow(improveState) });
  // Read as of the router's latest navigation: a tab chosen by keyboard is focused and selected in one render.
  const address = useScreenSearch(search, harnessSearch);
  // The menu opens Harness by its plain address: it lands on the tab this folder was left on.
  /* The opened folder's own files are read: only the tabs that hold one of them are drawn, and none beside Context alone. */
  const isOwnFolder = reportState.status === 'ready' && reportState.isOwnFolder;
  const [wasOwnFolder, setWasOwnFolder] = useArrivalMemory(vaultRoot && `${vaultRoot}:harness-own-folder`, false);
  if (reportState.status !== 'loading' && wasOwnFolder !== isOwnFolder) setWasOwnFolder(isOwnFolder);
  const [leftOn, setLeftOn] = useArrivalMemory<HarnessView | undefined>(vaultRoot && `${vaultRoot}:harness-view`, undefined);
  const askedView = resolveAddressView(address, {
    drawn: improveRoot !== null,
    empty: arrival !== null && arrival.root === improveRoot && arrival.empty,
  }, leftOn);
  const holdsOwn = (id: HarnessView) =>
    id === 'context' || ((id === 'guardrails' || id === 'checks') && model !== null && (sectionArea(model, id)?.categories ?? []).concat(sectionArea(model, id)?.aside ?? []).some((group) => !group.absent));
  /* A map without a connection is read by the project it stands in, and so are its rules. */
  const readRulesRoot = readRoot === null && reportState.status === 'ready' && harnessImproveAvailable() ? vaultRoot : readRoot;
  const [rulesRoot, setRulesRoot] = useState<string | null>(null);
  if (readRulesRoot !== undefined && readRulesRoot !== rulesRoot) setRulesRoot(readRulesRoot);
  /* Asked again with every read of the folder, since what stands in its rule files decides what a save would keep. */
  const rules = useSavedRules(rulesRoot, reportState.status === 'ready' ? reportState.report : null);
  const whyUnread = useWhyRulesUnread(rulesRoot);
  const holdsVersions = !!rules && rules.versions.length > 0;
  /* Until the first answer the address stands: nothing is known to be missing. */
  const lacksVersions = askedView === 'versions' && !holdsVersions && (rulesRoot === null ? readRulesRoot !== undefined : rules !== undefined);
  const view = lacksVersions || (isOwnFolder && askedView !== 'versions' && !holdsOwn(askedView)) ? 'context' : askedView;
  useEffect(() => {
    if (address.view !== undefined && address.view === view) setLeftOn(view);
  }, [address.view, setLeftOn, view]);
  const scrollerRef = useKeptScroll<HTMLDivElement>(vaultRoot && `${vaultRoot}:harness:${view}`, setScroller);
  const section: HarnessSectionTab | null = view === 'improve' || view === 'conflicts' || view === 'experiments' || view === 'versions' ? null : view;
  /* One line at the top of the section tabs until the first check ends; Improve's first-check panel is its own. */
  const showFirstNotice =
    improveState !== null &&
    improveState.status.checkedAtMs === null &&
    improveState.status.kind !== 'unsupported';
  const noticeReported = useRef<string | null>(null);
  const noticeActions = improve.actions;
  const reportNotice = useMemo(
    () =>
      improveRoot !== null && improveState?.noticeShown === false
        ? () => {
            if (noticeReported.current === improveRoot) return;
            noticeReported.current = improveRoot;
            void noticeActions.noticeShown();
          }
        : null,
    [improveRoot, improveState?.noticeShown, noticeActions],
  );
  /*
   * Context's way back: the records already read for Experiments, never a second read. Each file's
   * link opens Experiments filtered to the subject, as the address's `subject` holds it.
   */
  const experimentRecords = heldList(experiments.state)?.list.records;
  const experimentLinks = useMemo(
    () =>
      experimentRecords && experimentRecords.length > 0
        ? {
            subjectsOf: (file: { key: string; path: string }) => subjectsNamingFile(file, experimentRecords),
            open: (subject: string) => replaceSearch((previous) => withExperimentsTesting(previous, subject)),
          }
        : null,
    [experimentRecords, replaceSearch],
  );

  /* `loading` stays true for the whole read, so this starts one timer per read; the panel appears only if the read outlasts it. */
  const loading = reportState.status === 'loading';
  const [waitedPastThreshold, setWaitedPastThreshold] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const timer = holdFor(() => setWaitedPastThreshold(true), PROGRESS_REVEAL_MS);
    /* The reset lives in the cleanup: a setState in the effect body cascades renders and `react-hooks/set-state-in-effect` refuses it. */
    return () => {
      timer();
      setWaitedPastThreshold(false);
    };
  }, [loading]);

  /* No source, an ungranted or refused one, or an unsupported platform: the door or stage fills the page with no tabs (decision 8e69bcb5). */
  const door =
    reportState.status === 'no-source' ||
    (reportState.status === 'failed' &&
      (leavesNoReadableRoot(reportState.code) || reportState.code === 'harness-unsupported-platform'));
  const views = HARNESS_VIEWS.filter((id) =>
    id === 'versions' ? holdsVersions : isOwnFolder ? holdsOwn(id) : id === 'improve' ? improveRoot !== null : id === 'conflicts' ? conflicts.drawn : id !== 'experiments' || experiments.drawn,
  );
  /*
   * A tab counts what there is to act on, only above zero: Improve its proposals waiting, in the
   * accent; Conflicts its conflicting pairs; Context and Guardrails their problems. Checks, and a
   * section whose scan reads or failed, count nothing. Inventory totals stay on group headings.
   */
  const tabOf = (id: HarnessView): TabBarItem => {
    const label = t(`views.${id}`);
    if (id === 'improve') {
      const count = improveState?.badgeCount ?? 0;
      return {
        key: id,
        label,
        count: count > 0 ? count : undefined,
        countTone: 'accent',
        ariaLabel: improveState ? t('tabs.improveAria', { label, count }) : undefined,
      };
    }
    if (id === 'conflicts') {
      const count = conflicts.count ?? 0;
      return count > 0 ? { key: id, label, count, warning: true, ariaLabel: t('tabs.conflictsAria', { label, count }) } : { key: id, label };
    }
    /* Experiments carries no number: a record is evidence to read, not work to act on. */
    if (!model || id === 'checks' || id === 'experiments' || id === 'versions') return { key: id, label };
    const problems = sectionProblemCount(model, id);
    return problems > 0 ? { key: id, label, count: problems, warning: true, ariaLabel: t('tabs.problemsAria', { label, problems }) } : { key: id, label };
  };
  const switcher = door || (isOwnFolder ? views.length === 1 : wasOwnFolder && loading) ? null : (
    /* A tab set, not a radiogroup: the labels swap whole panels (APG), and specs assert no `radio` role on this route. */
    <TabBar
      ariaLabel={t('viewsAria')}
      placement="toolbar"
      idPrefix="harness"
      activeKey={view}
      onSelect={(key) => {
        const next = HARNESS_VIEWS.find((candidate) => candidate === key);
        if (next) {
          setContextFocus(null);
          replaceSearch((previous) => withHarnessView(previous, next));
        }
      }}
      items={views.map(tabOf)}
    />
  );

  const tools = model?.tools ?? [];
  const chip =
    door || isOwnFolder || tools.length < 2 || section === null ? null : (
      <span data-testid="harness-tool-chip" className="inline-flex items-center gap-1 text-label text-[color:var(--color-text-tertiary)]">
        <span aria-hidden className={ACTIONS_AS_ICONS.words}>
          {t('chip.label')}
        </span>
        <Select
          quiet
          size="sm"
          ariaLabel={t('chip.label')}
          value={filter ?? ALL_TOOLS}
          options={[
            { value: ALL_TOOLS, label: t('toolAll') },
            ...tools.map((tool) => ({ value: tool, label: AGENT_TOOL_LABELS[tool] })),
          ]}
          onChange={(next) => setFilter(next === ALL_TOOLS ? null : (next as AgentTool))}
        />
      </span>
    );

  const saveRules = rules && rulesRoot !== null ? <SaveRules key={rulesRoot} project={rulesRoot} rules={rules} /> : whyUnread ? <RulesNotRead why={whyUnread} /> : null;
  const firstNotice = showFirstNotice ? (
    <ImproveFirstCheckNotice onRendered={reportNotice} onOpen={() => replaceSearch((previous) => withHarnessView(previous, 'improve'))} />
  ) : null;
  /* The connection this page read by, for another folder to take its place where its own cannot be read. */
  const connection: HarnessConnection | null =
    (reportState.status === 'failed' || reportState.status === 'ready') && reportState.projectSlug !== '' && localVault.handle
      ? { vaultHandle: localVault.handle, projectSlug: reportState.projectSlug, docs: localVault.manifest?.docs, onConnected: connected }
      : null;
  const another = connection ? <HarnessAnotherFolder connection={connection}>{connect('chooseOther')}</HarnessAnotherFolder> : null;
  /* The project whose panel on the map says why the record could not be read; every project's does. */
  const recordProject = (reportState.status === 'failed' && reportState.projectSlug) || projectSlugs[0];
  /* What Harness is, once: on Context, the first tab. A door's stage says what to do instead. */
  const lead = door || view !== 'context' || isOwnFolder || wasOwnFolder ? null : (
    <p data-testid="harness-lead" className="break-keep text-body leading-body text-[color:var(--color-text-secondary)]">
      {t('explainer')}
    </p>
  );
  const { insight } = useOntologyInsight();
  const mapAnswer = useMemo(() => (insight ? answerOfMap(insight.nodes) : null), [insight]);
  const sectionBody = (tab: HarnessSectionTab) =>
    reportState.status === 'ready' && model && isOwnFolder && tab === 'context' && localVault.handle ? (
      <HarnessOwnFiles
        model={model}
        report={reportState.report}
        mapAnswer={mapAnswer}
        renderDocument={renderAgentFile}
        codeRepository={<HarnessCodeRepository vaultHandle={localVault.handle} projectSlugs={projectSlugs} docs={docs} onConnected={connected} />}
        prelude={<HarnessSkippedLine skipped={reportState.report.skipped} />}
        headAction={saveRules}
        scrollScope={vaultRoot}
        listSeat={listSeat}
        onAskAgent={askAgent}
      />
    ) : reportState.status === 'ready' && model ? (
      <div className="architecture-result-arrive flex min-h-0 flex-1 flex-col">
        <HarnessSectionView
          tab={tab}
          headAction={tab === 'context' ? saveRules : null}
          scrollScope={vaultRoot}
          renderDocument={renderAgentFile}
          listSeat={listSeat}
          model={model}
          report={reportState.report}
          filter={filter}
          prelude={
            <>
              {lead}
              {door ? null : firstNotice}
              <HarnessSkippedLine skipped={reportState.report.skipped} />
            </>
          }
          scopes={scopes}
          scopesReading={scopesRead.state.status === 'reading'}
          onResetFilter={() => setFilter(null)}
          onExplainScope={(tool, row) => setWhereRequest({ tool, kind: 'hooks', row })}
          onAskAgent={askAgent}
          missedPlace={vaultRoot === null || reportState.sourceRoot === '' ? null : { vaultRoot, repository: reportState.sourceRoot, docs }}
          initialItem={tab === 'context' ? contextFocus : null}
          experiments={door || tab !== 'context' ? null : experimentLinks}
        />
      </div>
    ) : reportState.status === 'loading' ? (
      /*
        Entrance only: the ternary unmounts the branch as the read finishes. An `overlay`, not a
        `chrome`, surface: the `globals.css` note records why a large surface moves on brightness alone.
      */
      <Surface open={waitedPastThreshold} motion="overlay" className="flex min-h-0 flex-1 flex-col justify-center">
        <HarnessScanProgressPanel progress={reportState.progress} />
      </Surface>
    ) : reportState.status === 'failed' ? (
      <FeatureStage
        data-testid="harness-failed-stage"
        art={() => <div className="flex justify-center"><BrandPortrait expression="curious" /></div>}
        title={t('failed')}
        body={
          <span className="break-words" data-testid="harness-failed-reason" data-failure-code={reportState.code ?? ''} data-failure-detail={reportState.message}>
            {t(failedReasonKey(reportState.code), { path: reportState.sourceRoot || (vaultRoot ?? '') })}
          </span>
        }
        action={
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
            <Button variant="outline" size="lg" data-testid="harness-retry" onClick={() => setReloadNonce((n) => n + 1)}>
              {t('retry')}
            </Button>
            {reportState.code === UNREAD_RECORD && recordProject ? (
              <Link {...topologyProjectNodeAddress(recordProject)} data-testid="harness-record-reason" className={CONNECT_STAGE_LINK_CLASS}>
                {t('failedRecordReason')}
              </Link>
            ) : reportState.code === 'harness-unsupported-platform' ? null : another}
          </div>
        }
      />
    ) : null;

  const doorBody =
    reportState.status === 'no-source' && localVault.handle ? (
      <HarnessConnectSource
        vaultHandle={localVault.handle}
        projectSlugs={reportState.goneProject ? [reportState.goneProject] : projectSlugs}
        docs={localVault.manifest?.docs}
        onConnected={connected}
      />
    ) : connection && reportState.status === 'failed' && reportState.code === 'source-root-not-granted' ? (
      <HarnessGrantSource
        sourceRoot={reportState.sourceRoot}
        connection={connection}
        lastPick={grantPick}
        newerGrants={reportState.message === NEWER_GRANTS}
        onPicked={(path) => {
          setGrantPick(path);
          rereadHarness();
        }}
      />
    ) : reportState.status === 'failed' && isRefusedBinding(reportState.code) ? (
      <HarnessRebindSource sourceRoot={reportState.sourceRoot} projectSlug={reportState.projectSlug} code={reportState.code} />
    ) : door ? (
      sectionBody('context')
    ) : null;

  /* An address can name Conflicts or Experiments while its tab is not drawn: the panel then names itself. */
  const tabless = (view === 'conflicts' && !conflicts.drawn) || (view === 'experiments' && !experiments.drawn);
  const fills = door || (section !== null && reportState.status !== 'ready');
  /* A tab drawn as list and inspector: from 1040 its panes scroll, not the panel. */
  /* After the first check, Improve's status is the page's live fact; before it, the tab's own first line. */
  const barStatus =
    view === 'improve' && !door && improveState && improveState.status.checkedAtMs !== null && improveState.status.kind !== 'unsupported'
      ? improveState
      : null;
  const paned =
    !door &&
    (view === 'conflicts' || view === 'experiments' || view === 'versions' || (section === null && improveRoot !== null) || (section !== null && reportState.status === 'ready'));
  const contextArea = model ? sectionArea(model, 'context') : undefined;

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', HARNESS_FRAME_CONTAINER)}>
      <PageHeaderBar
        title={t('title')}
        list={!door ? <span ref={setListSeat} className="contents" /> : null}
        onMetaAway={setStatusAway}
        meta={barStatus ? <ImproveStatusStrip state={barStatus} inBar /> : null}
        tabsTestId="harness-views"
        tabs={switcher}
        actions={
          door ? null : (
            <>
              {chip}
              {view === 'conflicts' ? <ConflictsHeaderActions conflicts={conflicts} /> : null}
              {view === 'improve' && improveRoot !== null ? <ImproveHeaderActions improve={improve} /> : null}
              {section !== null && !isOwnFolder && !(wasOwnFolder && loading) ? <WhereSettingsButton onClick={() => setWhereRequest({})} /> : null}
              {(section !== null && reportState.status === 'ready' && !isOwnFolder) || view === 'experiments' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  data-testid="harness-overview-retry"
                  className="border-[color:var(--color-border-soft)] text-[color:var(--color-text-secondary)]"
                  title={t('reread')}
                  onClick={rereadHarness}
                >
                  <RefreshCw size={ICON_SIZE.sm} aria-hidden />
                  <span className={ACTIONS_AS_ICONS.words}>{t('reread')}</span>
                </Button>
              ) : null}
            </>
          )
        }
      />

      {/*
        * The panel is the `main` landmark (the skip link and sweeps wait on it). `role="tabpanel"`
        * overrides the implicit landmark role, so the landmark is outside and the tabpanel inside.
        * Under 1040 the tabpanel is the page's one scroller; from 1040 a paned tab hands scrolling
        * to its list pane and inspector (`HarnessPanes`).
        */}
      <main id="main" className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* With two panes the list carries the lead, so the inspector meets the toolbar. */}
        {lead && reportState.status !== 'ready' ? <div className={cn('shrink-0 pt-4', HARNESS_GUTTER_X)}>{lead}</div> : null}
        <div
          role={switcher ? 'tabpanel' : undefined}
          id={switcher ? `harness-tabpanel-${view}` : undefined}
          aria-labelledby={!switcher || tabless ? undefined : `harness-tab-${view}`}
          aria-label={tabless && !door ? t(`views.${view === 'experiments' ? 'experiments' : 'conflicts'}`) : undefined}
          tabIndex={-1}
          ref={scrollerRef}
          data-testid="harness-scroll"
          /* Tab-bar reserve plus breath, the calc `globals.css` uses for the download band below `lg`. */
          /* The header row ends in a rule, not padding, so the body brings its own top inset; the
             unread stage centres itself in its own inset, so it takes none and fits 1040x720. */
          className={cn(
            'min-h-0 flex-1 overflow-y-auto',
            paned
              ? HARNESS_PANES_HOST
              : [
                  'pb-[var(--page-bottom-breath)]',
                  HARNESS_GUTTER_X,
                  !door && 'pt-6',
                  fills && 'flex flex-col',
                ],
          )}
        >
          {door ? (
            doorBody
          ) : view === 'conflicts' ? (
            <HarnessConflictsView listSeat={listSeat} key={improveRoot} repoRoot={improveRoot} conflicts={conflicts} />
          ) : view === 'versions' ? (
            rules && rulesRoot !== null ? <RuleVersionsView key={rulesRoot} project={rulesRoot} rules={rules} /> : null
          ) : view === 'experiments' ? (
            <HarnessExperimentsView
              listSeat={listSeat}
              vaultRoot={vaultRoot}
              experiments={experiments}
              subject={search.subject}
              onSubject={(subject) => replaceSearch((previous) => withHarnessSubject(previous, subject))}
              contextFiles={(subject) => contextFilesNamed(contextArea, subject)}
              onOpenInContext={(key) => {
                setContextFocus(key);
                replaceSearch((previous) => withHarnessView(previous, 'context'));
              }}
              onRetry={rereadHarness}
            />
          ) : section === null && improveRoot !== null ? (
            <HarnessImproveView listSeat={listSeat} isStatusAway={isStatusAway} key={improveRoot} repoRoot={improveRoot} improve={improve} onNoticeRendered={reportNotice} onReadAgain={rereadHarness} another={another} />
          ) : section !== null && reportState.status === 'ready' ? (
            sectionBody(section)
          ) : section !== null ? (
            <div className={cn('flex w-full flex-col gap-5', fills && 'min-h-0 flex-1')}>
              {firstNotice}
              {sectionBody(section)}
            </div>
          ) : null}
        </div>
      </main>
      <WhereSettingsDialog
        request={whereRequest}
        onClose={() => setWhereRequest(null)}
        scopes={scopes}
        report={reportState.status === 'ready' ? reportState.report : null}
        pickOutcome={scopesRead.lastPick}
        onPick={(title) => void scopesRead.pick(title)}
      />
    </div>
  );
}

/** The exported HTML holds only the neutral loading surface: a restored folder is known after hydration. */
export function HarnessPage({ search }: { search: HarnessSearch }) {
  const hydrated = useHydrated();
  return hydrated ? <HarnessPageInner search={search} /> : <RouteLoadingFallback />;
}
