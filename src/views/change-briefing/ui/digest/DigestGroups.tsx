import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { X } from 'lucide-react';
import { topologyReturnAddress } from '@/entities/knowledge-graph';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import type { BriefingCommit } from '@/shared/lib/git/tauri-change-briefing';
import { Button, RowButton } from '@/shared/ui';
import { badgeClass } from '@/shared/ui/badge-class';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { changeBody, changeTitle, directoryCounts, kindCounts, titleWithoutHead, type ChangeDigest, type DigestChange, type DigestGroup, type WorkKinds } from '../../model/change-digest';
import type { ConceptMark } from '../../model/concept-mark';
import { useMarkReason } from '../mark-reason';

export const PAGE_SIZE = 40;
const CONCEPTS_SHOWN = 3;
const DIRECTORIES_SHOWN = 4;
const PATHS_SHOWN = 6;

/**
 * From 820px of pane (51.25rem) an opened change sits beside the full list, split by a hairline;
 * below it the list shortens and the change stacks under it.
 */
const SPLIT_WIDE = '@[51.25rem]/scope:grid @[51.25rem]/scope:grid-cols-2 @[51.25rem]/scope:items-start';
const DETAIL_FRAME = 'mt-4 space-y-4 border-t border-[color:var(--color-border-soft)] pt-4 @[51.25rem]/scope:sticky @[51.25rem]/scope:top-[calc(var(--app-title-bar-height)+var(--page-header-below,0px)+1.5rem)] @[51.25rem]/scope:mt-0 @[51.25rem]/scope:ml-3 @[51.25rem]/scope:border-t-0 @[51.25rem]/scope:border-l @[51.25rem]/scope:pl-6 @[51.25rem]/scope:pt-3';
const FOCUS_RING = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

export interface DigestSelection {
  group: string | null;
  change: string | null;
  shown: Record<string, number>;
}

interface DigestGroupsProps {
  digest: ChangeDigest;
  selection: DigestSelection;
  onSelection: (next: DigestSelection) => void;
  conceptTitle: (id: string) => string;
  formatTime: (committedAt: string) => string;
  pullUrl: (number: number) => string | null;
  onOpen: (commit: BriefingCommit) => void;
  /** When the changes were merged, drawn over the list it selects in. */
  timeline: ReactNode;
}

function selectedGroup(digest: ChangeDigest, selection: DigestSelection) {
  return digest.groups.find(group => group.key === selection.group) ?? digest.groups[0];
}

export function DigestGroups({ digest, selection, onSelection, conceptTitle, formatTime, pullUrl, onOpen, timeline }: DigestGroupsProps) {
  const t = useTranslations('changeDigest');
  const headingId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const options = useRef(new Map<string, HTMLDivElement>());
  const intent = useFocusIntent();
  const group = selectedGroup(digest, selection);
  const choose = (key: string) => onSelection({ ...selection, group: key, change: null });
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const index = digest.groups.indexOf(group);
    const last = digest.groups.length - 1;
    const next = event.key === 'ArrowDown' ? Math.min(last, index + 1) : event.key === 'ArrowUp' ? Math.max(0, index - 1) : event.key === 'Home' ? 0 : event.key === 'End' ? last : null;
    if (next === null) return;
    event.preventDefault();
    const key = digest.groups[next].key;
    choose(key);
    options.current.get(key)?.focus();
  }
  function press(key: string) {
    choose(key);
    const panel = panelRef.current;
    const list = options.current.get(key)?.parentElement;
    if (panel && list && panel.getBoundingClientRect().top >= list.getBoundingClientRect().bottom) intent.scroll(panelRef, { block: 'start' });
  }
  return <section aria-labelledby={headingId} data-testid="change-digest-groups" className="grid gap-x-6 gap-y-4 grid-cols-3">
    <div className="min-w-0 space-y-1 col-span-3">
      <h3 id={headingId} className="text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('all.title')}</h3>
      <p className="text-body text-[color:var(--color-text-secondary)]">{digest.grouping === 'label' ? t('all.byScope') : t('all.byDirectory')}</p>
    </div>
    <div className="min-w-0 pb-4 col-span-3">{timeline}</div>
    <div role="listbox" aria-labelledby={headingId} onKeyDown={move} className="min-w-0 space-y-1 self-start">
      {digest.groups.map(entry => <GroupOption key={entry.key} group={entry} selected={entry === group}
        optionRef={element => { if (element) options.current.set(entry.key, element); else options.current.delete(entry.key); }} onPress={() => press(entry.key)} />)}
    </div>
    <div ref={panelRef} className="min-w-0 col-span-2">
      <GroupPanel key={group.key} group={group} kinds={digest.kinds} selection={selection} onSelection={onSelection}
        conceptTitle={conceptTitle} formatTime={formatTime} pullUrl={pullUrl} onOpen={onOpen} />
    </div>
  </section>;
}

function useGroupName(group: DigestGroup) {
  const t = useTranslations('changeDigest');
  const briefing = useTranslations('changeBriefing');
  return group.kind === 'other' ? t('other') : group.name === '.' ? briefing('rootFiles') : group.name;
}

function GroupOption({ group, selected, optionRef, onPress }: {
  group: DigestGroup; selected: boolean; optionRef: (element: HTMLDivElement | null) => void; onPress: () => void;
}) {
  const t = useTranslations('changeDigest');
  const name = useGroupName(group);
  const count = group.changes.length;
  const newest = group.changes[0];
  return <div ref={optionRef} role="option" aria-selected={selected} tabIndex={selected ? 0 : -1} aria-label={t('groupName', { group: name, count })} data-digest-group={group.key}
    onClick={onPress}
    className={cn('block cursor-pointer rounded-card border px-3 py-2.5 transition-colors', FOCUS_RING,
      selected ? 'border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-2)]' : 'border-transparent hover:bg-[color:var(--color-overlay-1)]')}>
    <span className="flex items-baseline justify-between gap-3">
      <span className={cn('truncate text-body-lg font-[var(--font-weight-strong)]', group.kind === 'other' ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-primary)]')}>{name}</span>
      <span className="shrink-0 font-mono text-body-lg tabular-nums text-[color:var(--color-text-primary)]">{count.toLocaleString()}</span>
    </span>
    {newest && <span className="mt-0.5 block truncate text-body text-[color:var(--color-text-tertiary)]">{titleWithoutHead(newest.commit.subject, newest.commit.message)}</span>}
  </div>;
}

/** Each kind of work in plain words with its count, the type its authors wrote kept as a small tag. */
export function KindsLine({ kinds, counts, className, label }: { kinds: WorkKinds; counts: number[]; className?: string; label: string }) {
  const t = useTranslations('changeDigest');
  const entries = [...kinds.kinds.map((kind, index) => ({ type: kind.type as string | null, count: counts[index] })), { type: null, count: counts[kinds.kinds.length] }];
  return <ul aria-label={label} data-testid="change-digest-kinds" className={cn('flex flex-wrap items-center gap-x-4 gap-y-1.5', className)}>
    {entries.filter(entry => entry.count > 0).map(entry => <li key={entry.type ?? ''} data-digest-kind={entry.type ?? 'other'} className="flex items-center gap-1.5 whitespace-nowrap">
      <span className="text-[color:var(--color-text-secondary)]">{kindWord(t, entry.type, entry.count)}</span>
      <span data-kind-count className="font-mono tabular-nums text-[color:var(--color-text-primary)]">{entry.count.toLocaleString()}</span>
      {entry.type && kindHasWord(t, entry.type) && <KindTag type={entry.type} />}
    </li>)}
  </ul>;
}

type DigestCopy = ReturnType<typeof useTranslations<'changeDigest'>>;
const kindKey = (type: string) => `kind.${type.toLowerCase()}` as 'kind.feat';
const kindHasWord = (t: DigestCopy, type: string) => t.has(kindKey(type));
/** A known commit type reads as plain words; any other type stays as its author wrote it. */
export function kindWord(t: DigestCopy, type: string | null, count: number) {
  if (type === null) return t('kind.other');
  return kindHasWord(t, type) ? t(kindKey(type), { count }) : type;
}

function KindTag({ type }: { type: string }) {
  const t = useTranslations('changeDigest');
  return <span title={t('kindTag', { type })} className={badgeClass({ shape: 'tag', className: 'border border-[color:var(--color-border-soft)] font-mono text-[color:var(--color-text-tertiary)]' })}>{type}</span>;
}

function GroupPanel({ group, kinds, selection, onSelection, conceptTitle, formatTime, pullUrl, onOpen }: { group: DigestGroup; kinds: WorkKinds | null } & Omit<DigestGroupsProps, 'digest' | 'timeline'>) {
  const t = useTranslations('changeDigest');
  const name = useGroupName(group);
  const headingId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const intent = useFocusIntent();
  const [listOverflows, setListOverflows] = useState(false);
  const count = group.changes.length;
  const shown = selection.shown[group.key] ?? PAGE_SIZE;
  const opened = group.changes.find(change => change.commit.hash === selection.change) ?? null;
  const remaining = count - shown;
  const select = (hash: string | null) => onSelection({ ...selection, group: group.key, change: hash });
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !opened) { setListOverflows(false); return; }
    setListOverflows(list.scrollHeight > list.clientHeight);
    const row = list.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && (row.offsetTop < list.scrollTop || row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight)) list.scrollTop = row.offsetTop - list.clientHeight / 2 + row.offsetHeight / 2;
  }, [opened]);
  function back() {
    const hash = opened?.commit.hash;
    select(null);
    intent.focus(() => listRef.current?.querySelector<HTMLElement>(`[data-change-hash="${CSS.escape(hash ?? '')}"]`));
  }
  return <section aria-labelledby={headingId} data-digest-list={group.key} data-testid="change-digest-group" className="@container/scope rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] p-[var(--card-pad)]"
    onKeyDown={event => { if (event.key === 'Escape' && opened) { event.preventDefault(); back(); } }}>
    <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
      <h3 id={headingId} className="flex min-w-0 items-baseline gap-3 text-title font-[var(--font-weight-strong)]">
        <span className={cn('truncate', group.kind === 'other' ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-primary)]')}>{name}</span>
        <span className="font-mono tabular-nums text-[color:var(--color-text-tertiary)]">{count.toLocaleString()}</span>
      </h3>
      {kinds && <KindsLine kinds={kinds} counts={kindCounts(group.changes, kinds)} label={t('kinds')} className="text-label" />}
    </header>
    {group.concepts.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-2">
      <span className="text-label text-[color:var(--color-text-tertiary)]">{t('concepts')}</span>
      <ConceptLinks marks={group.concepts} conceptTitle={conceptTitle} />
    </div>}
    <div data-change-split={opened ? 'open' : 'closed'} className={cn('mt-4 border-t border-[color:var(--color-border-soft)]', opened && SPLIT_WIDE)}>
      <div className="min-w-0">
        <ul ref={listRef} data-change-list className={cn('relative -mx-3 pt-1', opened && 'atlas-scroll-quiet max-h-50 overflow-y-auto @[51.25rem]/scope:max-h-none @[51.25rem]/scope:overflow-visible', listOverflows && '[mask-image:linear-gradient(to_bottom,black_calc(100%_-_var(--tabbar-edge-fade)),transparent)] @[51.25rem]/scope:[mask-image:none]')}>
          {group.changes.slice(0, shown).map(change => <li key={change.commit.hash}>
            <ChangeRow change={change} time={formatTime(change.commit.committedAt)} headless={group.kind === 'label'} selected={change === opened} onPress={() => select(change === opened ? null : change.commit.hash)} />
          </li>)}
        </ul>
        {remaining > 0 && <Button className={cn('mt-2', opened && 'hidden @[51.25rem]/scope:inline-flex')} variant="ghost" size="sm" onClick={() => onSelection({ ...selection, shown: { ...selection.shown, [group.key]: shown + PAGE_SIZE } })}>{t('more', { count: Math.min(PAGE_SIZE, remaining) })}</Button>}
      </div>
      {opened && <ChangeDetail change={opened} time={formatTime(opened.commit.committedAt)} conceptTitle={conceptTitle} url={opened.number === null ? null : pullUrl(opened.number)} onOpen={onOpen} onClose={back} />}
    </div>
  </section>;
}

export function ConceptLinks({ marks, conceptTitle }: { marks: readonly ConceptMark[]; conceptTitle: (id: string) => string }) {
  const why = useMarkReason();
  return <>{marks.slice(0, CONCEPTS_SHOWN).map(({ id, reason }) => <Link key={id} {...topologyReturnAddress(id)} className={controlClass({ shape: 'chip', size: 'xs', hoverSurface: 'lift', hoverInk: 'strong', className: 'gap-1.5 border-[color:var(--color-border-soft)] text-label' })}>{conceptTitle(id)}{why.short(reason) ? <span className="text-[color:var(--color-text-tertiary)]">{why.short(reason)}</span> : null}</Link>)}</>;
}

function ChangeRow({ change, time, headless, selected, onPress }: { change: DigestChange; time: string; headless: boolean; selected: boolean; onPress: () => void }) {
  const t = useTranslations('changeDigest');
  const { commit } = change;
  const title = changeTitle(commit.subject, commit.message);
  return <RowButton hoverSurface="lift" hoverInk="strong" aria-pressed={selected} title={title} data-change-hash={commit.hash} onClick={onPress}
    className={cn('min-h-10 min-w-0 gap-4 rounded-card px-3 py-2', selected && 'bg-[color:var(--color-overlay-2)]')}>
    <span className="w-14 shrink-0 whitespace-nowrap font-mono text-label tabular-nums text-[color:var(--color-text-tertiary)]">{time}</span>
    <span className={cn('min-w-0 flex-1 truncate text-body', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{headless ? titleWithoutHead(commit.subject, commit.message) : title}</span>
    {change.type && <span className="shrink-0 text-label text-[color:var(--color-text-tertiary)]">{kindWord(t, change.type, 1)}</span>}
    {change.number !== null && <span className="shrink-0 font-mono text-label tabular-nums text-[color:var(--color-text-tertiary)]">#{change.number}</span>}
  </RowButton>;
}

function ChangeDetail({ change, time, conceptTitle, url, onOpen, onClose }: { change: DigestChange; time: string; url: string | null; onClose: () => void } & Pick<DigestGroupsProps, 'conceptTitle' | 'onOpen'>) {
  const t = useTranslations('changeDigest');
  const briefing = useTranslations('changeBriefing');
  const { commit } = change;
  const title = changeTitle(commit.subject, commit.message);
  const paths = [...new Set(commit.paths)];
  const directories = directoryCounts(paths);
  const body = changeBody(commit.subject, commit.message);
  return <div data-testid="change-detail" className={DETAIL_FRAME}>
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0 space-y-1">
        <p className="break-words text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{title}</p>
        <p className="font-mono text-label tabular-nums text-[color:var(--color-text-tertiary)]">{[change.number !== null ? `#${change.number}` : null, time, commit.hash.slice(0, 8)].filter(Boolean).join(' · ')}</p>
      </div>
      <Button className="-mr-2 -mt-1 shrink-0 gap-1.5" variant="ghost" size="sm" onClick={onClose}><X size={ICON_SIZE.sm} aria-hidden />{t('close')}</Button>
    </div>
    {body.length > 0 && <p className="whitespace-pre-line text-body text-[color:var(--color-text-secondary)]">{body.join('\n')}</p>}
    {change.concepts.length > 0 && <div className="flex flex-wrap items-center gap-2">
      <span className="text-label text-[color:var(--color-text-tertiary)]">{t('concepts')}</span>
      <ConceptLinks marks={change.concepts} conceptTitle={conceptTitle} />
    </div>}
    {paths.length > 0 && <div className="space-y-1.5">
      <p className="text-label text-[color:var(--color-text-tertiary)]">
        <span className="text-[color:var(--color-text-secondary)]">{t('detailFiles', { count: paths.length })}</span>
        {directories.slice(0, DIRECTORIES_SHOWN).map(([directory, files]) => <span key={directory} className="ml-3 font-mono tabular-nums">{directory === '.' ? briefing('rootFiles') : directory} {files}</span>)}
      </p>
      <ul className="space-y-0.5 font-mono text-label text-[color:var(--color-text-tertiary)]">
        {paths.slice(0, PATHS_SHOWN).map(path => <li key={path} className="truncate" title={path}>{path}</li>)}
        {paths.length > PATHS_SHOWN && <li>{t('moreFiles', { count: paths.length - PATHS_SHOWN })}</li>}
      </ul>
    </div>}
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" aria-label={t('readOriginal', { title })} onClick={() => onOpen(commit)}>{t('openOriginal')}</Button>
      {url && <a href={url} target="_blank" rel="noopener noreferrer" className={controlClass({ shape: 'link', tone: 'secondary', hoverInk: 'strong', className: 'touch-hit-expand px-2 text-label' })}>{t('onGitHub', { number: change.number ?? '' })}</a>}
    </div>
  </div>;
}
