import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { useFolderCrumb } from './folder-crumb';

/** The Harness shell pays the 1600px column cap as a gutter, measured against its own `@container/harness`. */
export const HARNESS_GUTTER_X =
  'px-5 md:px-[max(2.5rem,calc((100cqw_-_var(--page-max))/2_+_2.5rem))]' as const;

/**
 * `page` pays `PAGE_FRAME`'s column cap as a gutter, so the title starts at one x on every destination
 * and the divider meets both edges; a narrower body centres beneath it.
 */
export const PAGE_HEADER_FRAMES = {
  harness: HARNESS_GUTTER_X,
  /** Harness › Setup composes for the whole pane, so at 2000px and wider its stages and evidence share the width a cap would leave empty. */
  harnessFull: 'px-5 md:px-10',
  page: 'px-5 md:px-[max(2.5rem,calc((100%_-_var(--page-max))/2_+_2.5rem))]',
  /** Git's track draws two plates a glance apart, so its frame is `--git-page-max` wide. */
  git: 'px-5 md:px-[max(2.5rem,calc((100%_-_var(--git-page-max))/2_+_2.5rem))]',
} as const;

export type PageHeaderFrame = keyof typeof PAGE_HEADER_FRAMES;

/** The page's name at a UI step: the bar says where you are; it is not the page's headline. */
const BAR_TITLE =
  'text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' as const;

/**
 * The one title bar of a workbench page, `--app-title-bar-height` tall: the open folder's switcher
 * and the page's name read as a breadcrumb, a fact on their baseline, an optional segmented view
 * switcher, and the page's actions on the right. In the installed app a press on anything but a
 * control moves the window (`data-tauri-drag-region="deep"`). No lede lives here; it is the first
 * line of the body.
 */
export function PageHeaderBar({
  frame,
  title,
  tabs,
  meta,
  actions,
  tabsTestId,
  titleClassName,
  titleAs: Title = 'h1',
  className,
}: {
  frame: PageHeaderFrame;
  title: string;
  tabs?: ReactNode;
  /** A live fact on the title's baseline, styled by the caller; it fades in when it arrives. */
  meta?: ReactNode;
  actions?: ReactNode;
  tabsTestId?: string;
  /** For a page whose tabs need the whole row at a narrow width, e.g. `max-md:sr-only`. */
  titleClassName?: string;
  /** `p` where the pane below already owns the page's one h1. */
  titleAs?: 'h1' | 'p';
  className?: string;
}) {
  const crumb = useFolderCrumb('bar');
  return (
    <TitleBarFrame className={className}>
      <div data-page-header-row className={cn('flex h-full items-center gap-5', PAGE_HEADER_FRAMES[frame])}>
        <div data-page-header-crumbs className="flex shrink-0 items-baseline gap-2">
          {crumb ? (
            <>
              <FolderCrumbSeat crumb={crumb} />
              <span aria-hidden className="text-body leading-body text-[color:var(--color-text-quaternary)] max-lg:hidden">/</span>
            </>
          ) : null}
          <Title data-page-title className={cn(BAR_TITLE, 'shrink-0 whitespace-nowrap', tabs && 'max-sm:sr-only', titleClassName)}>{title}</Title>
          {meta ? <div data-page-header-meta="" className="motion-swap-in ml-1 flex min-w-0 items-baseline">{meta}</div> : null}
        </div>
        {tabs ? (
          <div data-testid={tabsTestId} className="min-w-0">
            {tabs}
          </div>
        ) : null}
        {/*
          Alone beside the title, the actions are bounded by the row, so a child that declares
          `min-w-0` gives way inside it instead of past the edge. Beside tabs, the tabs give way.
        */}
        {actions ? <div className={cn('ml-auto flex items-center gap-2', tabs ? 'shrink-0' : 'min-w-0')}>{actions}</div> : null}
      </div>
    </TitleBarFrame>
  );
}

/**
 * The title bar of a pane that is no page yet, such as a folder that is opening: the folder alone,
 * busy, where the page's bar will hold it, so the chip that started a switch stays in view.
 */
export function FolderTitleBar() {
  const crumb = useFolderCrumb('bar');
  return (
    <TitleBarFrame>
      <div className={cn('flex h-full items-center', PAGE_HEADER_FRAMES.page)}>
        {crumb ? <FolderCrumbSeat crumb={crumb} /> : null}
      </div>
    </TitleBarFrame>
  );
}

function TitleBarFrame({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      data-page-header-bar=""
      data-tauri-drag-region="deep"
      className={cn('sticky top-0 z-20 h-[var(--app-title-bar-height)] shrink-0 border-b border-[color:var(--color-divider)] bg-[color:var(--color-canvas)]', className)}
    >
      {children}
    </div>
  );
}

/** Below `lg` no chrome names the folder. The chip's inset hangs left so its name starts on the gutter. */
function FolderCrumbSeat({ crumb }: { crumb: ReactNode }) {
  return <div className="-ml-2 flex max-lg:hidden">{crumb}</div>;
}
