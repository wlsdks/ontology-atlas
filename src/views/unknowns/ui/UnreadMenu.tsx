import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, Copy } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { menuItemForKey } from '@/shared/lib/keyboard/menu-keys';
import { Button, OntologyMapKindGlyph, Surface } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { UnreadDomain } from '../model/unread-domains';
import { FigureMark } from './state-marks';

/** A dashed domain glyph for the concepts no domain holds. */
function NoDomainGlyph() {
  return (
    <svg aria-hidden width={12} height={12} viewBox="0 0 12 12" className="flex-none text-[color:var(--color-text-quaternary)]">
      <rect x="1" y="3" width="10" height="6" rx="1.4" fill="none" stroke="currentColor" strokeDasharray="1.6 1.4" />
    </svg>
  );
}

const ITEM_CLASS = 'w-full flex-none gap-2 px-2.5 text-left';

/**
 * Not checked yet and its count, opening the domains the lines are in: a pick goes to the domain's
 * first line in the list. `copy` is the strip's copy action, held here while the strip is too narrow.
 */
export function UnreadMenu({ count, domains, current, domainName, onPick, copy }: {
  count: number;
  domains: readonly UnreadDomain[];
  /** The list's selected line is not checked yet. */
  current: boolean;
  domainName: (domain: UnreadDomain) => string;
  onPick: (domain: UnreadDomain) => void;
  copy: { label: string; onPress: () => void } | null;
}) {
  const t = useTranslations('unknowns');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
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
  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    const item = menuItemForKey(menuRef.current, event.key);
    if (item) {
      event.preventDefault();
      item.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative -ml-2.5 flex-none" onKeyDown={onKeyDown}>
      <Button
        ref={triggerRef}
        type="button"
        variant="ghost"
        size="sm"
        data-testid="unknowns-figure-unread"
        data-count={count}
        data-current={current}
        aria-haspopup="menu"
        aria-controls={open ? menuId : undefined}
        aria-expanded={open}
        onClick={() => setOpen((shown) => !shown)}
        className={cn('px-2.5', current && 'bg-[color:var(--color-overlay-2)]')}
      >
        <FigureMark figure="unread" />
        {t('figureUnread')}
        <span className="font-mono tabular-nums">{count}</span>
        <ChevronDown size={ICON_SIZE.sm} aria-hidden className="text-[color:var(--color-text-tertiary)]" />
      </Button>
      <Surface
        open={open}
        origin="top left"
        {...transientSurface('menu')}
        className="absolute top-full left-0 mt-1.5 flex w-72 flex-col rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] p-1 shadow-[var(--shadow-elevation-2)]"
      >
        <div ref={menuRef} id={menuId} role="menu" aria-label={t('figureUnread')} data-testid="unknowns-unread-menu" className="flex min-w-0 flex-col">
          <div role="none" className="atlas-scroll-quiet flex max-h-66 flex-col gap-px overflow-y-auto">
            {domains.map((group, order) => (
              <button
                key={group.domain?.id ?? ''}
                ref={order === 0 ? focusOnMount : undefined}
                type="button"
                role="menuitem"
                tabIndex={-1}
                data-testid="unknowns-unread-domain"
                data-domain={group.domain?.id ?? ''}
                onClick={() => {
                  close();
                  onPick(group);
                }}
                className={controlClass({ shape: 'row', size: 'md', tone: 'secondary', hoverSurface: 'lift', hoverInk: 'strong', className: ITEM_CLASS })}
              >
                {group.domain ? <OntologyMapKindGlyph kind="domain" size={12} className="flex-none text-[color:var(--color-text-tertiary)]" /> : <NoDomainGlyph />}
                <span className="min-w-0 truncate">{domainName(group)}</span>
                <span className="ml-auto flex-none font-mono tabular-nums text-[color:var(--color-text-tertiary)]">{group.rows.length}</span>
              </button>
            ))}
          </div>
          {copy ? (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              data-testid="unknowns-copy-questions-in-menu"
              onClick={() => {
                close();
                copy.onPress();
              }}
              className={controlClass({ shape: 'row', size: 'md', tone: 'secondary', hoverSurface: 'lift', hoverInk: 'strong', className: cn(ITEM_CLASS, 'hidden @max-[56rem]/strip:flex') })}
            >
              <Copy size={ICON_SIZE.sm} aria-hidden className="flex-none" />
              <span className="min-w-0 truncate">{copy.label}</span>
            </button>
          ) : null}
        </div>
        <p className="mt-1 border-t border-[color:var(--color-divider)] px-2.5 pt-2 pb-1.5 text-label leading-label text-[color:var(--color-text-quaternary)]">{t('undo')}</p>
      </Surface>
    </div>
  );
}
