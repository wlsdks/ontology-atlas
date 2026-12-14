import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { AGENT_TOOL_LABELS, type AgentTool } from '@/entities/agent-files';
import { useHarnessConflicts } from '@/entities/harness-conflicts';
import { useHarnessImprove } from '@/entities/harness-improve';
import { useDataSourceMode, useLocalVaultState, useOpenFolderManifest } from '@/entities/vault-session';
import { harnessImproveAvailable, type HarnessImproveState } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { RefreshCw } from 'lucide-react';

import { Button, FeatureStage, InfoHint, PageHeaderBar, RouteLoadingFallback, Select, Surface, TabBar } from '@/shared/ui';
import type { TabBarItem } from '@/shared/ui/controls/tab-bar';
import { BrandPortrait } from '@/shared/ui/marks/moru/brand-portrait';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { cn } from '@/shared/lib/cn';

import { HARNESS_VIEWS, harnessSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { useScreenSearch } from '@/shared/lib/navigation/use-screen-search';
import { resolveAddressView, withHarnessView, type HarnessSearch, type HarnessView } from '../lib/harness-view-state';
import { useHarnessReport } from '@/features/harness-report';
import { projectSlugsOfDocs } from '@/features/project-source-binding';
import {
  HarnessScanProgressPanel,
  HarnessSectionView,
  sectionCount,
  sectionProblemCount,
  useHarnessSetupModel,
  type HarnessSectionTab,
  type ToolFilter,
} from '@/widgets/harness-setup';
import {
  HEADER_ACTION_LABEL,
  useHarnessScopes,
  WhereSettingsButton,
  WhereSettingsDialog,
  type WhereSettingsRequest,
} from '@/widgets/harness-scopes';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { useHarnessFixDraft } from '../model/use-harness-fix-draft';
import { HarnessConnectSource } from './HarnessConnectSource';
import { HarnessGrantSource } from './HarnessGrantSource';
import { HarnessRebindSource } from './HarnessRebindSource';
import { HarnessSkippedLine } from './HarnessSkippedLine';
import { ConflictsHeaderActions } from './conflicts/ConflictsHeaderActions';
import { HarnessConflictsView } from './conflicts/HarnessConflictsView';
import { HarnessImproveView } from './improve/HarnessImproveView';
import { ImproveFirstCheckNotice } from './improve/ImproveFirstCheckNotice';
import { HARNESS_COLUMNS, HARNESS_FRAME_CONTAINER, HARNESS_GUTTER_X, useStickyAside } from './harness-frame';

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

function isRefusedBinding(code: string | null): code is string {
  return code !== null && REFUSED_BINDING_CODES.has(code);
}

/** The read named no repository the app may read: an ungranted folder or a refused record. */
function leavesNoReadableRoot(code: string | null) {
  return code === 'source-root-not-granted' || isRefusedBinding(code);
}

function failedReasonKey(code: string | null) {
  if (code === 'harness-source-missing') return 'failedMissing';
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
      return state.sourceRoot;
    case 'loading':
      return state.sourceRoot === '' ? undefined : state.sourceRoot;
    case 'failed':
      return leavesNoReadableRoot(state.code) || state.sourceRoot === '' ? null : state.sourceRoot;
    default:
      return null;
  }
}

/** Improve's last check read nothing at all: no session, no note, no proposal. */
function readNothing(state: HarnessImproveState | null): boolean {
  return (
    state !== null &&
    state.status.checkedAtMs !== null &&
    state.read.sessions + state.read.subagents === 0 &&
    state.read.notes === 0 &&
    state.proposals.length === 0
  );
}

function HarnessPageInner({ search }: { search: HarnessSearch }) {
  const t = useTranslations('harness');
  const [reloadNonce, setReloadNonce] = useState(0);
  /* The page keeps the last pick: the read it starts unmounts the stage that made it. */
  const [grantPick, setGrantPick] = useState<string | null>(null);
  /* A lens held across the tabs and dropped on leaving Harness; not part of the address. */
  const [filter, setFilter] = useState<ToolFilter>(null);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  useStickyAside(scroller);
  const rereadHarness = useCallback(() => {
    scroller?.focus({ preventScroll: true });
    setReloadNonce((n) => n + 1);
  }, [scroller]);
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
  const scopesRead = useHarnessScopes(
    mode === 'local' && localVault.status === 'loaded' ? localVault.handle : null,
    projectSlugs,
    reloadNonce,
  );
  const scopes = scopesRead.state.status === 'ready' ? scopesRead.state.scopes : null;
  const model = useHarnessSetupModel(reportState.status === 'ready' ? reportState.report : null, scopes, filter);
  const askAgent = useHarnessFixDraft(localVault.handle ? (getTauriVaultRootPath(localVault.handle) ?? null) : null);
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
  // Read as of the router's latest navigation: a tab chosen by keyboard is focused and selected in one render.
  const view = resolveAddressView(useScreenSearch(search, harnessSearch), {
    drawn: improveRoot !== null,
    empty: readNothing(improveState),
  });
  const section: HarnessSectionTab | null = view === 'improve' || view === 'conflicts' ? null : view;
  /* At the top of the section tabs until the first check ends; Improve draws it in its own not-checked block. */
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
            void noticeActions.noticeShown().catch(() => undefined);
          }
        : null,
    [improveRoot, improveState?.noticeShown, noticeActions],
  );
  // A replace, not a push: a view switch is not a new place, and Back should leave the screen.
  const replaceSearch = useReplaceSearch<HarnessSearch>();

  /* `loading` stays true for the whole read, so this starts one timer per read; the panel appears only if the read outlasts it. */
  const loading = reportState.status === 'loading';
  const [waitedPastThreshold, setWaitedPastThreshold] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const timer = window.setTimeout(() => setWaitedPastThreshold(true), PROGRESS_REVEAL_MS);
    /* The reset lives in the cleanup: a setState in the effect body cascades renders and `react-hooks/set-state-in-effect` refuses it. */
    return () => {
      window.clearTimeout(timer);
      setWaitedPastThreshold(false);
    };
  }, [loading]);

  /* No source, an ungranted or refused one, or an unsupported platform: the door or stage fills the page with no tabs (decision 8e69bcb5). */
  const door =
    reportState.status === 'no-source' ||
    (reportState.status === 'failed' &&
      (leavesNoReadableRoot(reportState.code) || reportState.code === 'harness-unsupported-platform'));
  const views = HARNESS_VIEWS.filter((id) => (id === 'improve' ? improveRoot !== null : id !== 'conflicts' || conflicts.drawn));
  /*
   * Improve's count is the rail's, in the accent, only above zero; a section's is its items under
   * the chip in tertiary ink, none while the scan reads or failed, with a dot where something is
   * to fix. Conflicts counts its pairs the same way, none while the latest comparison failed.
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
      const count = conflicts.count ?? undefined;
      return { key: id, label, count, warning: count !== undefined && count > 0, ariaLabel: count === undefined ? undefined : t('tabs.conflictsAria', { label, count }) };
    }
    if (!model) return { key: id, label };
    const count = sectionCount(model, id);
    const problems = sectionProblemCount(model, id);
    if (count === undefined) {
      return problems > 0 ? { key: id, label, count: problems, warning: true, ariaLabel: t('tabs.problemsAria', { label, problems }) } : { key: id, label };
    }
    return { key: id, label, count, warning: problems > 0, ariaLabel: t('tabs.sectionAria', { label, count, problems }) };
  };
  const switcher = door ? null : (
    /* A tab set, not a radiogroup: the labels swap whole panels (APG), and specs assert no `radio` role on this route. */
    <TabBar
      ariaLabel={t('viewsAria')}
      variant="segmented"
      idPrefix="harness"
      activeKey={view}
      onSelect={(key) => {
        const next = HARNESS_VIEWS.find((candidate) => candidate === key);
        if (next) replaceSearch((previous) => withHarnessView(previous, next));
      }}
      items={views.map(tabOf)}
    />
  );

  const tools = model?.tools ?? [];
  const chip =
    door || tools.length < 2 || view === 'conflicts' ? null : section === null ? (
      <span data-testid="harness-tool-chip" className="inline-flex items-center gap-1.5 text-label text-[color:var(--color-text-tertiary)]">
        {t('chip.improveOnly')}
        <InfoHint label={t('info.label')} align="right">
          <p className="text-label text-[color:var(--color-text-secondary)]">{t('chip.improveOnlyInfo')}</p>
        </InfoHint>
      </span>
    ) : (
      <span data-testid="harness-tool-chip" className="inline-flex items-center gap-1 text-label text-[color:var(--color-text-tertiary)]">
        <span aria-hidden className="max-sm:sr-only">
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

  const sectionBody = (tab: HarnessSectionTab) =>
    reportState.status === 'ready' && model ? (
      <div className="architecture-result-arrive">
        <HarnessSkippedLine skipped={reportState.report.skipped} />
        <HarnessSectionView
          tab={tab}
          model={model}
          report={reportState.report}
          filter={filter}
          columnsClassName={HARNESS_COLUMNS}
          scopes={scopes}
          scopesReading={scopesRead.state.status === 'reading'}
          onResetFilter={() => setFilter(null)}
          onExplainScope={(tool, row) => setWhereRequest({ tool, kind: 'hooks', row })}
          onAskAgent={askAgent}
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
            {t(failedReasonKey(reportState.code), { path: reportState.sourceRoot })}
          </span>
        }
        action={
          <Button variant="outline" size="lg" data-testid="harness-retry" className="atlas-touch-floor atlas-touch-floor-wide" onClick={() => setReloadNonce((n) => n + 1)}>
            {t('retry')}
          </Button>
        }
      />
    ) : null;

  const doorBody =
    reportState.status === 'no-source' && localVault.handle ? (
      <HarnessConnectSource
        vaultHandle={localVault.handle}
        projectSlug={projectSlugs[0] ?? null}
        docs={localVault.manifest?.docs}
        onConnected={rereadHarness}
      />
    ) : reportState.status === 'failed' && reportState.code === 'source-root-not-granted' ? (
      <HarnessGrantSource
        sourceRoot={reportState.sourceRoot}
        lastPick={grantPick}
        onPicked={(path) => {
          setGrantPick(path);
          rereadHarness();
        }}
      />
    ) : reportState.status === 'failed' && isRefusedBinding(reportState.code) ? (
      <HarnessRebindSource sourceRoot={reportState.sourceRoot} code={reportState.code} />
    ) : door ? (
      sectionBody('context')
    ) : null;

  /* An address can name Conflicts while its tab is not drawn: the panel then names itself. */
  const tabless = view === 'conflicts' && !conflicts.drawn;
  const fills = door || (section !== null && reportState.status !== 'ready');

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', HARNESS_FRAME_CONTAINER)}>
      <PageHeaderBar
        frame="harness"
        title={t('title')}
        tabsTestId="harness-views"
        tabs={switcher}
        actions={
          door ? null : (
            <>
              {chip}
              {view === 'conflicts' ? <ConflictsHeaderActions conflicts={conflicts} /> : null}
              {section !== null ? <WhereSettingsButton onClick={() => setWhereRequest({})} /> : null}
              {section !== null && reportState.status === 'ready' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  data-testid="harness-overview-retry"
                  className="border-[color:var(--color-border-soft)] text-[color:var(--color-text-secondary)]"
                  title={t('reread')}
                  onClick={rereadHarness}
                >
                  <RefreshCw size={ICON_SIZE.sm} aria-hidden />
                  <span className={HEADER_ACTION_LABEL}>{t('reread')}</span>
                </Button>
              ) : null}
            </>
          )
        }
      />

      {/*
        * The panel is the `main` landmark (the skip link and sweeps wait on it). `role="tabpanel"`
        * overrides the implicit landmark role, so the landmark is outside and the tabpanel inside.
        * The tabpanel is the page's one scroller and the sticky right columns' origin.
        */}
      <main id="main" className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          role={door ? undefined : 'tabpanel'}
          id={door ? undefined : `harness-tabpanel-${view}`}
          aria-labelledby={door || tabless ? undefined : `harness-tab-${view}`}
          aria-label={tabless && !door ? t('views.conflicts') : undefined}
          tabIndex={-1}
          ref={setScroller}
          data-testid="harness-scroll"
          /* Tab-bar reserve plus breath, the calc `globals.css` uses for the download band below `lg`. */
          /* The header row ends in a rule, not padding, so the body brings its own top inset; the
             unread stage centres itself in its own inset, so it takes none and fits 1040x720. */
          className={cn(
            'min-h-0 flex-1 overflow-y-auto pb-[calc(var(--topology-mobile-bottom-tab-reserve)+var(--page-bottom-breath))] lg:pb-[var(--page-bottom-breath)] max-lg:scroll-pb-[calc(var(--topology-mobile-bottom-tab-reserve)+var(--page-bottom-breath))]',
            HARNESS_GUTTER_X,
            !door && 'pt-6',
            fills && 'flex flex-col',
          )}
        >
          {door ? (
            doorBody
          ) : view === 'conflicts' ? (
            <HarnessConflictsView key={improveRoot} conflicts={conflicts} />
          ) : section === null && improveRoot !== null ? (
            <HarnessImproveView key={improveRoot} repoRoot={improveRoot} improve={improve} onNoticeRendered={reportNotice} />
          ) : section !== null ? (
            <div className={cn('flex w-full flex-col gap-5', fills && 'min-h-0 flex-1')}>
              {showFirstNotice ? <ImproveFirstCheckNotice onRendered={reportNotice} /> : null}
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
