import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslations } from 'use-intl';
import { RefreshCw } from 'lucide-react';

import { AGENT_TOOL_LABELS, type AgentTool, type HarnessScanProgress } from '@/entities/agent-files';
import { cn } from '@/shared/lib/cn';
import { HARNESS_VIEWS } from '@/shared/lib/navigation/screen-searches';
import { Button, PageHeaderBar, Select, TabBar } from '@/shared/ui';
import type { TabBarItem } from '@/shared/ui/controls/tab-bar';
import { HARNESS_GUTTER_X } from '@/shared/ui/layout/page-header-bar';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { WhereSettingsButton } from '@/widgets/harness-scopes';
import {
  HarnessScanProgressPanel,
  HarnessSectionView,
  sectionCount,
  sectionProblemCount,
  useHarnessSetupModel,
  type HarnessSectionTab,
  type ToolFilter,
} from '@/widgets/harness-setup';

import type { ExampleRead } from '../../lib/harness-film/harness-example';
import { createHarnessDirector, type Director } from '../../lib/harness-film/harness-director';
import { WINDOW } from '../../lib/harness-film/harness-scene';

export { readExample } from '../../lib/harness-film/harness-example';

const OPENS_ON: HarnessSectionTab = 'context';

const ALL_TOOLS = 'all';

/**
 * The page's two columns, work and a 360px column that sticks to the top of the body, held at two
 * columns whatever the viewport: the window is always the 1024px slot the page lays out at two.
 */
const FILM_COLUMNS =
  'grid grid-cols-[minmax(0,1fr)_22.5rem] items-start gap-x-8 gap-y-6 [&>:last-child]:sticky [&>:last-child]:top-0' as const;

const noop = () => {};

/** The example repository has one worktree, so the app draws no Conflicts tab for it. */
const FILM_VIEWS = HARNESS_VIEWS.filter((id) => id !== 'conflicts');

const isSection = (key: string): key is HarnessSectionTab => key === 'context' || key === 'guardrails' || key === 'checks';

/**
 * The app's Harness page, as the film plays it: the real header with its four tabs and tool chip,
 * the scan panel and one section tab on the example repository, in a window that takes no input and
 * is hidden from assistive technology (the act list beside the film carries the meaning). The
 * film's own nodes live in one layer above the screen; `harness-director.ts` presses the screen's
 * controls and animates what moved. The chip's list is the one thing the film draws itself: the
 * real list is portalled to the page, outside the window.
 */
export function HarnessFilmWindow({
  example,
  scale,
  onReady,
}: {
  example: ExampleRead;
  scale: () => number;
  onReady: (director: Director | null) => void;
}) {
  const t = useTranslations('harness');
  const [generation, setGeneration] = useState(0);
  const [progress, setProgress] = useState<HarnessScanProgress | null>(null);
  const [tab, setTab] = useState<HarnessSectionTab>(OPENS_ON);
  const [filter, setFilter] = useState<ToolFilter>(null);
  /* As on the page, the tabs carry no counts and the chip and Read again wait while the scan reads. */
  const [scanned, setScanned] = useState(false);
  const model = useHarnessSetupModel(example.report, null, filter);
  const root = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const pointer = useRef<SVGSVGElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const toolOptions = [
    { value: ALL_TOOLS, label: t('toolAll') },
    ...model.tools.map((tool) => ({ value: tool, label: AGENT_TOOL_LABELS[tool] })),
  ];
  const handlers = useRef({ scale, onReady, toolOptions, filter });
  useEffect(() => {
    handlers.current = { scale, onReady, toolOptions, filter };
  });

  useEffect(() => {
    if (!root.current || !layer.current || !pointer.current || !ring.current || !scrim.current) return;
    const director = createHarnessDirector({
      root: root.current,
      layer: layer.current,
      pointer: pointer.current as unknown as HTMLElement,
      ring: ring.current,
      scrim: scrim.current,
      progress: example.progress,
      setProgress: (next) => flushSync(() => setProgress(next)),
      remount: () =>
        flushSync(() => {
          setGeneration((value) => value + 1);
          setProgress(null);
          setTab(OPENS_ON);
          setFilter(null);
          setScanned(false);
        }),
      finishScan: () => setScanned(true),
      commit: (update) => flushSync(update),
      toolOptions: () =>
        handlers.current.toolOptions.map((option) => ({ ...option, selected: option.value === (handlers.current.filter ?? ALL_TOOLS) })),
      pickTool: (value) => setFilter(value === ALL_TOOLS ? null : (value as AgentTool)),
      scale: () => handlers.current.scale(),
    });
    handlers.current.onReady(director);
    return () => {
      director.dispose();
      handlers.current.onReady(null);
    };
  }, [example]);

  /* As the page draws them: a section's count under the chip in tertiary ink, a dot where something is to fix. */
  const tabOf = (id: (typeof HARNESS_VIEWS)[number]): TabBarItem => {
    const label = t(`views.${id}`);
    if (!isSection(id) || !scanned) return { key: id, label };
    return { key: id, label, count: sectionCount(model, id), warning: sectionProblemCount(model, id) > 0 };
  };

  return (
    <div
      ref={root}
      inert
      aria-hidden
      data-film-window
      /* The edge is an outline, not a border, so the body keeps the 1024px slot the two columns need. */
      className="relative overflow-hidden bg-[color:var(--color-canvas)] shadow-[var(--shadow-elevation-3)] outline outline-1 outline-[color:var(--color-border-strong)] [&_*]:[scrollbar-width:none]"
      style={{ width: WINDOW.w, height: WINDOW.h, borderRadius: WINDOW.radius }}
    >
      <div key={generation} className="@container/harness isolate flex h-full flex-col">
        <PageHeaderBar
          frame="harness"
          titleAs="p"
          title={t('title')}
          className="static"
          tabs={
            <TabBar
              ariaLabel={t('viewsAria')}
              variant="segmented"
              idPrefix="harness-film"
              activeKey={tab}
              onSelect={(key) => {
                if (isSection(key)) setTab(key);
              }}
              items={FILM_VIEWS.map(tabOf)}
            />
          }
          actions={
            <>
              {/* Hidden, not absent, while the scan reads: the buttons beside them hold their places. */}
              <span
                data-film-chip
                className={cn('inline-flex items-center gap-1 text-label text-[color:var(--color-text-tertiary)]', !scanned && 'invisible')}
              >
                <span aria-hidden>{t('chip.label')}</span>
                <Select quiet size="sm" ariaLabel={t('chip.label')} value={filter ?? ALL_TOOLS} options={toolOptions} onChange={noop} />
              </span>
              <WhereSettingsButton onClick={noop} />
              <Button
                variant="ghost"
                size="sm"
                tabIndex={-1}
                data-film-reread
                className={cn('border-[color:var(--color-border-soft)] text-[color:var(--color-text-secondary)]', !scanned && 'invisible')}
              >
                <RefreshCw size={ICON_SIZE.sm} aria-hidden />
                <span>{t('reread')}</span>
              </Button>
            </>
          }
        />
        {/* The page's one scroller, which only the director scrolls. */}
        <div data-film-body className={cn('relative min-h-0 flex-1 overflow-hidden pt-6 pb-[var(--page-bottom-breath)]', HARNESS_GUTTER_X)}>
          <HarnessSectionView
            tab={tab}
            model={model}
            report={example.report}
            filter={filter}
            columnsClassName={FILM_COLUMNS}
            onResetFilter={() => setFilter(null)}
            showVendorMarks={false}
          />
          <div data-film-scan className="absolute inset-0 flex flex-col justify-center bg-[color:var(--color-canvas)]">
            <HarnessScanProgressPanel progress={progress} />
          </div>
        </div>
      </div>
      <div aria-hidden className="pointer-events-none absolute inset-x-[14px] top-0 z-40 h-px bg-[color:var(--color-overlay-2)]" />
      <div ref={layer} data-film-layer className="pointer-events-none absolute inset-0 z-30">
        <div
          ref={scrim}
          data-film-node="scrim"
          className="absolute inset-0 z-[2] bg-[color:var(--color-canvas)] opacity-0"
        />
        <div
          ref={ring}
          data-film-node="ring"
          className="absolute z-[3] opacity-0 outline outline-[1.5px] outline-[color:var(--color-indigo-pale-a28)]"
        />
        <svg
          ref={pointer}
          data-film-node="pointer"
          width="18"
          height="18"
          viewBox="0 0 18 18"
          className="absolute left-0 top-0 z-[4] origin-top-left opacity-0"
        >
          <path
            d="M1.5 1.5 L1.5 15 L5.2 11.4 L7.9 16.6 L10.2 15.4 L7.6 10.3 L12.8 10.3 Z"
            fill="var(--color-text-primary)"
            stroke="var(--color-canvas)"
            strokeWidth="1"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
}
