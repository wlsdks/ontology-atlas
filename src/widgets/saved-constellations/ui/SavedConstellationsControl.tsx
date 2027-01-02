import { lazy, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useId, type RefObject } from 'react';
import { useTranslations } from 'use-intl';
import { Bookmark, BookmarkPlus, CircleAlert, MessageCircle, Pencil, X } from 'lucide-react';
import {
  resolveConstellationCandidate,
  useSavedConstellations,
  type ConstellationCandidate,
  type SavedConstellation,
} from '@/features/saved-constellations';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { Button, IconButton, RowButton, Surface, Tooltip } from '@/shared/ui';
import { ChromeChip } from '@/shared/ui/controls/chrome-chip';
import { ChromeSegment } from '@/shared/ui/controls/chrome-group';
import { focusWithoutTooltip } from '@/shared/ui/hints/tooltip';
import { cn } from '@/shared/lib/cn';
import { menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { placeAnchoredPopover } from '@/shared/lib/overlays/anchored-popover';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { SilentSuspense } from '@/shared/ui/fallbacks/silent-suspense';
import type { ConceptSetEditorRequest } from './ConceptSetEditor';

const ConceptSetEditor = lazy(() => import('./ConceptSetEditor').then((module) => ({ default: module.ConceptSetEditor })));

interface Props {
  handle: FileSystemDirectoryHandle | null;
  candidates: readonly ConstellationCandidate[];
  selectedSlug: string | null;
  intent?: string | null;
  activeId?: string | null;
  onFocus: (id: string, memberSlugs: ReadonlySet<string>, name: string) => void;
  onClear: () => void;
  /** Hands the set to whoever answers in the chat; absent while nobody could. */
  onPrepare?: (saved: SavedConstellation) => void;
  /**
   * The list's open state when another control opens it (the map's View menu); without it the
   * control keeps its own state and draws its bookmark tile.
   */
  listOpen?: boolean;
  onListOpenChange?: (open: boolean) => void;
  /** What the list hangs from when the control draws no tile of its own. */
  anchorRef?: RefObject<HTMLElement | null>;
  /** The saved sets, read once by the screen that also lists them elsewhere. */
  store?: ReturnType<typeof useSavedConstellations>;
  /** How the row this stands in lets the chosen set's chip give way. */
  className?: string;
}

/** The heading and the button that starts a set stand on one line in every language. */
const LIST_WIDTH = 360;
const LIST_GAP = 8;

interface ListPlacement {
  left: number;
  top: number;
  width: number;
  originX: number;
}

/**
 * Places the list under its trigger inside the nearest `[data-popover-boundary]` (on the map, the
 * toolbar box), else the viewport; divides out the `topology-ui-scale` zoom once.
 */
function measureListPlacement(root: HTMLElement, trigger: HTMLElement): ListPlacement {
  const rootRect = root.getBoundingClientRect();
  const triggerRect = trigger.getBoundingClientRect();
  const boundaryElement = root.closest<HTMLElement>('[data-popover-boundary]');
  const boundary = boundaryElement
    ? boundaryElement.getBoundingClientRect()
    : { left: 0, right: window.innerWidth, top: 0, bottom: window.innerHeight };
  const scale = root.offsetWidth > 0 ? rootRect.width / root.offsetWidth : 1;
  const placed = placeAnchoredPopover({
    trigger: triggerRect,
    boundary,
    width: LIST_WIDTH * scale,
    inset: boundaryElement ? 0 : 16,
    gap: LIST_GAP * scale,
  });
  return {
    left: (placed.left - rootRect.left) / scale,
    top: (placed.top - rootRect.top) / scale,
    width: placed.width / scale,
    originX: placed.originX / scale,
  };
}

function memberColor(kind: ConstellationCandidate['kind']): string {
  return `var(--map-label-${kind})`;
}

function previewPoints(members: readonly ConstellationCandidate[], width: number, height: number) {
  const columns = Math.max(1, Math.ceil(Math.sqrt(members.length * width / height)));
  const rows = Math.max(1, Math.ceil(members.length / columns));
  return members.map((member, i) => ({ member, x: (i % columns + 0.5) * width / columns, y: (Math.floor(i / columns) + 0.5) * height / rows }));
}

/** A saved set's mark in the list: how many concepts it holds and of which kinds, not where they stand. */
function SetThumbnail({ members }: { members: readonly ConstellationCandidate[] }) {
  return (
    <span aria-hidden className="h-[3.25rem] w-20 shrink-0 overflow-hidden rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)]">
      <svg viewBox="0 0 80 52" className="h-full w-full">
        {previewPoints(members, 80, 52).map(({ member, x, y }) => (
          <g key={member.uid} data-member-uid={member.uid}>
            <circle cx={x} cy={y} r={3.2} fill={memberColor(member.kind)} opacity="0.32" />
            <circle cx={x} cy={y} r={1.35} fill={memberColor(member.kind)} />
          </g>
        ))}
      </svg>
    </span>
  );
}

function resolvedMembers(saved: SavedConstellation, candidates: readonly ConstellationCandidate[]) {
  return saved.items.flatMap((item) => {
    if (item.target.kind !== 'ontology') return [];
    const resolution = resolveConstellationCandidate(item.target.uid, candidates);
    return resolution.status === 'resolved' ? [resolution.candidate] : [];
  });
}

export function SavedConstellationsControl({
  handle, candidates, selectedSlug, intent = null, activeId = null, onFocus, onClear, onPrepare,
  listOpen: listOpenProp, onListOpenChange, anchorRef, store: storeProp, className,
}: Props) {
  const t = useTranslations('constellations');
  // A handed-in store reads the folder once; the own one then stays idle.
  const ownStore = useSavedConstellations(storeProp ? null : handle);
  const store = storeProp ?? ownStore;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [listOpenOwn, setListOpenOwn] = useState(false);
  const controlled = listOpenProp !== undefined;
  const listOpen = controlled ? listOpenProp : listOpenOwn;
  const setListOpen = (next: boolean) => {
    if (controlled) onListOpenChange?.(next);
    else setListOpenOwn(next);
  };
  const ownTriggerRef = useRef<HTMLButtonElement | null>(null);
  const triggerRef = anchorRef ?? ownTriggerRef;
  const [listPlacement, setListPlacement] = useState<ListPlacement | null>(null);
  /*
   * A disclosure, not a dialog: no scrim or focus trap, focus stays on the chip, and a hand-built
   * modal belongs to `dialog.tsx`. The button expands a named region it points at.
   */
  const listId = useId();
  const listHeadingId = useId();
  const [editing, setEditing] = useState<ConceptSetEditorRequest | null>(null);
  const consumedIntentRef = useRef<string | null>(null);

  const closeList = useEffectEvent(() => setListOpen(false));
  useEscapeLayer({
    open: listOpen,
    onEscape: () => {
      setListOpen(false);
      focusWithoutTooltip(triggerRef.current);
    },
    within: [rootRef],
  });
  useEffect(() => {
    if (!listOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) closeList();
    };
    // The control the list hangs from opens its own menu there, from the keyboard too.
    const anchor = anchorRef?.current;
    document.addEventListener('pointerdown', onPointerDown);
    anchor?.addEventListener('click', closeList);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      anchor?.removeEventListener('click', closeList);
    };
  }, [listOpen, anchorRef]);

  useLayoutEffect(() => {
    if (!listOpen) return;
    const root = rootRef.current;
    const trigger = triggerRef.current;
    if (!root || !trigger) return;
    const place = () => setListPlacement(measureListPlacement(root, trigger));
    place();
    const boundary = root.closest<HTMLElement>('[data-popover-boundary]');
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    if (boundary) observer?.observe(boundary);
    observer?.observe(trigger);
    window.addEventListener('resize', place);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [listOpen, triggerRef]);

  const membersBySaved = useMemo(
    () => new Map(store.constellations.map((saved) => [saved, resolvedMembers(saved, candidates)])),
    [candidates, store.constellations],
  );
  const createBlockedReason =
    store.status === 'loading'
      ? t('loading')
      : store.status === 'saving'
        ? t('saving')
        : candidates.length === 0
          ? t('createNeedsConcepts')
          : null;
  const activeConstellation = store.constellations.find((saved) => saved.folder.id === activeId) ?? null;
  const requestedConstellationMissing =
    Boolean(intent && intent !== 'new' && store.status === 'ready') &&
    !store.constellations.some((saved) => saved.folder.id === intent);

  const openEditor = (saved: SavedConstellation | null) => {
    setListOpen(false);
    setEditing({ saved, start: selectedSlug ? candidates.findLast((candidate) => candidate.mapId === selectedSlug) : undefined });
  };

  const focus = (saved: SavedConstellation) => {
    const members = resolvedMembers(saved, candidates);
    onFocus(saved.folder.id, new Set(members.map((member) => member.mapId)), saved.folder.name);
    setListOpen(false);
  };

  const consumeIntent = useEffectEvent((nextIntent: string) => {
    consumedIntentRef.current = nextIntent;
    if (nextIntent === 'new') {
      openEditor(null);
      return;
    }
    const saved = store.constellations.find((entry) => entry.folder.id === nextIntent);
    if (saved) focus(saved);
    else setListOpen(true);
  });

  useEffect(() => {
    if (!intent) {
      consumedIntentRef.current = null;
      return;
    }
    if (store.status !== 'ready' || consumedIntentRef.current === intent) return;
    // The address names a set; it is taken once the saved sets are read.
    consumeIntent(intent);
  }, [intent, store.status]);

  useEffect(() => {
    consumedIntentRef.current = null;
  }, [handle]);

  return (
    <div ref={rootRef} className={cn('pointer-events-auto relative flex items-center gap-2 empty:hidden', className)} data-testid="saved-constellations-control" data-lane-popover={listOpen ? 'open' : undefined}>
      {activeConstellation ? (
        <Tooltip content={t('clearFocusNamed', { name: activeConstellation.folder.name })}>
          <ChromeSegment
            icon={<X />}
            active
            // A long name is cut by the row it stands in; the tooltip says it whole.
            className="shrink"
            onClick={onClear}
            aria-label={t('clearFocusNamed', { name: activeConstellation.folder.name })}
            data-testid="saved-constellation-active"
          >
            {activeConstellation.folder.name}
          </ChromeSegment>
        </Tooltip>
      ) : null}
      {anchorRef ? null : <Tooltip content={t('openTooltip')}>
        <ChromeChip
          ref={ownTriggerRef}
          type="button"
          compact
          icon={<Bookmark size={ICON_SIZE.lg} />}
          aria-label={t('openLabel')}
          aria-expanded={listOpen}
          aria-controls={listId}
          active={listOpen}
          onClick={() => setListOpen(!listOpen)}
          data-testid="saved-constellations-open"
        >
          {t('openLabel')}
        </ChromeChip>
      </Tooltip>}
      <Surface
        open={listOpen}
        as="section"
        id={listId}
        aria-labelledby={listHeadingId}
        origin={listPlacement ? `${listPlacement.originX}px top` : 'top left'}
        style={listPlacement ? { left: listPlacement.left, top: listPlacement.top, width: listPlacement.width } : undefined}
        data-testid="saved-constellations-list"
        className={cn(
          menuSurface('map'),
          // Its head and list carry their own insets.
          'absolute z-40 overflow-hidden p-0 [--topology-motion-panel-duration:var(--motion-fast)]',
          // Until the first measurement lands (before paint) the fixed hang stands.
          listPlacement ? null : 'left-0 top-[calc(100%+0.5rem)] w-[360px]',
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[color:var(--map-menu-border)] px-4 py-3">
          <h2 id={listHeadingId} className="whitespace-nowrap text-title text-[color:var(--map-panel-text-primary)]">{t('listTitle')}</h2>
          {store.status === 'ready' || store.status === 'saving' || store.status === 'loading' ? (
            createBlockedReason ? (
              <Tooltip content={createBlockedReason}>
                <span className="inline-flex rounded-panel" tabIndex={0} role="note" aria-label={createBlockedReason} data-testid="saved-constellations-create-blocked">
                  <Button size="sm" disabled aria-hidden="true" tabIndex={-1}>
                    <BookmarkPlus size={ICON_SIZE.sm} aria-hidden="true" />
                    {t('create')}
                  </Button>
                </span>
              </Tooltip>
            ) : (
              <Button size="sm" onClick={() => openEditor(null)} data-testid="saved-constellations-create">
                <BookmarkPlus size={ICON_SIZE.sm} aria-hidden="true" />
                {t('create')}
              </Button>
            )
          ) : null}
        </div>
        <div className="max-h-[min(420px,60vh)] overflow-y-auto p-2" role="list">
          {requestedConstellationMissing ? (
            <p role="alert" className="mx-2 mb-2 rounded-chip bg-[color:var(--color-overlay-1)] px-3 py-2 text-body text-[color:var(--color-status-warning)]">{t('notFound')}</p>
          ) : null}
          {store.status === 'loading' ? (
            <p className="px-2 py-6 text-center text-body text-[color:var(--map-panel-text-secondary)]">{t('loading')}</p>
          ) : store.status === 'unavailable' ? (
            <p className="px-2 py-6 text-center text-body text-[color:var(--map-panel-text-secondary)]">{t('readOnly')}</p>
          ) : store.status === 'newer' ? (
            <p role="alert" data-testid="saved-constellations-newer" className="px-2 py-6 text-center text-body text-[color:var(--map-panel-text-secondary)]">{t('newerFile')}</p>
          ) : store.status === 'damaged' || store.status === 'unsupported' || store.status === 'error' ? (
            <div
              role="alert"
              data-testid="saved-constellations-load-error"
              className="m-2 flex items-start gap-2.5 rounded-card border border-[color:var(--color-danger-a32)] bg-[color:var(--color-danger-a08)] p-[var(--card-pad)]"
            >
              <CircleAlert size={ICON_SIZE.md} aria-hidden="true" className="mt-0.5 shrink-0 text-[color:var(--color-danger-text-strong)]" />
              <div className="min-w-0 flex-1 space-y-3">
                <p className="text-body text-[color:var(--map-panel-text-primary)]">{t('loadError')}</p>
                <Button variant="outline" size="sm" onClick={() => void store.reload()}>{t('reload')}</Button>
              </div>
            </div>
          ) : store.constellations.length === 0 ? (
            <div className="px-3 py-8 text-center">
              <Bookmark size={ICON_SIZE.lg} className="mx-auto text-[color:var(--color-indigo-accent)]" aria-hidden="true" />
              <p className="mt-3 text-body-lg text-[color:var(--map-panel-text-primary)]">{t('emptyTitle')}</p>
              <p className="mt-1 text-body text-[color:var(--map-panel-text-secondary)]">{t('emptyBody')}</p>
            </div>
          ) : store.constellations.map((saved) => {
            const members = membersBySaved.get(saved) ?? [];
            const missing = saved.items.filter((item) => item.target.kind === 'ontology').length - members.length;
            return (
              <div key={saved.folder.id} role="listitem" className="group flex items-center gap-1">
                <RowButton
                  onClick={() => focus(saved)}
                  hoverSurface="lift"
                  aria-label={`${saved.folder.name}, ${t('memberCount', { count: members.length })}`}
                  className="h-auto min-h-0 min-w-0 flex-1 justify-start gap-3 px-2 py-2 text-left"
                >
                  <SetThumbnail members={members} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body-lg font-[var(--font-weight-signature)] text-[color:var(--map-panel-text-primary)]">{saved.folder.name}</span>
                    {saved.folder.purpose ? (
                      <span className="mt-1 line-clamp-2 text-body text-[color:var(--map-panel-text-secondary)]">{saved.folder.purpose}</span>
                    ) : null}
                    <span className="mt-1 block text-label text-[color:var(--map-panel-text-secondary)]">{t('memberCount', { count: members.length })}{missing > 0 ? ` · ${t('missingCount', { count: missing })}` : ''}</span>
                  </span>
                </RowButton>
                <div className="flex shrink-0 flex-col gap-1">
                  {onPrepare ? (
                    <Tooltip content={t('prepare')}>
                      <IconButton label={t('prepareNamed', { name: saved.folder.name })} size="sm" tone="accent" onClick={() => { onPrepare(saved); setListOpen(false); }}>
                        <MessageCircle size={ICON_SIZE.sm} aria-hidden="true" />
                      </IconButton>
                    </Tooltip>
                  ) : null}
                  <Tooltip content={t('edit')}><IconButton label={t('editNamed', { name: saved.folder.name })} size="sm" onClick={() => openEditor(saved)}><Pencil size={ICON_SIZE.sm} aria-hidden="true" /></IconButton></Tooltip>
                </div>
              </div>
            );
          })}
        </div>
      </Surface>

      <SilentSuspense>
        <ConceptSetEditor
          handle={handle}
          store={store}
          candidates={candidates}
          request={editing}
          onClose={(done) => {
            setEditing(null);
            if (done) setListOpen(true);
            if (done?.changed && done.changed.id === activeId) onFocus(done.changed.id, done.changed.memberSlugs, done.changed.name);
            if (intent === 'new' || (done?.deleted !== undefined && done.deleted === activeId)) onClear();
          }}
        />
      </SilentSuspense>
    </div>
  );
}
