import { useCallback, useId, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { InfoHint } from '@/shared/ui';
import { Surface } from '@/shared/ui/surfaces/surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

/** What the trigger needs to open its panel and be found again when it closes. */
export interface PopoverTriggerProps {
  ref: React.RefObject<HTMLButtonElement | null>;
  'aria-expanded': boolean;
  'aria-controls': string;
  onClick: () => void;
}

const ALIGN = { left: 'left-0', right: 'right-0' } as const;
/** `above` for a trigger at the page's end, where a panel below would open under the tab bar. */
const SIDE = { below: 'top-full mt-2', above: 'bottom-full mb-2' } as const;

/** The open state a popover runs on; a caller that must close it from outside passes its own. */
export type PopoverMenu = ReturnType<typeof useDismissibleMenu>;

/**
 * An anchored popover beside the control that opened it (`transient-surface.ts`, `anchored`): it
 * takes focus as it opens, closes on Escape, an outside press or focus moving away, and Escape
 * hands focus back to its trigger. A press on an element marked `data-popover-close` (or Space on it)
 * is a choice that ends the popover's job: it closes and hands focus back the same way.
 */
export function ImprovePopover({
  trigger,
  title,
  children,
  testId,
  align = 'left',
  side = 'below',
  className,
  menu,
}: {
  trigger: (props: PopoverTriggerProps) => ReactNode;
  title: ReactNode;
  children: ReactNode;
  testId: string;
  align?: keyof typeof ALIGN;
  side?: keyof typeof SIDE;
  className?: string;
  menu?: PopoverMenu;
}) {
  const own = useDismissibleMenu({ closeOnFocusAway: true });
  const { open, setOpen, ref } = menu ?? own;
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  /* The panel mounts a frame after `open` turns true, so it takes focus as it attaches. */
  const takeFocus = useCallback((panel: HTMLElement | null) => {
    if (!panel) return;
    (panel.querySelector<HTMLElement>('[data-popover-focus]') ?? panel).focus({ preventScroll: true });
  }, []);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const choseInside = (target: EventTarget) => target instanceof Element && target.closest('[data-popover-close]') !== null;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    /* Enter arrives as a click; Space may not, when the control takes it on keydown. */
    if (event.key === ' ' && choseInside(event.target)) close();
    if (event.key !== 'Escape') return;
    /* Only this panel closes; a surface around it keeps its own Escape. */
    event.stopPropagation();
    close();
  };

  return (
    <div ref={ref} className={cn('relative inline-flex', className)} onKeyDown={onKeyDown}>
      {trigger({
        ref: triggerRef,
        'aria-expanded': open,
        'aria-controls': panelId,
        onClick: () => setOpen((current) => !current),
      })}
      <Surface
        open={open}
        motion="overlay"
        as="section"
        id={panelId}
        ref={takeFocus}
        tabIndex={-1}
        onClick={(event: MouseEvent<HTMLElement>) => {
          if (choseInside(event.target)) close();
        }}
        aria-labelledby={`${panelId}-title`}
        data-testid={testId}
        {...transientSurface('anchored')}
        className={cn(
          'absolute z-[var(--z-dialog)] flex max-h-[calc(100vh-8rem)] w-[min(24rem,calc(100vw-2.5rem))] flex-col gap-2 overflow-y-auto rounded-panel border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] px-4 pb-3 pt-3.5 text-left shadow-[var(--shadow-elevation-2)] focus-visible:outline-hidden',
          ALIGN[align],
          SIDE[side],
        )}
      >
        <h3 id={`${panelId}-title`} className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
          {title}
        </h3>
        {children}
      </Surface>
    </div>
  );
}

/** Which edge of the hint the panel hangs from, as `InfoHint` names it. */
type HintAlign = 'left' | 'right';

/**
 * One explanation behind the shared `InfoHint`, the (?) the other Harness tabs use, so the page
 * itself keeps only facts. The panel opens on hover or focus and Escape puts it away. `named`
 * writes the explanation's title beside the hint, for a section whose whole content is the
 * explanation; `above` opens the panel upward, for a hint at the page's end.
 */
export function ImproveInfo({
  title,
  testId,
  align = 'left',
  side = 'below',
  named = false,
  children,
}: {
  title: string;
  testId: string;
  align?: HintAlign;
  side?: keyof typeof SIDE;
  named?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations('harnessImprove');
  return (
    <span data-testid={testId} className="inline-flex items-center gap-1.5 align-middle">
      {named ? <span className="text-body text-[color:var(--color-text-secondary)]">{title}</span> : null}
      <InfoHint
        label={t('info.label', { topic: title })}
        align={align}
        panelClassName={side === 'above' ? 'top-auto bottom-full mt-0 mb-2' : undefined}
      >
        <div data-testid={`${testId}-panel`} className="flex flex-col gap-2 text-label text-[color:var(--color-text-secondary)]">
          <p className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</p>
          {children}
        </div>
      </InfoHint>
    </span>
  );
}
