import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useLineDrag } from '@/shared/lib/list-rows/use-line-drag';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { controlClass } from '@/shared/ui/control-class';
import { Tooltip, TooltipProvider } from '@/shared/ui/hints/tooltip';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { tabsThatFit } from '../../lib/tabs-that-fit';
import { passFocusToNextPane, takePassedFocus } from '../../model/focus-across-panes';
import { useProjectTabs, type ProjectTabsState, type TabProject } from '../../model/ProjectTabsProvider';
import { VaultSwitchChip } from '../VaultSwitchChip';
import { AddProject } from './AddProject';
import { MoreProjects, MoreProjectsWidth } from './MoreProjects';

const GAP_PX = 2;
/** The name has the cross's own room at its end, so that it never lies over a letter, and as much before it; in the open tab, whose cross always shows, the two stand at the middle together. */
const TAB_BOX = 'h-7 w-auto shrink-0 px-5 py-0 whitespace-nowrap';
/** The only project has no cross, so its name needs no room for one. */
const ONLY_TAB_BOX = 'px-4';

/** The projects that stand as tabs in the seat of the folder's chip, the only one too. */
export function ProjectTabs({ onNew }: { onNew: () => void }) {
  const projects = useProjectTabs();
  if (projects === null || projects.tabs.length === 0) return <VaultSwitchChip onNew={onNew} />;
  return <TabRow projects={projects} onNew={onNew} />;
}

/** What stands after `seat` on its line takes its width from the tabs. */
function widthAfter(seat: Element): number {
  let width = 0;
  for (let next = seat.nextElementSibling; next; next = next.nextElementSibling) {
    for (const part of getComputedStyle(next).display === 'contents' ? next.children : [next]) {
      const own = part.getBoundingClientRect().width;
      if (own > 0) width += own + (Number.parseFloat(getComputedStyle(seat.parentElement!).columnGap) || 0);
    }
  }
  return width;
}

interface Standing {
  /** Every tab stands, under its whole name. */
  isWhole: boolean;
  keys: readonly string[];
}

const isSame = (one: Standing, other: Standing) => one.isWhole === other.isWhole && one.keys.join('\n') === other.keys.join('\n');

/** The tabs that stand in the row and whether their names are whole, settled before each paint. */
function useShownTabs({ tabs, openKey }: Pick<ProjectTabsState, 'tabs' | 'openKey'>, tabNodes: { current: Map<string, HTMLElement> }) {
  const row = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLSpanElement>(null);
  const add = useRef<HTMLSpanElement>(null);
  const whole = useRef<HTMLSpanElement>(null);
  const [standing, setStanding] = useState<Standing | null>(null);
  const [, setSizes] = useState(0);
  // After every render, settling in two: whether whole names fit does not depend on what stands, nor does what fits of the short ones.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const seat = row.current?.closest('[data-folder-seat]');
    const line = seat?.parentElement;
    if (!row.current || !line || !more.current || !add.current || !whole.current || line.clientWidth === 0) return;
    const roomPx = line.getBoundingClientRect().right - row.current.getBoundingClientRect().left - widthAfter(seat) - add.current.offsetWidth - GAP_PX;
    const every = tabs.map(({ key }) => key);
    const isWhole = whole.current.offsetWidth <= roomPx;
    const fitting = isWhole ? every : tabsThatFit({
      widths: tabs.map(({ key }) => tabNodes.current.get(key)?.offsetWidth ?? 0),
      openIndex: tabs.findIndex(({ key }) => key === openKey),
      gapPx: GAP_PX,
      roomPx,
      morePx: more.current.offsetWidth,
    }).map((index) => tabs[index]!.key);
    const next = { isWhole, keys: fitting };
    setStanding((current) => (current && isSame(current, next) ? current : next));
  });
  useLayoutEffect(() => {
    const line = row.current?.closest('[data-folder-seat]')?.parentElement;
    if (!line || !row.current || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setSizes((count) => count + 1));
    observer.observe(line);
    observer.observe(row.current);
    return () => observer.disconnect();
  }, []);
  return { row, more, add, whole, isWhole: standing?.isWhole ?? true, isShown: (key: string) => standing === null || standing.keys.includes(key) };
}

function TabRow({ projects, onNew }: { projects: ProjectTabsState; onNew: () => void }) {
  const t = useTranslations('atlasGit.projectTabs');
  const { tabs, openKey, isOpening, open, close, arrange } = projects;
  const tabNodes = useRef(new Map<string, HTMLButtonElement>());
  const [openTab, setOpenTab] = useState<HTMLButtonElement | null>(null);
  const [said, setSaid] = useState('');
  const { row, more, add, whole, isWhole, isShown } = useShownTabs(projects, tabNodes);
  const standing = tabs.filter(({ key }) => isShown(key));
  const hidden = tabs.filter(({ key }) => !isShown(key));
  const keys = standing.map(({ key }) => key);
  const isOnly = tabs.length === 1;
  const { draggedKey, offsetOf, handlersOf, endsDrag } = useLineDrag({ axis: 'x', keys, nodes: tabNodes, gapPx: GAP_PX, onArrange: arrange });

  useLayoutEffect(() => {
    if (openTab) takePassedFocus(openTab);
  }, [openTab]);
  useLayoutEffect(() => {
    const own = row.current;
    return () => {
      if (own?.contains(document.activeElement)) passFocusToNextPane();
    };
  }, [row]);

  const focusTab = (key: string | undefined) => {
    if (key !== undefined) tabNodes.current.get(key)?.focus({ preventScroll: true });
  };
  const closeTab = (key: string) => {
    if (isOnly) return;
    const at = keys.indexOf(key);
    if (tabNodes.current.get(key) === document.activeElement) focusTab(keys[at + 1] ?? keys[at - 1]);
    close(key);
  };
  const moveTab = ({ key, name }: TabProject, by: -1 | 1) => {
    const to = keys.indexOf(key) + by;
    if (to < 0 || to >= keys.length) return;
    arrange(keys.filter((one) => one !== key).toSpliced(to, 0, key));
    setSaid(t('moved', { name, position: to + 1, count: tabs.length }));
  };
  const onKeyDown = (event: KeyboardEvent, tab: TabProject) => {
    const at = keys.indexOf(tab.key);
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : null;
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (by !== null && event.altKey) moveTab(tab, by);
    else if (event.altKey) return;
    else if (by !== null) focusTab(keys[(at + by + keys.length) % keys.length]);
    else if (event.key === 'Home') focusTab(keys[0]);
    else if (event.key === 'End') focusTab(keys.at(-1));
    else if (event.key === 'Delete' || event.key === 'Backspace') closeTab(tab.key);
    else return;
    event.preventDefault();
  };

  return (
    // The chip's seat hangs 4 into the gap for its own inset; the first tab's box stands 12 after the page's name.
    <TooltipProvider>
      <div ref={row} data-project-tabs="" className="relative ml-2 flex min-w-0 items-center gap-0.5">
        {/* What the row takes with every name whole. */}
        <span aria-hidden className="invisible absolute left-0 h-0 w-0 overflow-hidden">
          <span ref={whole} className="flex w-max gap-0.5">
            {tabs.map(({ key, name }) => <span key={key} data-label={name} className={controlClass({ shape: 'row', size: 'sm', className: cn(TAB_BOX, isOnly && ONLY_TAB_BOX, 'after:font-[var(--font-weight-emphasis)] after:content-[attr(data-label)]') })} />)}
          </span>
        </span>
        <div role="tablist" aria-label={t('list')} className="flex items-center gap-0.5">
          {tabs.map((tab) => {
            const isOpen = tab.key === openKey;
            const isHidden = !isShown(tab.key);
            const isBusy = isOpen && isOpening;
            const offset = offsetOf(tab.key);
            const label = isWhole ? tab.name : tab.label;
            return (
              <Tooltip key={tab.key} withProvider={false} side="bottom" content={displayFolderPath(tab.path)} showsWhen={() => draggedKey === null && (label !== tab.name || label.includes('/'))}>
                <button
                  ref={(node) => {
                    if (!node) return undefined;
                    tabNodes.current.set(tab.key, node);
                    if (isOpen) setOpenTab(node);
                    return () => void tabNodes.current.delete(tab.key);
                  }}
                  type="button"
                  // eslint-disable-next-line no-restricted-syntax -- not the TabBar primitive: these reorder, give way behind a press, and an arrow walks without opening a folder
                  role="tab"
                  aria-selected={isOpen}
                  aria-label={isBusy ? t('opening', { name: tab.name }) : tab.name}
                  aria-busy={isBusy || undefined}
                  aria-keyshortcuts={isOnly ? undefined : 'Delete Alt+ArrowLeft Alt+ArrowRight'}
                  tabIndex={isOpen ? 0 : -1}
                  data-project={tab.key}
                  data-testid="project-tab"
                  style={offset === 0 ? undefined : { transform: `translateX(${offset}px)` }}
                  {...handlersOf(tab.key)}
                  onClick={(event) => {
                    if ((event.target as Element).closest('[data-tab-close]')) closeTab(tab.key);
                    else if (!endsDrag(event)) open(tab.key);
                  }}
                  onAuxClick={(event) => {
                    if (event.button === 1) closeTab(tab.key);
                  }}
                  onKeyDown={(event) => onKeyDown(event, tab)}
                  className={controlClass({
                    shape: 'row',
                    size: 'sm',
                    hoverSurface: 'lift',
                    active: isOpen,
                    className: cn(
                      'group/tab relative select-none',
                      TAB_BOX,
                      isOnly && ONLY_TAB_BOX,
                      isOpen && 'bg-[color:var(--color-elevated)] font-[var(--font-weight-emphasis)]',
                      isBusy && 'cursor-progress',
                      isHidden && 'invisible absolute left-0',
                      draggedKey !== null && (draggedKey === tab.key ? 'z-1 cursor-grabbing bg-[color:var(--color-elevated)]' : 'transition-transform duration-(--motion-fast) motion-reduce:transition-none'),
                    ),
                  })}
                >
                  {/* As wide as in the open tab's weight, so no tab moves when another opens. */}
                  <span
                    data-label={label}
                    className={cn(
                      'transition-transform duration-(--motion-fast) motion-reduce:transition-none',
                      isOpen && !isOnly && '-translate-x-2',
                      'after:invisible after:block after:h-0 after:overflow-hidden after:font-[var(--font-weight-emphasis)] after:content-[attr(data-label)]',
                      isBusy && 'animate-pulse',
                    )}
                  >
                    {label}
                  </span>
                  {/* Hidden from the reader: a tab holds no second control there, and Delete does the same. */}
                  {isOnly ? null : <span
                    aria-hidden
                    data-tab-close=""
                    className={cn(
                      'group/cross absolute inset-y-0 right-0 grid w-5 cursor-default place-items-center text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)]',
                      !isOpen && 'opacity-0 group-hover/tab:opacity-100 group-focus-visible/tab:opacity-100',
                      draggedKey !== null && 'invisible',
                    )}
                  >
                    <span className={cn('grid size-4 place-items-center rounded-micro transition-transform duration-(--motion-fast) motion-reduce:transition-none', isOpen && '-translate-x-1', 'group-hover/cross:bg-[color:var(--color-overlay-3)]')}><X size={ICON_SIZE.sm} /></span>
                  </span>}
                </button>
              </Tooltip>
            );
          })}
        </div>
        <MoreProjectsWidth ref={more} count={tabs.length} />
        {hidden.length > 0 ? <MoreProjects hidden={hidden} projects={projects} /> : null}
        <span ref={add} className={cn('flex', isOnly && 'pl-0.5')}><AddProject isNamed={isOnly} projects={projects} /></span>
        <VaultSwitchChip onNew={onNew} standIn={openTab} />
        <span role="status" className="sr-only">{said}</span>
      </div>
    </TooltipProvider>
  );
}
