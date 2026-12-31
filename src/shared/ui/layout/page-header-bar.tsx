import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { usePageFolds, type FoldLine } from '@/shared/lib/navigation/use-page-folds';

import { useFolderCrumb } from './folder-crumb';
import { useBarFit } from './use-bar-fit';

/** The Harness shell pays the 1600px column cap as a gutter, measured against its own `@container/harness`. */
export const HARNESS_GUTTER_X =
  'px-5 md:px-[max(2.5rem,calc((100cqw_-_var(--page-max))/2_+_2.5rem))]' as const;

/**
 * A body's gutter under the title bar. `page` pays `PAGE_FRAME`'s column cap, so a full-width band
 * starts where the column does. The bar takes none of them: its name stands at one x of the window.
 */
export const PAGE_HEADER_FRAMES = {
  page: 'px-5 md:px-[max(2.5rem,calc((100%_-_var(--page-max))/2_+_2.5rem))]',
  /** For panes that start at the rail and meet every edge: `page`'s gutter, stopped at 4.5rem. */
  panes: 'px-5 md:px-[max(2.5rem,min(4.5rem,calc((100%_-_var(--page-max))/2_+_2.5rem)))]',
} as const;

/** What a labelled action does once the bar has no room for its words: they stay spoken and its icon stands alone. */
export const ACTIONS_AS_ICONS = {
  words: 'in-[[data-actions-icons]]:sr-only',
  icon: 'not-in-[[data-actions-icons]]:hidden',
} as const;

/** The page's name: one step with the folder beside it, and told from it by weight and ink. */
const BAR_TITLE =
  'text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' as const;

/** A screen above the open folder, named before it and pressed to go there. */
export const TITLE_BAR_CRUMB =
  'shrink-0 whitespace-nowrap rounded-chip px-1.5 text-body leading-body text-[color:var(--color-text-tertiary)] transition-colors hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]' as const;

/** The bar's two ends: past the window's buttons at either width of the rail, and before what the shell stands at the end. */
const BAR_START = 'pl-(--bar-start)' as const;
const BAR_ENDS = `${BAR_START} pr-[max(var(--app-title-bar-end-room,0px),1.25rem)]` as const;

/**
 * The one title bar of a workbench page, `--app-title-bar-height` tall: the page's name at one x of
 * the window on every screen, the open folder's switcher after it, then the page's views
 * (`TabBar placement="toolbar"`), its live fact and, on the right, its actions. In the installed app a press
 * on anything in it but a control moves the window (`data-tauri-drag-region="deep"`). No lede lives
 * here; it is the first line of the body. What gives way in a narrow bar, and in which order:
 * `bar-fit.ts`. The views then take a row under the bar, `--page-toolbar-height` tall, which does
 * not move the window, and the fact a line of its own; both are one element in either place.
 */
export function PageHeaderBar({
  title,
  tabs,
  meta,
  actions,
  door,
  columns,
  list,
  onMetaAway,
  foldsAt = 'fold',
  tabsBelowAt,
  isOverFolders = false,
  tabsTestId,
  titleAs: Title = 'h1',
}: {
  title: string;
  /** The page's views, in the bar where they fit. */
  tabs?: ReactNode;
  /** A live fact on the title's line, styled by the caller; it fades in when it arrives. */
  meta?: ReactNode;
  /** An action with an icon takes `ACTIONS_AS_ICONS.words` on its words, so that they leave first. */
  actions?: ReactNode;
  /** What opens a surface beside the page: at the title bar's end on every page, tabs or not. */
  door?: ReactNode;
  /**
   * What stands over the body's columns, placed by the caller from the page's left edge, so it keeps its place
   * whatever the page's name is. `from` is where the columns begin: the folder's name gives way before it, and
   * the words that open one stand in its icon's name alone.
   */
  columns?: { from: number; content: ReactNode };
  /**
   * The press that brings back the list a narrow page leaves out (`PageListButton`). Such a page keeps its fact on the
   * row, and the caller cuts what it can.
   */
  list?: ReactNode;
  /** On such a page the fact leaves whole when it does not fit, and the caller says it another way; stable. */
  onMetaAway?: (isAway: boolean) => void;
  /** Where the page leaves its list out. */
  foldsAt?: FoldLine;
  /** The views take their own row by the page's width alone, so they stand at one place on each of them. */
  tabsBelowAt?: FoldLine;
  /** The page shows several folders at once, so the one in front is not named after its title. */
  isOverFolders?: boolean;
  tabsTestId?: string;
  /** `p` where the pane below already owns the page's one h1. */
  titleAs?: 'h1' | 'p';
}) {
  const folder = useFolderCrumb();
  const crumb = isOverFolders ? null : folder;
  const rowRef = useRef<HTMLDivElement>(null);
  const keepsRow = usePageFolds(foldsAt) && Boolean(list);
  const isUnderTabsLine = usePageFolds(tabsBelowAt) && tabsBelowAt !== undefined;
  const { areTabsBelow: isBelowByFit, isMetaBelow, metaHeight } = useBarFit(rowRef, {
    isOff: Boolean(columns),
    hasTabs: Boolean(tabs) && !isUnderTabsLine,
    hasMeta: Boolean(meta),
    hasEnd: Boolean(actions || door),
    keepsRow,
    onMetaAway,
  });
  const areTabsBelow = Boolean(tabs) && (isUnderTabsLine || isBelowByFit);
  // What sticks inside the page stops below what stands under the bar too, not only below the bar.
  const below = [isMetaBelow && `${metaHeight}px`, areTabsBelow && 'var(--page-toolbar-height)'].filter(Boolean).join(' + ');
  useLayoutEffect(() => {
    const page = rowRef.current?.closest<HTMLElement>('[data-page-header-bar]')?.parentElement;
    if (!page || !below) return undefined;
    page.style.setProperty('--page-header-below', `calc(${below})`);
    // A row under the bar takes the place of the space over an area (`areaClass`).
    page.style.setProperty('--area-top', '0px');
    return () => { for (const name of ['--page-header-below', '--area-top']) page.style.removeProperty(name); };
  }, [below]);
  const underMeta: CSSProperties | undefined = areTabsBelow && isMetaBelow ? { marginTop: metaHeight } : undefined;
  return (
    <>
      <TitleBarFrame>
        <div ref={rowRef} data-page-header-row style={columns ? { maxWidth: columns.from } : undefined} className={cn('flex h-full items-center gap-4.5', FOLDER_GIVES_WAY, columns ? BAR_START : BAR_ENDS)}>
          {/* Each part is centred by itself: aligned on a baseline, a taller fact would move the page's name. */}
          <div data-page-header-crumbs className={cn('flex items-center gap-2', columns ? 'min-w-0 [&_:has([data-chip-label])]:min-w-0 [&_:has([data-chip-label])]:shrink [&_[data-open-folder-label]]:sr-only [&_[data-crumb-words]]:sr-only [&_[data-crumb-picture]]:inline-block' : 'shrink-0', TABS_TAKE_THE_LINE)}>
            <Title data-page-title className={cn(BAR_TITLE, 'shrink-0 whitespace-nowrap')}>{title}</Title>
            {crumb ? <FolderCrumbSeat crumb={crumb} /> : null}
            {list}
          </div>
          {tabs ? (
            <div
              data-page-tabs={areTabsBelow ? 'below' : 'bar'}
              data-testid={tabsTestId}
              data-tauri-drag-region={areTabsBelow ? 'false' : undefined}
              style={underMeta}
              className={cn(
                'flex items-center',
                areTabsBelow
                  ? cn('absolute inset-x-0 top-full h-[var(--page-toolbar-height)] bg-[color:var(--color-canvas)]', BAR_ENDS)
                  : cn('h-full', columns ? 'shrink-0' : 'min-w-0'),
              )}
            >
              <div data-page-tabs-body="" className="flex h-full w-max min-w-0 max-w-full items-center">{tabs}</div>
            </div>
          ) : null}
          {/* After the views, so that a fact that comes, changes or goes moves none of them under a pointer. */}
          {meta ? (
            <div
              data-page-header-meta=""
              data-page-header-meta-place={isMetaBelow ? 'below' : 'row'}
              className={cn(
                'motion-swap-in flex items-center',
                // Under the bar it hangs from the bar's lower edge on the row's own gutter; the space
                // after the bar holds its height in the page's flow.
                isMetaBelow ? cn('absolute inset-x-0 top-full min-w-0 bg-[color:var(--color-canvas)] py-2', BAR_ENDS) : 'shrink-0',
              )}
            >
              {meta}
            </div>
          ) : null}
          {/* The actions are bounded by the row, so a child that declares `min-w-0` gives way inside it instead of past the edge. */}
          {actions || door ? (
            <div data-page-header-end="" className="ml-auto flex min-w-0 items-center gap-2">
              {actions}
              {door}
            </div>
          ) : null}
        </div>
        {columns?.content}
      </TitleBarFrame>
      {below ? <div aria-hidden data-page-header-below-space="" className="shrink-0" style={{ height: `calc(${below})` }} /> : null}
    </>
  );
}

/** Projects as tabs may use the whole line, and leave out those that do not fit. */
const TABS_TAKE_THE_LINE = 'has-[[data-project-tabs]]:min-w-0 has-[[data-project-tabs]]:flex-1' as const;

/** Without its name the folder keeps its picture, and the way to all projects its own. */
const FOLDER_GIVES_WAY =
  'data-[folder-name-away]:[&_[data-folder-seat]_[data-chip-label]]:hidden data-[folder-name-away]:[&_[data-chip-picture]]:block data-[folder-name-away]:[&_[data-crumb-words]]:sr-only data-[folder-name-away]:[&_[data-crumb-picture]]:inline-block data-[folder-name-away]:[&_[data-open-folder-label]]:sr-only data-[fact-away]:[&_[data-page-header-meta]]:hidden' as const;

/**
 * The title bar of a pane that is no page yet, such as a folder that is opening: the folder, busy,
 * where the page's bar will hold it, so the chip that started a switch stays in view and in place.
 */
export function FolderTitleBar({ title }: { title: string | null }) {
  const crumb = useFolderCrumb();
  return (
    <TitleBarFrame>
      <div className={cn('flex h-full items-center', BAR_ENDS)}>
        <div className={cn('flex items-center gap-2', TABS_TAKE_THE_LINE)}>
          {title === null ? null : <p className={cn(BAR_TITLE, 'shrink-0 whitespace-nowrap')}>{title}</p>}
          {crumb ? <FolderCrumbSeat crumb={crumb} /> : null}
        </div>
      </div>
    </TitleBarFrame>
  );
}

/**
 * The title bar of a map whose tools stand in it, after its name: the folder leads them, and they fold by
 * their own measure (`use-toolbar-fold.ts`). `end` stands last, before Moru's place. What a tool opens hangs
 * over the map and every panel on it; the bar itself then paints nothing, or it would cut the talk's top off.
 */
export function ToolTitleBar({ title, end, children }: { title: string; end?: ReactNode; children?: ReactNode }) {
  return (
    <TitleBarFrame className="has-[[data-lane-popover=open]]:z-50 has-[[data-lane-popover=open]]:bg-transparent">
      <div data-page-header-row className={cn('flex h-full items-center gap-2', BAR_ENDS)}>
        <h1 data-page-title className={cn(BAR_TITLE, 'shrink-0 whitespace-nowrap')}>{title}</h1>
        {children}
        {end}
      </div>
    </TitleBarFrame>
  );
}

function TitleBarFrame({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      data-page-header-bar=""
      data-tauri-drag-region="deep"
      className={cn('sticky top-0 z-20 h-[var(--app-title-bar-height)] shrink-0 bg-[color:var(--frame-canvas)] [--bar-start:calc(84px-var(--app-nav-rail-width))] in-[.topology-ui-scale]:[--bar-start:calc((84px-var(--app-nav-rail-width))/var(--topology-ui-scale-factor))]', className)}
    >
      {children}
    </div>
  );
}

/** Below `lg` no chrome names the folder. The chip's own inset hangs into the gap, so its name stands 12 after the page's. */
function FolderCrumbSeat({ crumb }: { crumb: ReactNode }) {
  return <div data-folder-seat="" className="-ml-1 flex min-w-0 max-lg:hidden">{crumb}</div>;
}
