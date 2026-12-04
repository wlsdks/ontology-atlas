import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { PenLine } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { DeliverableKind } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Button, Surface } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { DELIVERABLE_KINDS } from '../../model/deliverables/deliverable-kinds';

/** Write a new one: a small menu of the three kinds, each with who reads it and what it holds. */
export function WriteKindMenu({ blockedReason, onWrite }: {
  /** Why no turn can start now; the action stays, disabled, with the reason. */
  blockedReason: string | null;
  onWrite: (kind: DeliverableKind) => void;
}) {
  const t = useTranslations('organization');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLElement | null>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  // The menu mounts a frame after `open` turns true, so its first item takes focus as it mounts.
  const focusOnMount = useCallback((item: HTMLButtonElement | null) => item?.focus({ preventScroll: true }), []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    const entries = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = entries.indexOf(document.activeElement as HTMLElement);
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      entries[(at + step + entries.length) % entries.length]?.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative" onKeyDown={onKeyDown}>
      <Button
        ref={triggerRef}
        size="sm"
        data-testid="deliverables-write"
        aria-haspopup="menu"
        aria-controls={open ? menuId : undefined}
        aria-expanded={open || undefined}
        disabled={blockedReason !== null}
        title={blockedReason ?? undefined}
        onClick={() => setOpen((current) => !current)}
        className="atlas-touch-floor gap-2"
      >
        <PenLine size={ICON_SIZE.sm} aria-hidden />
        {t('deliverables.write')}
      </Button>
      <Surface
        ref={menuRef}
        id={menuId}
        open={open}
        origin="top right"
        role="menu"
        aria-label={t('deliverables.write')}
        data-testid="deliverables-write-menu"
        {...transientSurface('menu')}
        className="absolute right-0 top-full z-10 mt-1.5 flex w-80 flex-col gap-0.5 rounded-card border border-[color:var(--color-indigo-line-a90)] bg-[color:var(--color-elevated)] p-1 shadow-[var(--shadow-elevation-2)]"
      >
        {DELIVERABLE_KINDS.map((kind, index) => (
          <button
            key={kind}
            ref={index === 0 ? focusOnMount : undefined}
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-testid="deliverables-write-kind"
            data-kind={kind}
            onClick={() => {
              setOpen(false);
              onWrite(kind);
            }}
            className={controlClass({
              shape: 'row', size: 'sm', tone: 'secondary', hoverSurface: 'lift', hoverInk: 'strong',
              className: 'h-auto w-full flex-col items-start gap-0.5 py-2 text-left',
            })}
          >
            <span className="text-body leading-body text-[color:var(--color-text-primary)]">{t(`deliverables.kinds.${kind}.name`)}</span>
            <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t(`deliverables.kinds.${kind}.line`)}</span>
          </button>
        ))}
      </Surface>
    </div>
  );
}
