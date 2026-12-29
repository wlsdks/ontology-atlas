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
import { diskNow, nextStep, useComputerFolder, useDiskRun, useNamedMonitor, usePageVisible, type MonitorGo, type MonitorRead } from '@/widgets/work-monitor';

import type { Chart, ChartChoice } from '../model/chart-choice';
import { windowOf } from './chart/timeline-series';
import { TimelineTab } from './chart/TimelineTab';
import { Overview, OverviewToCome, type Side } from './overview/Overview';
import { PortsTab } from './ports/PortsTab';

type View = (typeof COMPUTER_VIEWS)[number];
const TAB_VIEWS = ['overview', 'chart', 'ports'] as const satisfies readonly View[];
type Tab = (typeof TAB_VIEWS)[number];
/** What the first tab shows at each address of it; the disk always stands there, so its own address opens the same. */
const SIDE_AT: Record<Exclude<View, 'chart' | 'ports'>, Side> = { overview: 'glance', table: 'programs', disk: 'glance' };
const VIEW_OF: Record<Side, View> = { glance: 'overview', programs: 'table' };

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

/** Which view the address opens; the plain one, which the rail links to, opens the view left last. */
function useViews(search: ComputerSearch) {
  const own = useTranslations('thisComputer');
  const replaceSearch = useReplaceSearch<ComputerSearch>();
  const [left, remember] = useArrivalMemory<Tab>('this-computer:view', 'overview');
  const view: View = search.view ?? left;
  const tab: Tab = view === 'chart' || view === 'ports' ? view : 'overview';
  useEffect(() => {
    if (tab !== left) remember(tab);
  }, [tab, left, remember]);
  const show = (next: View) => void replaceSearch((previous) => ({ ...previous, view: next }));
  const tabs = (
    <TabBar placement="toolbar" idPrefix={TABS} testId="computer-views" ariaLabel={own('title')} activeKey={tab}
      items={TAB_VIEWS.map((key) => ({ key, label: own(`view.${key}`) }))}
      onSelect={(key) => show(key as Tab)} />
  );
  return { view, tab, show, tabs };
}

/** This computer now, its last minutes as a chart, and who has which port. */
export function ThisComputerPage({ search }: { search: ComputerSearch }) {
  const t = useTranslations('workStatus');
  const connect = useTranslations('codeFolder');
  const isNative = useSyncExternalStore(subscribe, isWorkStatusAvailable, notInBrowser);
  const { read, isRootKnown, needsFolder, choose } = useComputerFolder(isNative);
  const { tab, tabs } = useViews(search);
  // The bridge answers after hydration; until then the header stands alone.
  if (!isNative) return <Page />;
  if (!isRootKnown) return <Page tabs={tabs}>{tab === 'chart' ? null : <Panel tab={tab}><OverviewToCome /></Panel>}</Page>;
  if (needsFolder) {
    return (
      <Page>
        <div data-testid="computer-needs-folder" className="px-8 pt-5 text-body leading-body">
          <p className="text-[color:var(--color-text-secondary)]">{t('resources.needsFolder')}</p>
          <Button size="md" variant="primary" className="mt-4" onClick={() => void choose()}>{connect('pickerTitle')}</Button>
        </div>
      </Page>
    );
  }
  return <Computer key={read.root} read={read} search={search} />;
}

/** The chart opens as the person left it, unless the address says otherwise. */
function useChart(root: string, search: ComputerSearch): Chart {
  const replaceSearch = useReplaceSearch<ComputerSearch>();
  const [kept, keep] = useArrivalMemory<Pick<ChartChoice, 'unit' | 'span'>>(`this-computer:chart:${root}`, { unit: 'cpu', span: null });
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
        span: next.span === null ? undefined : next.span === 5 ? '5' : '15',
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
    openTab: (tab, to) => void navigate({ to: '/$locale/work-status/', search: { view: tab === 'sessions' ? undefined : tab, session: to?.session ?? undefined } }),
    select: (session) => void replaceSearch((previous) => ({ ...previous, session: session ?? undefined })),
    nameTask: () => undefined,
  }), [navigate, replaceSearch]);
  const { session } = search;
  const disk = useDiskRun(read.root, usePageVisible() && tab === 'overview');
  const offered = diskNow(disk);
  // Commits stand on the chart, and the disk offers the merged worktrees once no build output can go; else Git is asked nothing.
  const readsChanges = tab === 'chart' || view === 'disk' || (offered !== null && nextStep(offered) === null);
  const monitor = useNamedMonitor({ ...read, watchesFiles: false, readsChanges, search: useMemo(() => ({ session }), [session]), go });
  const chart = useChart(read.root, search);
  if (monitor.platform !== 'macos') {
    return <Page><p data-testid="monitor-platform" className="max-w-prose px-8 pt-5 text-body leading-body text-[color:var(--color-text-secondary)]">{t(`platform.${monitor.platform}`)}</p></Page>;
  }
  const isOff = !monitor.switches.load;
  const { minutes } = windowOf(monitor.load.history, monitor.nowMs, chart.span ?? (isOff ? 15 : null));
  const actions = view !== 'chart' ? null : (
    <div className="flex flex-none items-center gap-2">
      {isOff ? null : <SegmentedControl ariaLabel={`${t('timeline.cpu')}, ${t('timeline.memory')}`} testId="timeline-unit" value={chart.unit} options={[{ value: 'cpu', label: t('timeline.cpu') }, { value: 'memory', label: t('timeline.memory') }]} onChange={(unit) => chart.choose({ unit })} />}
      <SegmentedControl ariaLabel={t('timeline.time')} testId="timeline-span" value={minutes} options={([5, 15] as const).map((each) => ({ value: each, label: t('timeline.range', { minutes: each }) }))} onChange={(span) => chart.choose({ span })} />
    </div>
  );
  return (
    <Page tabs={tabs} actions={actions}>
      <Panel tab={tab}>
        {view === 'chart' ? <TimelineTab monitor={monitor} chart={chart} /> : view === 'ports' ? <PortsTab monitor={monitor} /> : <Overview monitor={monitor} disk={disk} side={SIDE_AT[view]} onSide={(side) => show(VIEW_OF[side])} />}
      </Panel>
    </Page>
  );
}
