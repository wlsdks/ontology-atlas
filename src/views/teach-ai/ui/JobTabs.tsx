import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { Button, Surface, TabBar, useToast } from '@/shared/ui';
import { RowList } from '@/shared/ui/controls/row-list';
import type { TabBarItem } from '@/shared/ui/controls/tab-bar';
import { Input } from '@/shared/ui/fields/input';
import { menuRow, menuRowNote, menuRule, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { MADE_UP_CASES, openQuestions, progressOf, type JobWork, type Progress } from '../model/job-work';
import type { FirstScreen } from '../model/teach-folder';
import type { JobActs } from '../model/use-job-acts';
import { JobMenu } from './JobMenu';
import { NotRead } from './teach-parts';

/** The tab of a job that has no name yet. */
export const NEW_JOB = 'new';
/** With this many jobs the strip stops being the way to find one. */
const MENU_FROM = 7;
const folded = (name: string) => name.normalize('NFC').toLowerCase();

interface Job {
  id: string;
  name: string;
  /** It asks something out of sight: the open job's question is on the page already. */
  asks: boolean;
  /** How far it is while it works out of sight. */
  atWork: Progress | null;
}

const jobOf = (work: JobWork, open: string): Job => ({ id: work.id, name: work.name, asks: work.id !== open && (openQuestions(work).length > 0 || work.talk?.state === 'asks'), atWork: work.id === open ? null : progressOf(work) });

/** Whether the job without a name has its tab: it is on screen, it works, or something is to be read about it. */
export const listsNewJob = (isAdding: boolean, first: FirstScreen) => isAdding || first.run !== null || first.trouble !== null;

/** The jobs of the folder, each in one place by its name. */
export function JobTabs({ works, open, isAdding, first, strip, acts, onCopy, onOpen, onOpenNew }: {
  works: readonly JobWork[];
  /** `NEW_JOB` while the first screen stands. */
  open: string;
  isAdding: boolean;
  first: FirstScreen;
  strip: RefObject<HTMLDivElement | null>;
  acts: Pick<JobActs, 'rename' | 'link' | 'lookAt' | 'remove'>;
  onCopy: (jobPath: string) => void;
  onOpen: (id: string) => void;
  onOpenNew: () => void;
}) {
  const t = useTranslations('teachAi');
  const intent = useFocusIntent();
  const toast = useToast();
  const menuId = useId();
  /** The job whose menu is open: another job on screen has its own closed. */
  const [menuOf, setMenuOf] = useState<string | null>(null);
  const work = works.find(({ id }) => id === open && !isAdding) ?? null;
  // What a file that cannot be read says is not known, so neither is what a change of it would leave.
  const hasMenu = (job: JobWork) => job.file !== 'unreadable';
  const isMenuOpen = work !== null && hasMenu(work) && menuOf === work.id;
  // Another job opened over it: what the act on the first one answers may not take the focus back.
  if (menuOf !== null && menuOf !== open && works.some(({ id }) => id === menuOf)) setMenuOf(null);
  const asking = useRef(menuOf);
  useLayoutEffect(() => {
    asking.current = menuOf;
  });
  const toTab = () => intent.focus(() => strip.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]'), { preventScroll: true });
  const say = (name: string, atWork: Progress | null): Partial<TabBarItem> => (atWork ? { count: t('jobs.progress', atWork), ariaLabel: t('jobs.atWork', { job: name, ...atWork }) } : {});
  const items: TabBarItem[] = works.map((work) => {
    const job = jobOf(work, open);
    return { key: job.id, label: job.name, title: job.name, warning: job.asks, ...say(job.name, job.atWork), ...(hasMenu(work) ? { menu: { open: isMenuOpen, id: menuId } } : {}) };
  });
  if (listsNewJob(isAdding, first)) items.push({ key: NEW_JOB, label: t('jobs.new'), warning: first.trouble !== null && !isAdding, ...say(t('jobs.new'), first.run && !isAdding ? { done: 0, of: MADE_UP_CASES } : null) });
  return (
    <div ref={strip} className="relative flex h-full min-w-0 items-stretch">
      <TabBar
        items={items}
        activeKey={open}
        onSelect={(key) => (key === NEW_JOB ? onOpenNew() : onOpen(key))}
        onReselect={(key) => setMenuOf(isMenuOpen ? null : key)}
        ariaLabel={t('jobs.label')}
        idPrefix="teach"
        testId="teach-jobs"
        placement="toolbar"
      />
      {work ? (
        <JobMenu
          key={work.id}
          id={menuId}
          isOpen={isMenuOpen}
          work={work}
          strip={strip}
          acts={acts}
          onCopy={onCopy}
          onClose={(isToTab) => {
            setMenuOf(null);
            if (isToTab) toTab();
          }}
          onDone={() => {
            if (asking.current !== work.id) return;
            setMenuOf(null);
            toTab();
          }}
          onRefused={(why) => {
            if (asking.current !== work.id) toast.show(why, 'error');
          }}
        />
      ) : null}
    </div>
  );
}

/** Whether the strip in `strip` holds more than it shows. */
export function useOverflow(strip: RefObject<HTMLDivElement | null>, contents: unknown): boolean {
  const [isOver, setIsOver] = useState(false);
  useEffect(() => {
    const list = strip.current?.querySelector('[role=tablist]');
    if (!list || typeof ResizeObserver === 'undefined') return undefined;
    const measure = new ResizeObserver(() => setIsOver(list.scrollWidth > list.clientWidth + 1));
    measure.observe(list);
    return () => measure.disconnect();
  }, [contents, strip]);
  return isOver;
}

export const needsMenu = (count: number, isOver: boolean) => count >= MENU_FROM || (isOver && count > 1);

/** Every job by name, with a field that narrows them. */
export function JobsMenu({ works, open, notRead, onOpen }: { works: readonly JobWork[]; open: string; notRead: readonly string[]; onOpen: (id: string) => void }) {
  const t = useTranslations('teachAi');
  const [isOpen, setIsOpen] = useState(false);
  const [find, setFind] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const press = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!isOpen) return undefined;
    const away = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [isOpen]);
  const found = works.filter((work) => folded(work.name).includes(folded(find.trim())));
  const choose = (job: string) => {
    setIsOpen(false);
    press.current?.focus();
    onOpen(job);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!isOpen || isImeComposing(event)) return;
    if (event.key === 'Escape') {
      setIsOpen(false);
      press.current?.focus();
    } else if (event.target instanceof HTMLInputElement && event.key === 'ArrowDown') box.current?.querySelector<HTMLElement>('[data-row]')?.focus();
    else if (event.target instanceof HTMLInputElement && event.key === 'Enter' && found[0]) choose(found[0].id);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div ref={box} className="relative flex-none" onKeyDown={onKeyDown}>
      <Button
        ref={press}
        size="sm"
        variant="ghost"
        aria-expanded={isOpen}
        aria-controls={isOpen ? id : undefined}
        onClick={() => {
          setFind('');
          setIsOpen(!isOpen);
        }}
        className="tabular-nums"
        data-testid="teach-all-jobs"
      >
        <ChevronDown size={ICON_SIZE.md} aria-hidden />
        {t('jobs.all', { count: works.length })}
      </Button>
      <Surface
        open={isOpen}
        id={id}
        origin="top right"
        role="group"
        aria-label={t('jobs.label')}
        data-testid="teach-jobs-menu"
        {...transientSurface('anchored')}
        className={cn(menuSurface('app'), 'absolute top-full right-0 z-10 mt-1.5 flex w-80 flex-col bg-[color:var(--color-frame)] p-2')}
      >
        <Input autoFocus aria-label={t('jobs.find')} placeholder={t('jobs.find')} value={find} onChange={(event) => setFind(event.target.value)} className="pb-1.5" />
        <RowList label={t('jobs.label')} className="max-h-64 overflow-y-auto">
          {found.map((work) => {
            const { name, asks, atWork } = jobOf(work, open);
            return (
              <li key={work.id}>
                <button
                  type="button"
                  data-row
                  aria-current={work.id === open ? 'true' : undefined}
                  aria-label={atWork ? t('jobs.atWork', { job: name, ...atWork }) : undefined}
                  title={name}
                  onClick={() => choose(work.id)}
                  className={menuRow('app', { active: work.id === open })}
                >
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  {atWork ? <span className={cn(menuRowNote('app'), 'flex-none tabular-nums')}>{t('jobs.progress', atWork)}</span> : null}
                  {asks ? <span aria-hidden className="size-1.5 flex-none rounded-full bg-[color:var(--color-status-warning)]" /> : null}
                </button>
              </li>
            );
          })}
        </RowList>
        {notRead.length > 0 ? (
          <>
            <div className={menuRule('app')} />
            <NotRead paths={notRead} className="flex-col items-start px-2.5 py-1.5" />
          </>
        ) : null}
      </Surface>
    </div>
  );
}
