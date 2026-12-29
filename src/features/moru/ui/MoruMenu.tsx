import { Check } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { commandKey } from '@/shared/lib/keyboard/command-key';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { controlClass } from '@/shared/ui/control-class';
import { menuRow, menuRowNote, menuRule, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

import { MORU_BODY, type Point } from '../model/body';
import { MORU_SIZE_NAMES, moruRestMovesPreference, moruSizePreference } from '../model/moru-preferences';

const WINDOW_GAP = 16;
const ITEM = '[role^="menuitem"]';
/** Clear of him at his largest, so each size he takes from here is seen. */
const FROM_FEET = MORU_BODY[128].width / 2 + 8;

interface MoruMenuProps {
  /** His feet: the menu stands beside him, on the side with more room. */
  feet: Point;
  onOpenTalk: () => void;
  /** Null on a page that draws him: his size and his place are the page's there. */
  onMove: (() => void) | null;
  /** Null while he stands where nobody has moved him. */
  onFirstPlace: (() => void) | null;
  onOff: () => void;
  onClose: (returnsFocus: boolean) => void;
}

export function MoruMenu({ feet, onOpenTalk, onMove, onFirstPlace, onOff, onClose }: MoruMenuProps) {
  const t = useTranslations('moru');
  const size = moruSizePreference.use();
  const restMoves = moruRestMovesPreference.use();
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [corner, setCorner] = useState(feet);
  // His size may move him, and the menu goes with him.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const beside = feet.x < window.innerWidth / 2 ? feet.x + FROM_FEET : feet.x - FROM_FEET - menu.offsetWidth;
    setCorner({
      x: Math.max(WINDOW_GAP, Math.min(beside, window.innerWidth - menu.offsetWidth - WINDOW_GAP)),
      y: Math.max(WINDOW_GAP, Math.min(feet.y - MORU_BODY[64].height, window.innerHeight - menu.offsetHeight - WINDOW_GAP)),
    });
  }, [feet.x, feet.y]);
  useEffect(() => menuRef.current?.querySelector<HTMLElement>(ITEM)?.focus({ preventScroll: true }), []);

  useEscapeLayer({ open: true, onEscape: () => onClose(true), within: [menuRef] });
  useEffect(() => {
    const pressedAway = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) onClose(false);
    };
    document.addEventListener('pointerdown', pressedAway, true);
    return () => document.removeEventListener('pointerdown', pressedAway, true);
  }, [onClose]);

  const walk = (event: KeyboardEvent) => {
    // An open menu keeps every key from the page, and this one is written on its first row.
    if ((event.metaKey || event.ctrlKey) && event.code === 'KeyJ') {
      event.preventDefault();
      onClose(false);
      return onOpenTalk();
    }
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
      ref={menuRef}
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
      {onMove ? (
        <>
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
          <button type="button" role="menuitem" tabIndex={-1} className={menuRow('map')} onClick={does(onMove)}>
            {t('menu.moveHim')}
          </button>
        </>
      ) : null}
      {onFirstPlace ? (
        <button type="button" role="menuitem" tabIndex={-1} className={menuRow('map')} onClick={does(onFirstPlace)}>
          {t('menu.firstPlace')}
        </button>
      ) : null}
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
