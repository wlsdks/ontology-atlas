import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useTranslations } from 'use-intl';

import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { COMPUTER_VIEWS, type ComputerSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { isWorkStatusAvailable } from '@/shared/lib/work-status/tauri-work-status';
import { Button, PageHeaderBar } from '@/shared/ui';
import { TabBar } from '@/shared/ui/controls/tab-bar';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { useComputerFolder, useDiskRun, useNamedMonitor, useNotedChecks, usePageVisible, type MonitorGo, type MonitorRead } from '@/widgets/work-monitor';

import type { Chart, ChartChoice } from '../model/chart-choice';
import { ChecksTab } from './checks/ChecksTab';
import { CleanUpTab } from './clean-up/CleanUpTab';
import { Overview, OverviewToCome } from './overview/Overview';
import { PortsTab } from './ports/PortsTab';

type View = (typeof COMPUTER_VIEWS)[number];
const TAB_VIEWS = ['overview', 'checks', 'ports', 'clean-up'] as const satisfies readonly View[];
type Tab = (typeof TAB_VIEWS)[number];
/** The first tab answers to three addresses: `chart`, which was a tab of its own, and `table`, with all programs. */
const tabOf = (view: View): Tab => (view === 'chart' || view === 'table' ? 'overview' : view);

const subscribe = () => () => {};
const notInBrowser = () => false;
const TABS = 'computer';

function Page({ tabs, actions, children }: { tabs?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  const t = useTranslations('thisComputer');
  return (
    <main id="main" tabIndex={-1} data-testid="this-computer" className="topology-ui-scale flex h-full min-h-0 flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)] outline-none">
      <PageHeaderBar title={t('title')} tabs={tabs} actions={actions} />
      {children}
    </main>
  );
}

const Panel = ({ tab, children }: { tab: Tab; children: ReactNode }) => (
  <div role="tabpanel" id={`${TABS}-tabpanel-${tab}`} aria-labelledby={`${TABS}-tab-${tab}`} className="flex min-h-0 flex-1 flex-col">{children}</div>
);

/** What stands in the way of reading this computer, and what to press about it. */
function Instead({ testId, words, children }: { testId: string; words: string; children?: ReactNode }) {
  return (
    <div className="grid min-h-0 flex-1 place-items-center p-6">
      <div data-testid={testId} className="flex w-full max-w-120 flex-col items-start gap-5 rounded-panel bg-(--computer-work) p-7.5">
        <p className="text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{words}</p>
        {children}
      </div>
    </div>
  );
}

/** Which view the address opens; the plain one, which the rail links to, opens the view left last. */
function useViews(search: ComputerSearch) {
  const own = useTranslations('thisComputer');
  const replaceSearch = useReplaceSearch<ComputerSearch>();
  const [left, remember] = useArrivalMemory<Tab>('this-computer:view', 'overview');
  const view: View = search.view ?? left;
  const tab = tabOf(view);
  useEffect(() => {
    if (tab !== left) remember(tab);
  }, [tab, left, remember]);
  const show = (next: View) => void replaceSearch((previous) => ({ ...previous, view: next }));
  const tabs = (
    <TabBar placement="toolbar" idPrefix={TABS} testId="computer-views" ariaLabel={own('title')} activeKey={tab}
      items={TAB_VIEWS.map((key) => ({ key, label: own(key === 'clean-up' ? 'view.cleanUp' : `view.${key}`) }))}
      onSelect={(key) => show(key as Tab)} />
  );
  return { view, tab, show, tabs };
}

/** This computer now and in its last minutes, who has which port, and what can go from the disk. */
export function ThisComputerPage({ search }: { search: ComputerSearch }) {
  const t = useTranslations('workStatus');
  const connect = useTranslations('codeFolder');
  const isNative = useSyncExternalStore(subscribe, isWorkStatusAvailable, notInBrowser);
  const { read, isRootKnown, needsFolder, choose } = useComputerFolder(isNative);
  const { tab, tabs } = useViews(search);
  // The bridge answers after hydration; until then the header stands alone.
  if (!isNative) return <Page />;
  if (!isRootKnown) return <Page tabs={tabs}>{tab === 'overview' ? <Panel tab={tab}><OverviewToCome minutes={search.span === '5' ? 5 : 15} /></Panel> : null}</Page>;
  if (needsFolder) {
    return (
      <Page>
        <Instead testId="computer-needs-folder" words={t('resources.needsFolder')}><Button size="md" variant="primary" onClick={() => void choose()}>{connect('pickerTitle')}</Button></Instead>
      </Page>
    );
  }
  return <Computer key={read.root} read={read} search={search} />;
}

/** The chart opens as the person left it, unless the address says otherwise. */
function useChart(root: string, search: ComputerSearch): Chart {
  const replaceSearch = useReplaceSearch<ComputerSearch>();
  const [kept, keep] = useArrivalMemory<Pick<ChartChoice, 'unit' | 'span'>>(`this-computer:chart:${root}`, { unit: 'cpu', span: 15 });
  const unit = search.unit ?? kept.unit;
  const span = search.span === undefined ? kept.span : search.span === '5' ? 5 : 15;
  const at = search.at === undefined ? null : Number(search.at);
  return useMemo(() => ({
    unit,
    span,
    at,
    choose({ session, ...patch }) {
      const next = { unit, span, at, ...patch };
      keep({ unit: next.unit, span: next.span });
      void replaceSearch((previous) => ({
        ...previous,
        session: session ?? previous.session,
        unit: next.unit,
        span: next.span === 5 ? '5' : '15',
        at: next.at === null ? undefined : String(Math.round(next.at)),
      }));
    },
  }), [unit, span, at, keep, replaceSearch]);
}

function Computer({ read, search }: { read: Omit<MonitorRead, 'search' | 'go'>; search: ComputerSearch }) {
  const t = useTranslations('workStatus');
  const navigate = useNavigate({ from: '/$locale' });
  const replaceSearch = useReplaceSearch<ComputerSearch>();
  const { view, tab, show, tabs } = useViews(search);
  const go = useMemo<MonitorGo>(() => ({
    openTab: (to, { session } = {}) => void navigate({ to: '/$locale/work-status/', search: { view: to === 'sessions' ? undefined : to, session: session ?? undefined } }),
    select: (session) => void replaceSearch((previous) => ({ ...previous, session: session ?? undefined })),
    nameTask: () => undefined,
    step: () => undefined,
  }), [navigate, replaceSearch]);
  const { session, port } = search;
  const isAtAGlance = tab === 'overview';
  const disk = useDiskRun(read.root, usePageVisible() && isAtAGlance);
  // Commits stand on the lanes of the first tab, and what changed after a check in the second.
  const monitor = useNamedMonitor({ ...read, watchesFiles: false, readsChanges: isAtAGlance || tab === 'checks', search: useMemo(() => ({ session }), [session]), go });
  useNotedChecks(monitor);
  const chart = useChart(read.root, search);
  if (monitor.platform !== 'macos') return <Page><Instead testId="monitor-platform" words={t(`platform.${monitor.platform}`)} /></Page>;
  const openPort = (next: number | null) => void replaceSearch((previous) => ({ ...previous, view: 'ports', port: next === null ? undefined : String(next) }));
  const actions = !isAtAGlance ? null : (
    <div className="flex flex-none items-center gap-2">
      {monitor.switches.load ? <SegmentedControl size="md" ariaLabel={`${t('timeline.cpu')}, ${t('timeline.memory')}`} testId="timeline-unit" value={chart.unit} options={[{ value: 'cpu', label: t('timeline.cpu') }, { value: 'memory', label: t('timeline.memory') }]} onChange={(unit) => chart.choose({ unit })} /> : null}
      <SegmentedControl size="md" ariaLabel={t('timeline.time')} testId="timeline-span" value={chart.span} options={([5, 15] as const).map((each) => ({ value: each, label: t('timeline.range', { minutes: each }) }))} onChange={(span) => chart.choose({ span })} />
    </div>
  );
  return (
    <Page tabs={tabs} actions={actions}>
      <Panel tab={tab}>
        {tab === 'overview' ? (
          <Overview monitor={monitor} disk={disk} chart={chart} showsAll={view === 'table'} onShowAll={(isAll) => show(isAll ? 'table' : 'overview')} onPort={openPort} onCleanUp={() => show('clean-up')} onWork={() => go.openTab('sessions')} onChecks={() => show('checks')} />
        ) : null}
        {tab === 'checks' ? <ChecksTab monitor={monitor} /> : null}
        {tab === 'ports' ? <PortsTab monitor={monitor} port={port === undefined ? undefined : Number(port)} onPort={openPort} /> : null}
        {tab === 'clean-up' ? <CleanUpTab monitor={monitor} /> : null}
      </Panel>
    </Page>
  );
}
