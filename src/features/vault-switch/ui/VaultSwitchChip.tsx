import { ChevronDown, FolderOpen, FolderPlus, HardDrive, X } from 'lucide-react';
import { useNavigate } from '@tanstack/react-router';
import { useTranslations } from 'use-intl';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { useLocalVault } from '@/entities/vault-session';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { blockingSurfaceOpen } from '@/shared/lib/keyboard/use-destination-shortcuts';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { usePanelPresence } from '@/shared/lib/render-timing/use-presence';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import { CHROME_CHIP_COMPACT_BELOW_XL, ChromeChip } from '@/shared/ui/controls/chrome-chip';
import { ChromeSegment } from '@/shared/ui/controls/chrome-group';
import type { FolderCrumbPlace } from '@/shared/ui/layout/folder-crumb';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { Surface } from '@/shared/ui/surfaces/surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { recentVaultRowKey, type RecentVaultRow } from '../lib/recent-vault-row';
import { measureSwitcherPlacement, type SwitcherPlacement } from '../lib/switcher-placement';
import { MissingFolderReviewDialog } from './MissingFolderGroup';
import { FolderPathLine } from './FolderPathLine';
import { RecentVaultList } from './RecentVaultList';

/** Small enough that CSS `truncate` never cuts again (`vault-launch-chooser.spec.ts` measures it). */
export const CHIP_LABEL_MAX_CHARS = 28;

/**
 * Cut in the middle, as Finder cuts a long file name: the head says which folder it is, the tail
 * is where sibling folders (`atlas`, `atlas-old`) differ.
 */
export function chipLabel(name: string): string {
  if (name.length <= CHIP_LABEL_MAX_CHARS) return name;
  const kept = CHIP_LABEL_MAX_CHARS - 1;
  const head = Math.ceil(kept / 2);
  return `${name.slice(0, head)}\u2026${name.slice(-(kept - head))}`;
}

const TABBABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function tabbables(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (node) => node.getAttribute('aria-hidden') !== 'true' && node.getClientRects().length > 0,
  );
}

/* 416, not 320: at 320 the text column was 168px against a ~260px facts line; the placement shrinks it when the free map is narrower. */
const POPOVER_WIDTH_PX = 416;

/**
 * A press on it closes the popover and never reaches a map node; it reuses the settings scrim classes
 * so reduced motion keeps its fade. It dims only under a title bar, whose lower edge spans the page:
 * on a map it would start in the middle of the panels beside the bar and cut them, and no other menu
 * of the map dims it.
 */
function SwitcherScrim({ open, top, dims }: { open: boolean; top: number; dims: boolean }) {
  const { mounted, exiting } = usePanelPresence(open);
  if (!mounted) return null;
  return (
    <div
      aria-hidden
      data-testid="vault-switch-scrim"
      style={{ top }}
      className={`fixed inset-x-0 bottom-0 z-40 ${dims ? 'bg-[color:var(--color-backdrop-medium)]' : ''} ${exiting ? 'app-settings-scrim-out' : 'app-settings-scrim-in'}`}
    />
  );
}
const POPOVER_MAX_HEIGHT_PX = 640;

/**
 * A fact about the open folder that the chrome around the chip could not show (the map's code
 * analysis line once its bar ran out of room); the popover's header carries it under the path.
 */
export const SwitcherHeaderFactContext = createContext<ReactNode>(null);

/**
 * A switch swaps the page for the opening pane and back, and each pane draws its own chip: a chip
 * that held focus as it left hands it to the next chip that mounts, unless the person presses a key
 * or the pointer first, so focus never moves later than their own next action.
 */
let focusPassesToNextChip = false;

function passFocusToNextChip() {
  if (focusPassesToNextChip) return;
  focusPassesToNextChip = true;
  const drop = () => {
    focusPassesToNextChip = false;
    window.removeEventListener('keydown', drop, true);
    window.removeEventListener('pointerdown', drop, true);
  };
  window.addEventListener('keydown', drop, true);
  window.addEventListener('pointerdown', drop, true);
}

/**
 * The open folder's name as a chip that opens the folder switcher: quiet text at the start of a
 * page's title bar (`bar`), a chrome chip leading a map's top chrome (`map`), or the first segment
 * of a chrome bar (`segment`), which owns no border of its own. Renders only while a
 * folder is open: the chooser and the sample have no folder to name. `onNew` opens the New steps,
 * which the shell owns: a feature cannot import the widget that holds them.
 */
export function VaultSwitchChip({ place, onNew }: { place: FolderCrumbPlace; onNew?: () => void }) {
  const t = useTranslations('vaultSwitch');
  const tExample = useTranslations('firstRun.example');
  const vault = useLocalVault('example', 'handle', 'recentVaults', 'status');
  const { open: pickFolder, openRecent, forgetRecent, close: closeFolder, status: vaultStatus } = vault;
  const navigate = useNavigate({ from: '/$locale' });
  const { open, setOpen, ref, surfaceRef } = useDismissibleMenu({ closeOnFocusAway: true });
  const headerFact = useContext(SwitcherHeaderFactContext);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const setTrigger = useCallback((node: HTMLButtonElement | null) => {
    triggerRef.current = node;
    if (!node || !focusPassesToNextChip) return;
    focusPassesToNextChip = false;
    const active = document.activeElement;
    if (!active || active === document.body) node.focus({ preventScroll: true });
  }, []);
  /* A layout cleanup runs before React detaches the trigger, so it still sees the focus. */
  useLayoutEffect(() => () => {
    if (!triggerRef.current || document.activeElement !== triggerRef.current) return;
    passFocusToNextChip();
  }, []);
  /* Portalled to `document.body` so INDEX cannot paint over it, hence coordinates; `app-chrome-interaction.spec.ts` measures the placement by elementFromPoint. */
  const [anchor, setAnchor] = useState<SwitcherPlacement | null>(null);
  const measure = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    setAnchor(
      measureSwitcherPlacement(trigger, {
        width: POPOVER_WIDTH_PX,
        maxHeight: Math.min(window.innerHeight * 0.72, POPOVER_MAX_HEIGHT_PX),
      }),
    );
  }, []);

  const toggle = useCallback(() => {
    if (open) {
      // WebKit does not focus a pressed button, so the press that closes the popover hands focus to the chip.
      triggerRef.current?.focus({ preventScroll: true });
    } else {
      measure();
    }
    setOpen((wasOpen) => !wasOpen);
  }, [open, measure, setOpen]);
  useEffect(() => {
    if (!open) return undefined;
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open, measure]);
  const busy = vaultStatus === 'opening' || vaultStatus === 'loading';

  /* Focus the popover once on open; an inline ref callback re-runs every commit and steals focus. */
  const setSurface = useCallback(
    (node: HTMLElement | null) => {
      const wasEmpty = surfaceRef.current === null;
      surfaceRef.current = node;
      if (node && wasEmpty) node.focus({ preventScroll: true });
    },
    [surfaceRef],
  );

  /* Return focus to the chip only when it would otherwise drop to `<body>`. */
  const returnFocusIfLost = useCallback(() => {
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    triggerRef.current?.focus({ preventScroll: true });
  }, []);

  /* A switch started from the popover ends with focus on the chip, which names the new folder. */
  const switchingRef = useRef(false);

  useEffect(() => {
    if (!switchingRef.current || busy) return;
    switchingRef.current = false;
    if (vaultStatus === 'loaded') returnFocusIfLost();
  }, [busy, vaultStatus, returnFocusIfLost]);

  /* Tab past either edge closes the popover; handled on keydown, not blur, since a blur timeout misfires when the window itself loses focus. */
  const handleSurfaceKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
      const surface = surfaceRef.current;
      const trigger = triggerRef.current;
      const active = document.activeElement;
      if (!surface || !trigger || !active || !surface.contains(active)) return;
      const items = tabbables(surface);
      if (event.shiftKey) {
        if (active !== surface && active !== items[0]) return;
        event.preventDefault();
        setOpen(false);
        trigger.focus({ preventScroll: true });
        return;
      }
      // Forward from the surface itself or any row but the last is the browser's to walk.
      if (items.length > 0 && active !== items.at(-1)) return;
      event.preventDefault();
      setOpen(false);
      const order = tabbables(document.body).filter((node) => !surface.contains(node));
      const next = order[order.indexOf(trigger) + 1] ?? trigger;
      next.focus({ preventScroll: true });
    },
    [setOpen, surfaceRef],
  );
  useEffect(() => {
    if (!open) return undefined;
    document.addEventListener('keydown', handleSurfaceKeyDown);
    return () => document.removeEventListener('keydown', handleSurfaceKeyDown);
  }, [open, handleSurfaceKeyDown]);

  const handleOpenRecent = useCallback(
    (record: LocalFsHandleRecord) => {
      switchingRef.current = true;
      setOpen(false);
      void openRecent(record);
    },
    [setOpen, openRecent],
  );
  const handleForget = useCallback(
    (target: LocalFsHandleRecord | readonly LocalFsHandleRecord[]) => {
      void forgetRecent(target);
    },
    [forgetRecent],
  );
  const handlePick = useCallback(() => {
    switchingRef.current = true;
    setOpen(false);
    void pickFolder();
  }, [setOpen, pickFolder]);

  /* New's dialog outlives the popover the way the review does below: focus moves to the chip first. */
  /** Back to the start screen, which the map of an open example stands over. */
  const handleCloseExample = useCallback(() => {
    setOpen(false);
    void closeFolder();
    void navigate({ to: '/$locale/' });
  }, [closeFolder, navigate, setOpen]);

  const handleNew = useCallback(() => {
    triggerRef.current?.focus({ preventScroll: true });
    setOpen(false);
    onNew?.();
  }, [setOpen, onNew]);

  /*
   * The review outlives the popover, which unmounts once the dialog takes focus. Focus moves to the
   * chip first, so the dialog returns it there on close.
   */
  const [missingReview, setMissingReview] = useState<{ rows: readonly RecentVaultRow[]; nowMs: number } | null>(null);
  const reviewMissing = useCallback(
    (rows: readonly RecentVaultRow[]) => {
      triggerRef.current?.focus({ preventScroll: true });
      setOpen(false);
      setMissingReview({ rows, nowMs: Date.now() });
    },
    [setOpen],
  );

  /*
   * ⌘O opens the switcher on every screen that names the open folder, so another folder is one key and
   * one press away. Over the example it goes straight to the folder chooser, as the start screen's
   * own ⌘O does.
   */
  const named = Boolean(vault.handle) && vaultStatus === 'loaded' && !vault.example;
  useTypingShortcuts([
    {
      combo: { key: 'o', meta: true, withoutShift: true },
      disabled: !named && !(vault.example && vaultStatus === 'loaded'),
      onFire: () => {
        if (!triggerRef.current || blockingSurfaceOpen()) return;
        if (named) toggle();
        else handlePick();
      },
    },
  ]);

  /* The chip stays, marked busy, while the next folder opens, so the rail items do not jump. */
  const handle = vault.handle;
  // The bundled example has no folder behind it: the chip names it Example, and its menu leads to the person's own folder.
  // It keeps that name while a folder opens from it, and when that folder fails, so the chip never drops out.
  const example = vault.example && (vaultStatus === 'loaded' || vaultStatus === 'opening' || vaultStatus === 'error');
  if (!example && (!handle || (vaultStatus !== 'loaded' && !busy))) return null;

  // The absolute path is knowable only on the desktop - a web FSA handle has no path.
  const path = handle ? getTauriVaultRootPath(handle) ?? null : null;
  const currentKey = handle ? recentVaultRowKey({
    id: 'current',
    handle,
    desktopRootPath: path ?? undefined,
    name: handle.name,
    createdAt: 0,
    lastAccessedAt: 0,
  }) : null;
  // The name the folder was saved under, which a map made inside a code project takes from it.
  const currentRecord = vault.recentVaults.find((record) => recentVaultRowKey(record) === currentKey);
  const name = example ? tExample('chip') : currentRecord?.name ?? handle?.name ?? '';
  const kind = currentRecord?.folderKind ?? null;
  const alternatives = vault.recentVaults.filter(
    (record) => recentVaultRowKey(record) !== currentKey,
  );
  const knownKeys = new Set(vault.recentVaults.map(recentVaultRowKey));
  const missingStillKnown = missingReview?.rows.filter((row) => knownKeys.has(row.key)) ?? [];
  if (missingReview && missingStillKnown.length === 0) setMissingReview(null);

  const triggerProps = {
    type: 'button',
    'data-testid': 'vault-switch-chip',
    'data-place': place,
    'data-example': example ? 'true' : undefined,
    'aria-expanded': open,
    /* `dialog`, not `menu`: without `menuitem` children VoiceOver announces an empty menu. */
    'aria-haspopup': 'dialog',
    /* No `title`: the OS tooltip is drawn outside the design system over a label already on screen. */
    'aria-label': busy ? t('chipOpeningAriaLabel', { name }) : t('chipAriaLabel', { name }),
    'aria-busy': busy || undefined,
    'data-busy': busy ? 'true' : undefined,
    ref: setTrigger,
    /* `aria-disabled`, not `disabled`, so the busy chip keeps focus and stays in the tab order. */
    'aria-disabled': busy || undefined,
    onClick: () => {
      if (busy) return;
      toggle();
    },
  } as const;
  /* Trimmed in JS, not `direction: rtl` (bidi reorders punctuation). */
  const label = chipLabel(name);
  const chevron = (
    <ChevronDown
      size={ICON_SIZE.sm}
      aria-hidden
      className={cn('shrink-0 text-[color:var(--color-text-quaternary)] transition-transform', open && 'rotate-180')}
    />
  );

  return (
    <div ref={ref} className="relative flex shrink-0">
      {place === 'bar' ? (
        <button
          {...triggerProps}
          className={controlClass({
            shape: 'row',
            size: 'sm',
            tone: 'secondary',
            hoverSurface: 'lift',
            hoverInk: 'strong',
            active: open,
            className: 'w-auto max-w-64 gap-1 aria-disabled:cursor-progress aria-disabled:opacity-55',
          })}
        >
          <span data-chip-label className={cn('min-w-0 truncate', busy && 'animate-pulse')}>{label}</span>
          {chevron}
        </button>
      ) : place === 'segment' ? (
        <ChromeSegment
          {...triggerProps}
          active={open}
          tone="secondary"
          icon={<HardDrive className={busy ? 'animate-pulse' : undefined} />}
          badge={chevron}
          className="max-w-64 aria-disabled:cursor-progress aria-disabled:opacity-55 [&_[data-chip-label]]:font-[var(--font-weight-signature)] [&>svg:last-child]:size-3"
        >
          {label}
        </ChromeSegment>
      ) : (
        <ChromeChip
          {...triggerProps}
          active={open}
          icon={<HardDrive className={busy ? 'animate-pulse' : undefined} />}
          className={cn('max-w-64 aria-disabled:cursor-progress aria-disabled:opacity-55', CHROME_CHIP_COMPACT_BELOW_XL, 'max-xl:[&_[data-chip-label]]:hidden max-xl:[&>svg:last-child]:hidden')}
          badge={chevron}
        >
          {label}
        </ChromeChip>
      )}

      {/* Gated on the anchor alone so `Surface` can play its exit and fire `onExited`. */}
      {anchor && typeof document !== 'undefined'
        ? createPortal(
      <>
      <SwitcherScrim open={open} top={anchor.scrimTop} dims={place === 'bar'} />
      <Surface
        open={open}
        origin="top left"
        // eslint-disable-next-line no-restricted-syntax -- a non-modal anchored popover (APG calls it a dialog); Dialog's scrim and focus trap would block the map beside it
        role="dialog"
        tabIndex={-1}
        aria-label={t('switcherAriaLabel')}
        data-testid="vault-switch-popover"
        ref={setSurface}
        onExited={returnFocusIfLost}
        {...transientSurface('anchored')}
        style={{ top: anchor.top, left: anchor.left, width: anchor.width, maxHeight: anchor.maxHeight }}
        className="fixed z-50 overflow-y-auto rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] p-2 shadow-[var(--shadow-elevation-2)]"
      >
        <div>
        {/* The current folder, then New and Open in the File-menu order, above the list so a long list never hides them. */}
        <p className="flex min-w-0 items-center gap-1.5 px-3 pt-0.5">
          <span className="min-w-0 truncate text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{name}</span>
          {kind ? (
            <span data-testid="vault-switch-current-kind" className="shrink-0 rounded-micro border border-[color:var(--color-border-soft)] px-1.5 text-label leading-label text-[color:var(--color-text-secondary)]">
              {t(`kind.${kind}`)}
            </span>
          ) : null}
        </p>
        {path ? (
          <FolderPathLine path={path} className="mx-3 mb-1 font-mono text-caption text-[color:var(--color-text-quaternary)]" />
        ) : null}
        {headerFact ? (
          <p data-testid="vault-switch-header-fact" className="px-3 pb-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
            {headerFact}
          </p>
        ) : null}
        <div className="my-1.5 h-px bg-[color:var(--color-divider)]" aria-hidden />
        {onNew ? (
          <button
            type="button"
            data-testid="vault-switch-new"
            onClick={handleNew}
            disabled={busy}
            className={controlClass({
              shape: 'row',
              hoverSurface: 'lift',
              className: 'gap-2 px-3 py-2',
            })}
          >
            <FolderPlus size={ICON_SIZE.md} aria-hidden className="shrink-0" />
            <span className="min-w-0 truncate text-body text-[color:var(--color-text-secondary)]">
              {t('newFolder')}
            </span>
          </button>
        ) : null}
        <button
          type="button"
          data-testid="vault-switch-pick-other"
          onClick={handlePick}
          disabled={busy}
          className={controlClass({
            shape: 'row',
            hoverSurface: 'lift',
            className: 'gap-2 px-3 py-2',
          })}
        >
          <FolderOpen size={ICON_SIZE.md} aria-hidden className="shrink-0" />
          <span className="min-w-0 truncate text-body text-[color:var(--color-text-secondary)]">
            {example ? tExample('openMine') : t('pickAnotherFolder')}
          </span>
        </button>
        {example ? (
          <button
            type="button"
            data-testid="vault-switch-close-example"
            onClick={handleCloseExample}
            disabled={busy}
            className={controlClass({
              shape: 'row',
              hoverSurface: 'lift',
              className: 'gap-2 px-3 py-2',
            })}
          >
            <X size={ICON_SIZE.md} aria-hidden className="shrink-0" />
            <span className="min-w-0 truncate text-body text-[color:var(--color-text-secondary)]">{tExample('close')}</span>
          </button>
        ) : null}
        {alternatives.length > 0 ? (
          <>
            <div className="my-1.5 h-px bg-[color:var(--color-divider)]" aria-hidden />
            <p className="px-3 pb-1.5 pt-1 text-label text-[color:var(--color-text-tertiary)]">
              {t('switchTo')}
            </p>
            <RecentVaultList
              records={alternatives}
              currentKey={currentKey}
              busy={busy}
              onOpen={handleOpenRecent}
              onForget={handleForget}
              onForgetAll={handleForget}
              onLocate={handlePick}
              onReviewMissing={reviewMissing}
            />
          </>
        ) : null}
        </div>
      </Surface>
      </>,
            document.body,
          )
        : null}
      <MissingFolderReviewDialog
        open={missingReview !== null}
        rows={missingStillKnown}
        busy={busy}
        nowMs={missingReview?.nowMs ?? 0}
        onClose={() => setMissingReview(null)}
        onForget={handleForget}
        onForgetAll={handleForget}
        onLocate={handlePick}
        t={t}
      />
    </div>
  );
}
