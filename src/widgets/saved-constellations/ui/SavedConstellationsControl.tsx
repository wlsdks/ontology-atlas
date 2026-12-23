import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useId, type RefObject } from 'react';
import { useTranslations } from 'use-intl';
import { Bookmark, BookmarkPlus, CircleAlert, MessageCircle, Pencil, Trash2, X } from 'lucide-react';
import {
  resolveConstellationCandidate,
  constellationMemberDrafts,
  isSavedConstellationsConflict,
  resolvedDraftCandidates,
  unresolvedDraftMembers,
  toggleConstellationCandidate,
  useSavedConstellations,
  type ConstellationCandidate,
  type ConstellationDraft,
  type SavedConstellation,
} from '@/features/saved-constellations';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { Button, Checkbox, Dialog, IconButton, RowButton, Surface, Textarea, Tooltip } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { ChromeChip } from '@/shared/ui/controls/chrome-chip';
import { focusWithoutTooltip } from '@/shared/ui/hints/tooltip';
import { closeKeepingUnsavedText, useUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { cn } from '@/shared/lib/cn';
import { menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { placeAnchoredPopover } from '@/shared/lib/overlays/anchored-popover';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

interface Props {
  handle: FileSystemDirectoryHandle | null;
  candidates: readonly ConstellationCandidate[];
  selectedSlug: string | null;
  intent?: string | null;
  activeId?: string | null;
  onFocus: (id: string, memberSlugs: ReadonlySet<string>) => void;
  onClear: () => void;
  onPrepare: (saved: SavedConstellation) => void;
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
}

const TITLE_ID = 'saved-constellation-editor-title';

const LIST_WIDTH = 320;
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

type ConflictReview =
  | { stage: 'needs-review' | 'loading' | 'reload-error' }
  | { stage: 'ready'; latest: SavedConstellation | null; saveAsNew: boolean };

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

/** The picker's sections: each domain with what it holds under it, then what stands in no domain. */
function byDomain(candidates: readonly ConstellationCandidate[]): { domain: string | null; members: ConstellationCandidate[] }[] {
  const held = new Map<string | null, ConstellationCandidate[]>();
  for (const candidate of candidates) {
    const domain = candidate.kind === 'domain' ? candidate.label : candidate.domain ?? null;
    const members = held.get(domain);
    if (!members) held.set(domain, [candidate]);
    else if (candidate.kind === 'domain') members.unshift(candidate);
    else members.push(candidate);
  }
  return [...held]
    .map(([domain, members]) => ({ domain, members }))
    .sort((a, b) => Number(a.domain === null) - Number(b.domain === null));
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
  listOpen: listOpenProp, onListOpenChange, anchorRef, store: storeProp,
}: Props) {
  const t = useTranslations('constellations');
  const tNode = useTranslations('topology.createNode');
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
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [memberDrafts, setMemberDrafts] = useState<Map<string, ConstellationDraft['members'][number]>>(new Map());
  const [query, setQuery] = useState('');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [saveAttempted, setSaveAttempted] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [conflictReview, setConflictReview] = useState<ConflictReview | null>(null);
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
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || anchorRef?.current?.contains(target)) return;
      closeList();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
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

  const selectedMembers = useMemo(
    () => resolvedDraftCandidates(memberDrafts, candidates),
    [candidates, memberDrafts],
  );
  const selectedUids = useMemo(() => new Set(selectedMembers.map((member) => member.uid)), [selectedMembers]);
  const membersBySaved = useMemo(
    () => new Map(store.constellations.map((saved) => [saved, resolvedMembers(saved, candidates)])),
    [candidates, store.constellations],
  );
  const unresolvedMembers = useMemo(
    () => unresolvedDraftMembers(memberDrafts, candidates),
    [candidates, memberDrafts],
  );
  const conflictMemberChanges = useMemo(() => {
    if (conflictReview?.stage !== 'ready' || !conflictReview.latest) return null;
    const latestByUid = new Map(conflictReview.latest.items.flatMap((item) =>
      item.target.kind === 'ontology' ? [[item.target.uid, item.label] as const] : []));
    const added = [...memberDrafts.values()]
      .filter((member) => !latestByUid.has(member.uid))
      .map((member) => member.label);
    const removed = [...latestByUid]
      .filter(([uid]) => !memberDrafts.has(uid))
      .map(([, label]) => label);
    return { added, removed };
  }, [conflictReview, memberDrafts]);
  const filteredCandidates = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return candidates;
    return candidates.filter((candidate) =>
      `${candidate.label} ${candidate.mapId} ${candidate.lastKnownPath} ${candidate.kind}`.toLowerCase().includes(needle),
    );
  }, [candidates, query]);
  const sections = useMemo(() => (editorOpen ? byDomain(filteredCandidates) : []), [editorOpen, filteredCandidates]);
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

  /** What the editor opened with: anything else in it is not saved yet. */
  const [opened, setOpened] = useState({ name, purpose, memberDrafts });
  const kept = useUnsavedText(editorOpen && (opened.name !== name || opened.purpose !== purpose || opened.memberDrafts !== memberDrafts));

  const openEditor = (saved: SavedConstellation | null) => {
    setListOpen(false);
    setSaveError(null);
    setNameTouched(false);
    setSaveAttempted(false);
    setDeleteArmed(false);
    setConflictReview(null);
    setQuery('');
    const selected = !saved && selectedSlug ? candidates.findLast((candidate) => candidate.mapId === selectedSlug) : undefined;
    const start = saved
      ? { name: saved.folder.name, purpose: saved.folder.purpose ?? '', memberDrafts: constellationMemberDrafts(saved) }
      : {
          name: '',
          purpose: '',
          memberDrafts: new Map(selected ? [[selected.uid, {
            uid: selected.uid,
            lastKnownPath: selected.lastKnownPath,
            label: selected.label,
          }]] : []),
        };
    setEditingId(saved?.folder.id ?? null);
    setName(start.name);
    setPurpose(start.purpose);
    setMemberDrafts(start.memberDrafts);
    setOpened(start);
    setEditorOpen(true);
  };

  const closeEditor = () => {
    if (saving) return;
    closeKeepingUnsavedText(() => {
      setEditorOpen(false);
      setConflictReview(null);
      if (intent === 'new') onClear();
    });
  };

  const save = async (saveAsNew = false) => {
    setSaveAttempted(true);
    setNameTouched(true);
    if (!name.trim() || memberDrafts.size === 0) return;
    setSaving(true);
    if (!conflictReview) setSaveError(null);
    const draft: ConstellationDraft = {
      ...(!saveAsNew && editingId ? { id: editingId } : {}),
      name,
      purpose,
      members: [...memberDrafts.values()],
    };
    try {
      await store.saveConstellation(draft);
      kept();
      setEditorOpen(false);
      setListOpen(true);
      if (intent === 'new') onClear();
    } catch (error) {
      if (isSavedConstellationsConflict(error)) {
        setConflictReview({ stage: 'needs-review' });
      }
      setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const reviewConflict = async () => {
    setConflictReview({ stage: 'loading' });
    const result = await store.reload();
    if (result.status !== 'ready') {
      setConflictReview({ stage: 'reload-error' });
      setSaveError(result.status === 'corrupt' || result.status === 'unsupported' || result.status === 'error'
        ? result.error
        : t('conflictReloadError'));
      return;
    }
    const latest = editingId
      ? result.constellations.find((saved) => saved.folder.id === editingId) ?? null
      : null;
    setConflictReview({ stage: 'ready', latest, saveAsNew: !latest });
    setSaveError(t('conflictMessage'));
  };

  const focus = (saved: SavedConstellation) => {
    const members = resolvedMembers(saved, candidates);
    onFocus(saved.folder.id, new Set(members.map((member) => member.mapId)));
    setListOpen(false);
  };

  const prepare = (saved: SavedConstellation) => {
    onPrepare(saved);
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

  const remove = async () => {
    if (!editingId) return;
    if (!deleteArmed) {
      setDeleteArmed(true);
      return;
    }
    setSaving(true);
    try {
      await store.deleteConstellation(editingId);
      kept();
      if (editingId === activeId) onClear();
      setEditorOpen(false);
      setListOpen(true);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div ref={rootRef} className="pointer-events-auto relative flex items-center gap-2 empty:hidden" data-testid="saved-constellations-control">
      {activeConstellation ? (
        <Tooltip content={t('clearFocus')}>
          <ChromeChip
            type="button"
            icon={<X />}
            active
            onClick={onClear}
            aria-label={t('clearFocusNamed', { name: activeConstellation.folder.name })}
            data-testid="saved-constellation-active"
          >
            {activeConstellation.folder.name}
          </ChromeChip>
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
          listPlacement ? null : 'left-0 top-[calc(100%+0.5rem)] w-80',
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[color:var(--map-menu-border)] px-4 py-3">
          <div>
            <p className="font-mono text-label uppercase tracking-[var(--tracking-caps-16)] text-[color:var(--map-panel-text-secondary)]">{t('eyebrow')}</p>
            <h2 id={listHeadingId} className="mt-1 text-title text-[color:var(--map-panel-text-primary)]">{t('listTitle')}</h2>
          </div>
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
          ) : store.status === 'corrupt' || store.status === 'unsupported' || store.status === 'error' ? (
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
                  <Tooltip content={t('prepare')}>
                    <IconButton label={t('prepare')} size="sm" tone="accent" onClick={() => prepare(saved)}>
                      <MessageCircle size={ICON_SIZE.sm} aria-hidden="true" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip content={t('edit')}><IconButton label={t('edit')} size="sm" onClick={() => openEditor(saved)}><Pencil size={ICON_SIZE.sm} aria-hidden="true" /></IconButton></Tooltip>
                </div>
              </div>
            );
          })}
        </div>
      </Surface>

      <Dialog open={editorOpen} onClose={closeEditor} size="md" labelledBy={TITLE_ID} testId="saved-constellation-editor" className="flex max-h-[min(44rem,calc(100vh-2rem))] flex-col p-0">
        <div className="border-b border-[color:var(--color-divider)] px-5 py-4">
          <p className="font-mono text-label uppercase tracking-[var(--tracking-caps-16)] text-[color:var(--color-text-quaternary)]">{t('eyebrow')}</p>
          <h2 id={TITLE_ID} className="mt-1 text-title text-[color:var(--color-text-primary)]">{editingId ? t('editTitle') : t('createTitle')}</h2>
          <p className="mt-1 text-body text-[color:var(--color-text-tertiary)]">{t('editorBody')}</p>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <Input
            label={t('nameLabel')}
            placeholder={t('namePlaceholder')}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
            onBlur={() => setNameTouched(true)}
            maxLength={120}
            autoComplete="off"
            error={nameTouched && !name.trim() ? t('nameRequired') : undefined}
          />
          <Textarea
            label={t('purposeLabel')}
            value={purpose}
            onChange={(event) => {
              setPurpose(event.target.value);
            }}
            rows={2}
            maxLength={4000}
            autoGrow
            maxRows={3}
            hint={t('purposeHint')}
          />
          <div className="space-y-2">
            <Input
              label={t('membersLabel')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('searchPlaceholder')}
              autoComplete="off"
            />
            {selectedMembers.length > 0 ? (
              <div role="group" aria-label={t('chosen', { count: selectedMembers.length })} data-testid="constellation-chosen" className="space-y-1.5">
                <p aria-hidden className="text-label text-[color:var(--color-text-secondary)]">{t('chosen', { count: selectedMembers.length })}</p>
                <div className="flex max-h-20 flex-wrap gap-1.5 overflow-y-auto">
                  {selectedMembers.map((member) => (
                    <Button
                      key={member.uid}
                      variant="outline"
                      size="sm"
                      className="max-w-full"
                      aria-label={t('chosenRemove', { name: member.label })}
                      onClick={() => setMemberDrafts((current) => toggleConstellationCandidate(current, member, candidates, false))}
                    >
                      <span className="truncate">{member.label}</span>
                      <X size={ICON_SIZE.sm} aria-hidden="true" />
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="max-h-56 overflow-y-auto rounded-panel border border-[color:var(--color-divider)] p-[var(--card-pad)]" data-testid="constellation-member-picker">
              {unresolvedMembers.map((member) => (
                <Checkbox
                  key={member.uid}
                  checked
                  onChange={() => setMemberDrafts((current) => {
                    const next = new Map(current);
                    next.delete(member.uid);
                    return next;
                  })}
                  className="rounded-chip px-2 py-1.5 hover:bg-[color:var(--color-overlay-1)]"
                  label={(
                    <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
                      <span className="truncate text-body text-[color:var(--color-text-tertiary)]">{member.label}</span>
                      <span className="shrink-0 font-mono text-label uppercase text-[color:var(--color-status-warning)]">{t('missing')}</span>
                    </span>
                  )}
                />
              ))}
              {!editorOpen ? null : filteredCandidates.length === 0 ? (
                <p className="px-2 py-4 text-center text-body text-[color:var(--color-text-tertiary)]">{t('noMatches')}</p>
              ) : sections.map(({ domain, members }) => (
                <div key={domain ?? ''} role="group" aria-label={domain ?? t('noDomain')} className="pb-2 last:pb-0">
                  <p aria-hidden className="px-2 pb-1 pt-1.5 text-label text-[color:var(--color-text-tertiary)]">{domain ?? t('noDomain')}</p>
                  {members.map((candidate) => (
                    <Checkbox
                      key={candidate.uid}
                      checked={selectedUids.has(candidate.uid)}
                      onChange={(event) => setMemberDrafts((current) =>
                        toggleConstellationCandidate(current, candidate, candidates, event.target.checked))}
                      className="rounded-chip px-2 py-1.5 hover:bg-[color:var(--color-overlay-1)]"
                      label={(
                        <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
                          <span className="truncate text-body text-[color:var(--color-text-primary)]">{candidate.label}</span>
                          <span className="shrink-0 font-mono text-label uppercase text-[color:var(--color-text-quaternary)]">
                            {candidate.kind === 'project'
                              ? tNode('kindProject')
                              : candidate.kind === 'domain'
                                ? tNode('kindDomain')
                                : candidate.kind === 'capability'
                                  ? tNode('kindCapability')
                                  : tNode('kindElement')}
                          </span>
                        </span>
                      )}
                    />
                  ))}
                </div>
              ))}
            </div>
            {memberDrafts.size === 0 ? <p role={saveAttempted ? 'alert' : undefined} data-testid="saved-constellations-member-required" className={cn('text-label', saveAttempted ? 'text-[color:var(--color-status-danger)]' : 'text-[color:var(--color-text-tertiary)]')}>{t('memberRequired')}</p> : null}
          </div>
          {conflictReview?.stage === 'ready' ? (
            <section
              className="max-h-40 overflow-y-auto rounded-panel border border-[color:var(--color-status-warning)] bg-[color:var(--color-overlay-1)] p-[var(--card-pad)]"
              aria-labelledby="saved-constellation-conflict-review-title"
              data-testid="saved-constellation-conflict-review"
            >
              <h3 id="saved-constellation-conflict-review-title" className="text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                {t('conflictReviewTitle')}
              </h3>
              {conflictReview.latest ? (
                <div className="mt-3 space-y-3 text-body text-[color:var(--color-text-secondary)]">
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                    <dt className="text-[color:var(--color-text-quaternary)]">{t('latestName')}</dt>
                    <dd>{conflictReview.latest.folder.name}</dd>
                    <dt className="text-[color:var(--color-text-quaternary)]">{t('latestPurpose')}</dt>
                    <dd>{conflictReview.latest.folder.purpose || t('purposeUnknown')}</dd>
                  </dl>
                  {conflictMemberChanges && (conflictMemberChanges.added.length > 0 || conflictMemberChanges.removed.length > 0) ? (
                    <div className="space-y-2">
                      {conflictMemberChanges.added.length > 0 ? (
                        <p><span className="text-[color:var(--color-text-quaternary)]">{t('membersAdded')}</span> {conflictMemberChanges.added.join(', ')}</p>
                      ) : null}
                      {conflictMemberChanges.removed.length > 0 ? (
                        <p><span className="text-[color:var(--color-text-quaternary)]">{t('membersRemoved')}</span> {conflictMemberChanges.removed.join(', ')}</p>
                      ) : null}
                    </div>
                  ) : <p>{t('membersUnchanged')}</p>}
                </div>
              ) : (
                <p className="mt-2 text-body text-[color:var(--color-text-secondary)]">
                  {editingId ? t('latestDeleted') : t('latestReloadedNew')}
                </p>
              )}
            </section>
          ) : null}
        </div>
        <div className="shrink-0 space-y-3 border-t border-[color:var(--color-divider)] bg-[color:var(--color-panel)] px-5 py-4">
          {saveError ? (
            <p role="alert" className="text-body text-[color:var(--color-status-danger)]">
              {conflictReview?.stage === 'reload-error'
                ? t('conflictReloadError')
                : conflictReview
                  ? t('conflictMessage')
                  : t('saveError')}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              {editingId ? (
                <Button variant="ghost" size="sm" className="text-[color:var(--color-status-danger)]" onClick={() => void remove()} disabled={saving || Boolean(conflictReview)}>
                  <Trash2 size={ICON_SIZE.sm} aria-hidden="true" />{deleteArmed ? t('confirmDelete') : t('delete')}
                </Button>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={closeEditor} disabled={saving}>{t('cancel')}</Button>
              {conflictReview ? (
                conflictReview.stage === 'ready' ? (
                  <Button onClick={() => void save(conflictReview.saveAsNew)} disabled={saving}>
                    {saving
                      ? t('saving')
                      : conflictReview.saveAsNew
                        ? t('saveDraftAsNew')
                        : t('applyDraft')}
                  </Button>
                ) : (
                  <Button onClick={() => void reviewConflict()} disabled={conflictReview.stage === 'loading'}>
                    {conflictReview.stage === 'loading' ? t('reviewingChanges') : t('reviewChanges')}
                  </Button>
                )
              ) : (
                <Button onClick={() => void save()} disabled={saving || !name.trim() || memberDrafts.size === 0}>{saving ? t('saving') : t('save')}</Button>
              )}
            </div>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
