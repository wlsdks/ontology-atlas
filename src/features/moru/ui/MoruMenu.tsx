import { Check } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { commandKey } from '@/shared/lib/keyboard/command-key';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { controlClass } from '@/shared/ui/control-class';
import { menuRow, menuRowNote, menuRule, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

import type { Point } from '../model/body';
import { CORNER_PLACES, type MoruCorner } from '../model/kept-place';
import { MORU_SIZE_NAMES, moruRestMovesPreference, moruSizePreference } from '../model/moru-preferences';

const WINDOW_GAP = 16;
const ITEM = '[role^="menuitem"]';
const CORNERS = Object.keys(CORNER_PLACES) as MoruCorner[];

interface MoruMenuProps {
  /** Its corner when there is room below and right of it. */
  at: Point;
  onOpenTalk: () => void;
  onMove: () => void;
  onCorner: (corner: MoruCorner) => void;
  onFirstPlace: () => void;
  onOff: () => void;
  onClose: (returnsFocus: boolean) => void;
}

export function MoruMenu({ at, onOpenTalk, onMove, onCorner, onFirstPlace, onOff, onClose }: MoruMenuProps) {
  const t = useTranslations('moru');
  const size = moruSizePreference.use();
  const restMoves = moruRestMovesPreference.use();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [corner, setCorner] = useState(at);
  const attach = useCallback((menu: HTMLDivElement | null) => {
    menuRef.current = menu;
    if (!menu) return;
    setCorner({
      x: Math.max(WINDOW_GAP, Math.min(at.x, window.innerWidth - menu.offsetWidth - WINDOW_GAP)),
      y: Math.max(WINDOW_GAP, Math.min(at.y, window.innerHeight - menu.offsetHeight - WINDOW_GAP)),
    });
    menu.querySelector<HTMLElement>(ITEM)?.focus({ preventScroll: true });
  }, [at.x, at.y]);

  useEscapeLayer({ open: true, onEscape: () => onClose(true), within: [menuRef] });
  useEffect(() => {
    const pressedAway = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) onClose(false);
    };
    document.addEventListener('pointerdown', pressedAway, true);
    return () => document.removeEventListener('pointerdown', pressedAway, true);
  }, [onClose]);

  const walk = (event: KeyboardEvent) => {
    if (event.key === 'Tab') {
      event.preventDefault();
      return onClose(true);
    }
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>(ITEM) ?? [])];
    const now = items.indexOf(document.activeElement as HTMLElement);
    const steps: Partial<Record<string, number>> = {
      ArrowDown: now + 1, ArrowRight: now + 1, ArrowUp: now - 1, ArrowLeft: now - 1, Home: 0, End: items.length - 1,
    };
    const next = steps[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    items.at(next % items.length)?.focus({ preventScroll: true });
  };
  const does = (act: () => void) => () => {
    onClose(false);
    act();
  };

  return (
    <div
      ref={attach}
      {...transientSurface('menu')}
      data-moru-own=""
      data-testid="moru-menu"
      role="menu"
      tabIndex={-1}
      aria-label={t('menu.label')}
      onKeyDown={walk}
      style={{ left: corner.x, top: corner.y }}
      className={cn('fixed z-40 w-[232px]', menuSurface('map'))}
    >
      <button type="button" role="menuitem" tabIndex={-1} className={menuRow('map', { className: 'justify-between' })} onClick={does(onOpenTalk)}>
        {t('openTalk')}
        <span aria-hidden className={menuRowNote('map')}>{commandKey()}J</span>
      </button>
      <div role="separator" className={menuRule('map')} />
      <div role="group" aria-label={t('menu.size.label')} className="grid grid-cols-3 gap-0.5">
        {MORU_SIZE_NAMES.map((name) => (
          <button
            key={name}
            type="button"
            role="menuitemradio"
            aria-checked={name === size}
            tabIndex={-1}
            className={controlClass({ shape: 'row', scope: 'panel', tone: 'strong', hoverSurface: 'lift', active: name === size, className: cn('min-h-8 justify-center px-0 py-1.5 leading-body', name === size && 'bg-[color:var(--map-panel-row-active)]') })}
            onClick={() => moruSizePreference.write(name)}
          >
            {t(`menu.size.${name}`)}
          </button>
        ))}
      </div>
      <div role="group" aria-label={t('menu.move.label')} className="grid grid-cols-2 gap-0.5">
        {CORNERS.map((corner) => (
          <button key={corner} type="button" role="menuitem" tabIndex={-1} className={menuRow('map')} onClick={does(() => onCorner(corner))}>
            {t(`menu.move.${corner}`)}
          </button>
        ))}
      </div>
      <button type="button" role="menuitem" tabIndex={-1} className={menuRow('map')} onClick={does(onMove)}>
        {t('menu.moveHim')}
      </button>
      <button type="button" role="menuitem" tabIndex={-1} className={menuRow('map')} onClick={does(onFirstPlace)}>
        {t('menu.firstPlace')}
      </button>
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={restMoves}
        tabIndex={-1}
        className={menuRow('map', { className: 'justify-between' })}
        onClick={() => moruRestMovesPreference.write(!restMoves)}
      >
        {t('menu.restMoves')}
        {restMoves ? <Check aria-hidden /> : null}
      </button>
      <div role="separator" className={menuRule('map')} />
      <button type="button" role="menuitem" tabIndex={-1} className={menuRow('map')} onClick={does(onOff)}>
        {t('menu.off')}
      </button>
    </div>
  );
}
