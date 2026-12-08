import { FolderOpen, FolderPlus, HardDrive } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { useLocalVault } from '@/entities/vault-session';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { usePanelPresence } from '@/shared/lib/render-timing/use-presence';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { controlClass } from '@/shared/ui/control-class';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { Surface } from '@/shared/ui/surfaces/surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { recentVaultRowKey, type RecentVaultRow, displayFolderPath } from '../lib/recent-vault-row';
import { measureSwitcherPlacement, type SwitcherPlacement } from '../lib/switcher-placement';
import { MissingFolderReviewDialog } from './MissingFolderGroup';
import { RecentVaultList } from './RecentVaultList';

/** Small enough that CSS `truncate` never cuts again (`vault-launch-chooser.spec.ts` measures it). */
export const RAIL_LABEL_MAX_CHARS = 9;

/**
 * Cut in the middle, as Finder cuts a long file name: the head says which folder it is, the tail
 * is where sibling folders (`atlas`, `atlas-old`) differ.
 */
export function railLabel(name: string): string {
  if (name.length <= RAIL_LABEL_MAX_CHARS) return name;
  const kept = RAIL_LABEL_MAX_CHARS - 1;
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

/** A press on it closes the popover and never reaches a map node; it reuses the settings scrim classes so reduced motion keeps its fade. */
function SwitcherScrim({ open, left }: { open: boolean; left: number }) {
  const { mounted, exiting } = usePanelPresence(open);
  if (!mounted) return null;
  return (
    <div
      aria-hidden
      data-testid="vault-switch-scrim"
      style={{ left }}
      className={`fixed inset-y-0 right-0 z-40 bg-[color:var(--color-backdrop-medium)] ${exiting ? 'app-settings-scrim-out' : 'app-settings-scrim-in'}`}
    />
  );
}
const POPOVER_MAX_HEIGHT_PX = 640;

/**
 * Renders only while a folder is open: the chooser and the sample have no folder to name. `onNew`
 * opens the New steps, which the shell owns: a feature cannot import the widget that holds them.
 */
export function VaultSwitchRailTile({ onNew }: { onNew?: () => void } = {}) {
  const t = useTranslations('vaultSwitch');
  const vault = useLocalVault('handle', 'recentVaults', 'status');
  const { open: pickFolder, openRecent, forgetRecent, status: vaultStatus } = vault;
  const { open, setOpen, ref, surfaceRef } = useDismissibleMenu();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  /* Portalled to `document.body` so INDEX cannot paint over it, hence coordinates; `app-chrome-interaction.spec.ts` measures the placement by elementFromPoint. */
  const [anchor, setAnchor] = useState<SwitcherPlacement | null>(null);
  const place = useCallback(() => {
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
    if (!open) place();
    setOpen((wasOpen) => !wasOpen);
  }, [open, place, setOpen]);
  useEffect(() => {
    if (!open) return undefined;
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, place]);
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

  /* Move focus out when the popover closes, not when its exit ends, or it sits on `<body>` mid-exit. */
  const wasOpenRef = useRef(open);
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!wasOpen || open) return;
    const active = document.activeElement;
    const inSurface = active instanceof Node && Boolean(surfaceRef.current?.contains(active));
    if (inSurface || active === null || active === document.body) {
      triggerRef.current?.focus({ preventScroll: true });
    }
  }, [open, surfaceRef]);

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
    const handleFocusIn = (event: globalThis.FocusEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (surfaceRef.current?.contains(target) || ref.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('keydown', handleSurfaceKeyDown);
    return () => {
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('keydown', handleSurfaceKeyDown);
    };
  }, [open, ref, setOpen, surfaceRef, handleSurfaceKeyDown]);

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

  /* The chip stays, marked busy, while the next folder opens, so the rail items do not jump. */
  const handle = vault.handle;
  if (!handle || (vaultStatus !== 'loaded' && !busy)) return null;

  // The absolute path is knowable only on the desktop - a web FSA handle has no path.
  const path = getTauriVaultRootPath(handle) ?? null;
  const currentKey = recentVaultRowKey({
    id: 'current',
    handle,
    desktopRootPath: path ?? undefined,
    name: handle.name,
    createdAt: 0,
    lastAccessedAt: 0,
  });
  // The name the folder was saved under, which a map made inside a code project takes from it.
  const currentRecord = vault.recentVaults.find((record) => recentVaultRowKey(record) === currentKey);
  const name = currentRecord?.name ?? handle.name;
  const kind = currentRecord?.folderKind ?? null;
  const alternatives = vault.recentVaults.filter(
    (record) => recentVaultRowKey(record) !== currentKey,
  );
  const knownKeys = new Set(vault.recentVaults.map(recentVaultRowKey));
  const missingStillKnown = missingReview?.rows.filter((row) => knownKeys.has(row.key)) ?? [];
  if (missingReview && missingStillKnown.length === 0) setMissingReview(null);

  return (
    <div ref={ref} className="relative w-full shrink-0 pb-2">
      <button
        type="button"
        data-testid="vault-switch-rail-tile"
        aria-expanded={open}
        /* `dialog`, not `menu`: without `menuitem` children VoiceOver announces an empty menu. */
        aria-haspopup="dialog"
        /* No `title`: the OS tooltip is drawn outside the design system over a label already on screen. */
        aria-label={busy ? t('railTileOpeningAriaLabel', { name }) : t('railTileAriaLabel', { name })}
        aria-busy={busy || undefined}
        data-busy={busy ? 'true' : undefined}
        ref={triggerRef}
        /* `aria-disabled`, not `disabled`, so the busy chip keeps focus and stays in the tab order. */
        aria-disabled={busy || undefined}
        onClick={() => {
          if (busy) return;
          toggle();
        }}
        className={controlClass({
          shape: 'card',
          className:
            'group relative w-full flex-col gap-1 border-0 px-0 py-1 aria-disabled:cursor-progress aria-disabled:opacity-55 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
        })}
      >
        <span
          className={
            'relative flex h-[var(--app-nav-rail-tile-height)] w-[var(--app-nav-rail-tile-width)] items-center justify-center rounded-card border transition-colors ' +
            (open
              ? 'border-[color:var(--color-indigo-line-a32)] bg-[color:var(--color-indigo-a14)] text-[color:var(--color-indigo-pale-a94)]'
              : 'border-[color:var(--color-divider)] text-[color:var(--color-text-secondary)] group-hover:bg-[color:var(--color-overlay-2)] group-hover:text-[color:var(--color-text-primary)]')
          }
        >
          <HardDrive size={ICON_SIZE.md} aria-hidden className={busy ? 'animate-pulse' : undefined} />
        </span>
        {/* Trimmed in JS, not `direction: rtl` (bidi reorders punctuation); `leading-caption` keeps the 60px pitch. */}
        <span title={name} className="block w-full truncate px-0.5 text-center text-[length:var(--app-nav-rail-label-size)] leading-caption text-[color:var(--color-text-tertiary)]">
          {railLabel(name)}
        </span>
      </button>

      {/* Gated on the anchor alone so `Surface` can play its exit and fire `onExited`. */}
      {anchor && typeof document !== 'undefined'
        ? createPortal(
      <>
      <SwitcherScrim open={open} left={anchor.scrimLeft} />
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
          <p title={path} className="truncate px-3 pb-1 font-mono text-caption text-[color:var(--color-text-quaternary)]">
            {displayFolderPath(path)}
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
            {t('pickAnotherFolder')}
          </span>
        </button>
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
