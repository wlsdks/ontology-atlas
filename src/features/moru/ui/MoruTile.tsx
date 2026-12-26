import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { VAULT_AGENT_PANEL_ID } from '@/shared/config/agent/agent-panel';
import { ChromeGroup, ChromeSegment } from '@/shared/ui/controls/chrome-group';
import { focusWithoutTooltip } from '@/shared/ui/hints/tooltip';
import { menuRow, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

import { FACE } from '../model/figure-clips';
import type { TalkFacts } from '../model/shown-state';
import { moruShownPreference } from '../model/moru-preferences';
import { MORU_DOT_INK } from './MoruFigure';
import { MoruFace } from './MoruFace';
import { useShownState } from './use-shown-state';

/** The one door to the talk while he is off the screen: his face and its word. His menu brings him back. */
export function MoruTile({ facts, isTalkOpen, takesFocus, onPress }: {
  facts: TalkFacts;
  /** He was just taken off the screen, so the focus he had comes here. */
  takesFocus: boolean;
  isTalkOpen: boolean;
  /** Opens the talk, or puts it away. */
  onPress: () => void;
}) {
  const t = useTranslations('moru');
  const { state } = useShownState(facts);
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  const [byKey, setByKey] = useState(false);
  const dot = MORU_DOT_INK[state];
  const tileRef = useRef<HTMLButtonElement | null>(null);
  const takesFocusOnArrival = useRef(takesFocus);
  useEffect(() => {
    if (takesFocusOnArrival.current && document.activeElement?.matches('body')) focusWithoutTooltip(tileRef.current, { preventScroll: true });
  }, []);
  const openMenu = (fromKey: boolean) => {
    setByKey(fromKey);
    setOpen(true);
  };
  return (
    <div ref={ref} className="relative flex">
      <ChromeGroup>
        <ChromeSegment
          ref={tileRef}
          data-testid="moru-tile"
          aria-expanded={isTalkOpen}
          aria-controls={VAULT_AGENT_PANEL_ID}
          active={isTalkOpen}
          tone="secondary"
          onClick={onPress}
          onContextMenu={(event) => {
            event.preventDefault();
            openMenu(false);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
            event.preventDefault();
            openMenu(true);
          }}
          icon={
            <span className="relative [&>img]:block">
              <MoruFace face={FACE[state]} />
              {dot ? <span aria-hidden className={cn('absolute -top-0.5 -right-0.5 size-2 rounded-full ring-2 ring-[color:var(--chrome-surface)]', dot)} /> : null}
            </span>
          }
        >
          {t('label')}
        </ChromeSegment>
      </ChromeGroup>
      {open ? (
        <div {...transientSurface('menu')} role="menu" aria-label={t('menu.label')} className={cn('absolute top-[calc(100%+8px)] right-0 z-30 w-max', menuSurface('map'))}>
          <button
            ref={(item) => { if (byKey) item?.focus({ preventScroll: true }); }}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={menuRow('map')}
            onClick={() => moruShownPreference.write(true)}
          >
            {t('off.back')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
