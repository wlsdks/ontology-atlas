import {
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { toast as sonnerToast, Toaster, useSonner } from 'sonner';

import { OVERLAY_CLOSE_BOX, OVERLAY_CLOSE_ICON_SIZE } from '../controls/close-button';
import { ICON_SIZE } from '../tokens/icon-size';
import { forgetToastMove, moveToastClear } from './toast-clearance';
import {
  publishToastLane,
  TOAST_BOTTOM_WALL_VAR,
  TOAST_LEFT_WALL_VAR,
  TOAST_RIGHT_WALL_VAR,
} from './toast-walls';
import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';

/**
 * The `info` tone is neutral; `success` is a write or copy that landed, `warning` is done with
 * a caveat, `error` did not happen.
 */
type ToastTone = 'success' | 'info' | 'warning' | 'error';

/**
 * At most one follow-up action: a toast dismisses itself, so it must not ask for a choice, and
 * missing the action must cost nothing.
 */
interface ToastAction {
  label: string;
  onClick: () => void;
  /** This action takes an act back, so ⌘Z presses it too (`pressNewestUndo`), also once the notice has faded. */
  undoes?: boolean;
}

interface ToastMetadata {
  description?: string;
  /**
   * Names the act this toast speaks for, such as the one its Undo takes back. A later toast of the same act takes its place, and
   * `dismiss(offer)` withdraws it once the act is undone somewhere else, from any screen.
   */
  offer?: string;
  /** News nobody asked for: it is said once no notice offering an act stands, so it never covers an Undo. */
  waits?: boolean;
  /** How long it stays, where that is not its tone's or its action's own time. */
  stayMs?: number;
  /** The person closed it; not called where it went by itself. */
  onClosed?: () => void;
}

export interface ToastApi {
  /** Returns the toast's id, which `dismiss` takes to clear that toast alone. */
  show: (
    message: string,
    tone?: ToastTone,
    action?: ToastAction,
    metadata?: ToastMetadata,
  ) => string;
  /**
   * Clears the toast `show` named, by its id or its `offer`, or with no id every toast before a blocking surface opens,
   * so a dialog is never read with a toast floating above its scrim.
   */
  dismiss: (id?: string) => void;
}

/**
 * The `bottom-center` anchor sits in the free lane between the declared walls
 * (`toast-walls.ts`), where the map has nothing standing; `bottom-right` is a reading pane
 * claiming its corner.
 */
export type ToastAnchor = 'bottom-center' | 'bottom-right';

const DEFAULT_ANCHOR: ToastAnchor = 'bottom-center';

/** A toast that offers an action, or says what failed and why, stays long enough to read it and act. */
const LONG_TOAST_STAY_MS = 10_000;

const ToastAnchorContext = createContext<((anchor: ToastAnchor | null) => void) | null>(null);

/**
 * Claims a corner while mounted; `null` keeps the default. Outside a `ToastProvider` it does
 * nothing, as `useToast` promises.
 */
export function useToastAnchor(anchor: ToastAnchor | null): void {
  const claim = useContext(ToastAnchorContext);
  useEffect(() => {
    if (claim === null || anchor === null) return undefined;
    claim(anchor);
    return () => claim(null);
  }, [anchor, claim]);
}

/**
 * Republishes the lane on the next frame while a toast stands, and keeps the toast off the controls
 * there, because a wall or a card can move under it (dock opening, INDEX folding, resize). Nothing is observed with no toast shown.
 */
function useToastLane(active: boolean): void {
  useEffect(() => {
    if (!active || typeof ResizeObserver === 'undefined') return undefined;
    const frames = createFrameLoop(() => { measure(); });
    const observed = new Set<Element>();
    const resize = new ResizeObserver(() => schedule());
    const measure = () => {
      for (const element of publishToastLane()) {
        if (observed.has(element)) continue;
        observed.add(element);
        resize.observe(element);
      }
      moveToastClear();
    };
    function schedule() {
      frames.request();
    }
    measure();
    const mutations = new MutationObserver(schedule);
    mutations.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      // A wall appears, leaves, or steps aside (fades by class and sets `aria-hidden`).
      attributeFilter: ['data-toast-wall', 'aria-hidden', 'class'],
    });
    window.addEventListener('resize', schedule);
    // What fades in is seen only once it has.
    document.addEventListener('transitionend', schedule);
    return () => {
      frames.stop();
      resize.disconnect();
      mutations.disconnect();
      window.removeEventListener('resize', schedule);
      document.removeEventListener('transitionend', schedule);
    };
  }, [active]);
}

/**
 * The tone glyph: small, in its tone's ink on no fill, its shape carrying the tone without colour
 * on one neutral box. Each ink clears 4.5:1 on `--color-elevated`, error's `--color-danger-text`
 * included (tests/contract/layout/toast-surface.contract.test.ts).
 */
const TONE_GLYPH_SIZE = ICON_SIZE.md;

/** 16px above the higher of the tab bar's top and the highest declared floor wall. */
const TOAST_FLOOR = `calc(max(var(--app-toast-bottom-reserve, 0px), var(${TOAST_BOTTOM_WALL_VAR}, 0px)) + 16px)`;

/**
 * The app's one notification popup. Unstyled sonner drawn from our ramps and centred in the
 * free lane (`toast-walls.ts`, `app/globals.css`). `theme="dark"` is required or sonner falls
 * back to its light theme; client-only because sonner's store is.
 */
export function ToastProvider({
  children,
  /**
   * Injected rather than read so the provider runs without this app's use-intl setup; the
   * English default still leaves no unnamed region.
   */
  notificationsLabel = 'Notifications',
  closeLabel = 'Close notification',
}: {
  children: ReactNode;
  notificationsLabel?: string;
  closeLabel?: string;
}) {
  const [anchor, setAnchor] = useState<ToastAnchor>(DEFAULT_ANCHOR);
  const claim = useCallback((next: ToastAnchor | null) => {
    setAnchor(next ?? DEFAULT_ANCHOR);
  }, []);
  const { toasts } = useSonner();
  useToastLane(toasts.length > 0);
  // sonner reads `mobileOffset` below 600px, so each band states its own clearance.
  const offset = useMemo(
    () => ({
      top: 16,
      right: 'var(--app-toast-right-offset, 16px)',
      bottom: `var(--app-toast-bottom-offset, ${TOAST_FLOOR})`,
      left: 16,
    }),
    [],
  );
  const mobileOffset = useMemo(
    () => ({
      top: 16,
      right: 'var(--app-toast-mobile-right-offset, 16px)',
      bottom: `var(--app-toast-mobile-bottom-offset, ${TOAST_FLOOR})`,
      left: 16,
    }),
    [],
  );
  return (
    <ToastAnchorContext.Provider value={claim}>
      {children}
      <Toaster
        theme="dark"
        closeButton
        position={anchor}
        offset={offset}
        mobileOffset={mobileOffset}
        gap={8}
        // The widest a box may grow (sonner reads `--width`); each box hugs its sentence.
        style={
          {
            '--width': `min(var(--dialog-w-md), calc(100vw - var(${TOAST_LEFT_WALL_VAR}, 0px) - var(${TOAST_RIGHT_WALL_VAR}, 0px) - 32px))`,
          } as CSSProperties
        }
        containerAriaLabel={notificationsLabel}
        // Keep Sonner's default hotkey: an empty array matches every key and steals Enter.
        icons={{
          success: <CircleCheck size={TONE_GLYPH_SIZE} aria-hidden />,
          info: <Info size={TONE_GLYPH_SIZE} aria-hidden />,
          warning: <TriangleAlert size={TONE_GLYPH_SIZE} aria-hidden />,
          error: <CircleAlert size={TONE_GLYPH_SIZE} aria-hidden />,
          close: <X size={OVERLAY_CLOSE_ICON_SIZE} aria-hidden />,
        }}
        toastOptions={{
          unstyled: true,
          closeButtonAriaLabel: closeLabel,
          classNames: {
            toast:
              'app-toast group inset-x-0 mx-auto flex w-fit max-w-full items-center data-[x-position=right]:mr-0 has-[[data-button]]:py-4 gap-2.5 rounded-[var(--radius-card)] border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] py-2.5 pl-3 pr-11 text-body leading-body text-[color:var(--color-text-primary)] shadow-[var(--shadow-elevation-1)] [@media(pointer:coarse)]:pr-14',
            content: 'flex min-w-0 flex-1 flex-col items-stretch',
            // A long sentence wraps to a second line; a failure is told whole, since its end says what to do.
            title:
              'min-w-0 font-[var(--font-weight-signature)] line-clamp-2 group-data-[type=error]:line-clamp-none [overflow-wrap:anywhere] [word-break:keep-all]',
            description:
              'min-w-0 truncate text-label leading-label text-[color:var(--color-text-tertiary)] group-data-[type=error]:whitespace-normal group-data-[type=error]:[overflow-wrap:anywhere] group-data-[type=error]:[word-break:keep-all] group-data-[type=warning]:whitespace-normal group-data-[type=warning]:[overflow-wrap:anywhere] group-data-[type=warning]:[word-break:keep-all]',
            icon: 'flex shrink-0 items-center justify-center self-start pt-[calc((var(--leading-body)-var(--icon-md))/2)] [&>svg]:block',
            success: '[&_[data-icon]]:text-[color:var(--color-status-success)]',
            info: '[&_[data-icon]]:text-[color:var(--color-text-tertiary)]',
            warning: '[&_[data-icon]]:text-[color:var(--color-status-warning)]',
            error: '[&_[data-icon]]:text-[color:var(--color-danger-text)]',
            actionButton:
              // Taller than a line of text: its extra height reaches into the box's padding, so the text and the icon share a first line.
              'ml-0 my-[calc((var(--leading-body)-var(--control-h-md))/2)] min-h-[var(--control-h-md)] shrink-0 rounded-[var(--radius-chip)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-2.5 text-label leading-label font-[var(--font-weight-signature)] text-[color:var(--color-indigo-text-soft)] hover:bg-[color:var(--color-indigo-a16)] focus-visible:bg-[color:var(--color-indigo-a16)]',
            closeButton: `flex ${OVERLAY_CLOSE_BOX} items-center justify-center rounded-[var(--radius-chip)]`,
          },
        }}
      />
    </ToastAnchorContext.Provider>
  );
}

/**
 * The box each notice stands in, by what the notice says or offers. sonner takes a box's id away with
 * it as it fades, so a notice said again while its last box leaves gets a box of its own.
 */
const standing = new Map<string, string>();
let boxes = 0;

/** The boxes offering an act the person may still take, and the news waiting behind them. */
const offering = new Set<string>();
const waiting = new Map<string, () => void>();

/** The newest act a notice offered to take back. It outlives the notice, and goes when the offer is withdrawn or pressed. */
let newestUndo: { offer: string; box: string; press: () => void } | null = null;

/** `notice`: the offer or the box; a notice that faded has only its offer left. */
function withdrawUndo(notice: string): void {
  if (newestUndo?.offer === notice || newestUndo?.box === notice) newestUndo = null;
}

/** The box whose Undo is the newest one offered, on screen or faded. */
export const newestUndoBox = (): string | null => newestUndo?.box ?? null;

/** Presses the newest Undo a notice offered, as its button would; `false` when there is none. */
export function pressNewestUndo(): boolean {
  if (newestUndo === null) return false;
  const { box, press } = newestUndo;
  takeDown(box);
  press();
  return true;
}

/** A box that starts to leave no longer stands for its notice. */
function left(box: string): void {
  for (const [notice, id] of standing) if (id === box) standing.delete(notice);
  stopOffering(box);
}

/** The news that waited is said once no box offers an act. */
function stopOffering(box: string): void {
  if (!offering.delete(box) || offering.size > 0) return;
  const news = [...waiting.values()];
  waiting.clear();
  for (const say of news) say();
}

function takeDown(box: string): void {
  withdrawUndo(box);
  left(box);
  sonnerToast.dismiss(box);
}

/**
 * An offer in a notice (Undo, Open document) belongs to the folder it was made in, so it leaves when
 * another one opens. What the next folder's own arrival says is newer than `scope` and stays.
 */
export function useOffersLeaveWith(scope: string | null): void {
  const { toasts } = useSonner();
  const stood = useRef<{ scope: string | null; offers: string[] }>({ scope, offers: [] });
  useEffect(() => {
    if (stood.current.scope !== scope) {
      waiting.clear();
      newestUndo = null;
      for (const id of stood.current.offers) takeDown(id);
    }
    stood.current = { scope, offers: toasts.filter((shown) => shown.action).map((shown) => String(shown.id)) };
  }, [scope, toasts]);
}

/** What another notice says while it stands; one shell mounts one such notice. */
let saidElsewhere: string | null = null;

/**
 * While a notice that stays says why nothing works, no toast says `sentence` beside it: one standing
 * leaves, and one that only names it as its reason comes without it.
 */
export function useSaidElsewhere(sentence: string | null): void {
  useEffect(() => {
    if (sentence === null) return undefined;
    saidElsewhere = sentence;
    for (const shown of sonnerToast.getToasts()) if ('title' in shown && shown.title === sentence) takeDown(String(shown.id));
    return () => {
      saidElsewhere = null;
    };
  }, [sentence]);
}

/**
 * Lets the toaster give the focus back before the action runs. sonner returns it to where it was once
 * the focus leaves the toast, so an action that moves it (a row it selects, a field it opens) would
 * lose it again to the old place.
 */
function returnFocus(toast: Element) {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && toast.closest('[data-sonner-toaster]')?.contains(focused)) focused.blur();
}

/** sonner keeps its own store, so a call outside the provider still works. */
export function useToast(): ToastApi {
  const api: ToastApi = {
    show: (
      message: string,
      tone: ToastTone = 'success',
      action?: ToastAction,
      metadata?: ToastMetadata,
    ) => {
      // A repeat of the same tone, message and description refreshes the visible toast; a
      // description keeps two documents' toasts (and their Undo actions) apart.
      const notice =
        metadata?.offer ??
        (metadata?.description ? JSON.stringify([tone, message, metadata.description]) : `${tone}:${message}`);
      if (message === saidElsewhere) return notice;
      waiting.delete(notice);
      if (metadata?.waits && offering.size > 0) {
        waiting.set(notice, () => void api.show(message, tone, action, metadata));
        return notice;
      }
      const description = metadata?.description === saidElsewhere ? undefined : metadata?.description;
      // Measured before the box mounts, so it arrives where it will stay.
      publishToastLane();
      forgetToastMove();
      const replaced = standing.get(notice);
      const id = replaced ?? `notice-${(boxes += 1)}`;
      standing.set(notice, id);
      const isOffer = action !== undefined && !metadata?.waits;
      if (isOffer) offering.add(id);
      if (action?.undoes) newestUndo = { offer: notice, box: id, press: action.onClick };
      else withdrawUndo(notice);
      const options = {
        id,
        // sonner keeps what the box held before unless it is told otherwise.
        ...(replaced ? { action: undefined, description: undefined, duration: undefined } : {}),
        onDismiss: () => {
          left(id);
          metadata?.onClosed?.();
        },
        onAutoClose: () => left(id),
        ...(action ? {
          action: {
            label: action.label,
            onClick: (event: MouseEvent<HTMLButtonElement>) => {
              returnFocus(event.currentTarget);
              // The press takes the box away, so what the action says next needs another one.
              left(id);
              withdrawUndo(id);
              action.onClick();
            },
          },
        } : {}),
        ...(action || tone === 'error' || metadata?.stayMs ? { duration: metadata?.stayMs ?? LONG_TOAST_STAY_MS } : {}),
        ...(description ? { description } : {}),
      };
      switch (tone) {
        case 'error':
          sonnerToast.error(message, options);
          break;
        case 'warning':
          sonnerToast.warning(message, options);
          break;
        case 'info':
          sonnerToast.info(message, options);
          break;
        case 'success':
        default:
          sonnerToast.success(message, options);
      }
      if (!isOffer) stopOffering(id);
      return id;
    },
    dismiss: (id?: string) => {
      if (id !== undefined) {
        waiting.delete(id);
        withdrawUndo(id);
        return takeDown(standing.get(id) ?? id);
      }
      standing.clear();
      offering.clear();
      waiting.clear();
      sonnerToast.dismiss();
    },
  };
  return api;
}
