import {
  useEffectEvent,
  useLayoutEffect,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';

import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';

/**
 * One Escape, one answer. Whatever opens over a screen registers here while it is open, and this is
 * the only Escape listener on the window: the newest open layer answers, and nothing behind it hears
 * the key. What a screen does with Escape itself (let a selection go, leave a page) registers with
 * `useScreenEscape` and answers when no layer is open. A field, a list or a row that cancels
 * something of its own on Escape handles it in its own `onKeyDown` and stops the event there.
 * `escape-listeners.contract.test.ts` refuses an Escape listener on the window or document elsewhere.
 */

/** Answers one Escape. `false` leaves the key, with nothing done, to whatever is open behind. */
export type EscapeAnswer = (event: KeyboardEvent) => boolean | void;

interface Listener {
  answer: EscapeAnswer;
  /** The press starts on a control of this layer, which may cancel something of its own first. */
  holds: (target: EventTarget | null) => boolean;
  /** Back closes it though it is no modal. */
  closesOnBack?: boolean;
}

/** Oldest first; the last one is in front. Every screen listener is behind every layer. */
const screens: Listener[] = [];
const layers: Listener[] = [];

const onlyHidAHint = new WeakSet<Event>();

/** A hint that hides on Escape is not a layer: what it stands on still answers the same press. */
export function keepEscapeForTheLayer(event: KeyboardEvent): void {
  onlyHidAHint.add(event);
}

function isEscapePress(event: KeyboardEvent): boolean {
  return event.key === 'Escape' && !isImeComposing(event);
}

function takes(listener: Listener, event: KeyboardEvent): boolean {
  if (listener.answer(event) === false) return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
}

/**
 * Before any control hears the press: one that starts outside the front layer goes straight to it.
 * WebKit leaves the keyboard on the page behind when a layer is opened by a press.
 */
function answerPressFromBehind(event: KeyboardEvent): void {
  if (!isEscapePress(event)) return;
  for (const layer of layers.toReversed()) {
    if (layer.holds(event.target) || takes(layer, event)) return;
  }
}

/** After the controls inside the front layer, or on a screen with no layer, have had the press. */
function answerUnusedPress(event: KeyboardEvent): boolean {
  if (!isEscapePress(event)) return false;
  if (event.defaultPrevented && !onlyHidAHint.has(event)) return false;
  return [...screens, ...layers].toReversed().some((listener) => takes(listener, event));
}

/**
 * `onKeyDown` for the root of a layer drawn inside components that listen for Escape themselves:
 * React hands them the press before the window hears it, through a portal too.
 */
export function answerEscapeInLayer(event: ReactKeyboardEvent): void {
  if (answerUnusedPress(event.nativeEvent)) event.stopPropagation();
}

const layerWatchers = new Set<() => void>();
const tellLayerWatchers = () => layerWatchers.forEach((watcher) => watcher());

export function subscribeOpenLayers(watcher: () => void): () => void {
  layerWatchers.add(watcher);
  return () => layerWatchers.delete(watcher);
}

export const hasOpenLayer = (): boolean => layers.length > 0;

/** A modal whose own opening is a step of the address (`data-opened-by-address`) closes by that step. */
export const modalStands = (): boolean => standingModal() !== null;

export const standingModal = (): Element | null => document.querySelector('[aria-modal="true"]:not([data-opened-by-address]):not([inert], [inert] *)');

/**
 * Back while a modal, or a layer that asked for it, stands over the screen closes the front layer, as
 * Escape does, and the screen behind stays where it is. False when neither stands or no layer answers.
 */
export function closeFrontLayerOnBack(): boolean {
  if (!modalStands() && layers.at(-1)?.closesOnBack !== true) return false;
  const press = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
  return layers.toReversed().some((layer) => takes(layer, press));
}

function listen(to: Listener[], listener: Listener): () => void {
  if (screens.length + layers.length === 0) {
    window.addEventListener('keydown', answerPressFromBehind, true);
    window.addEventListener('keydown', answerUnusedPress);
  }
  to.push(listener);
  tellLayerWatchers();
  return () => {
    to.splice(to.indexOf(listener), 1);
    tellLayerWatchers();
    if (screens.length + layers.length > 0) return;
    window.removeEventListener('keydown', answerPressFromBehind, true);
    window.removeEventListener('keydown', answerUnusedPress);
  };
}

interface EscapeLayerOptions {
  open: boolean;
  onEscape: EscapeAnswer;
  /**
   * The layer's own regions, when a control inside may answer Escape first (a list folds, a field
   * lets its edit go). Without them the layer answers before any control does. A layer whose regions
   * are all gone or inert (a panel put away with its state kept) leaves the key.
   */
  within?: readonly RefObject<Element | null>[];
  /** Back closes it too, where a modal does so by itself: for a form or a long list that covers the page. */
  closesOnBack?: boolean;
}

/**
 * Escape for a surface that opens over a screen: a dialog, menu, popover, sheet or drawer. It
 * listens from the commit that shows the surface, so a press between that commit and the paint
 * does not reach what is behind.
 */
export function useEscapeLayer({ open, onEscape, within, closesOnBack }: EscapeLayerOptions): void {
  const answer = useEffectEvent((event: KeyboardEvent) => {
    const outOfReach = within?.every((region) => !region.current || region.current.closest('[inert]') !== null);
    return outOfReach ? false : onEscape(event);
  });
  const holds = useEffectEvent(
    (target: EventTarget | null) =>
      target instanceof Node && Boolean(within?.some((region) => region.current?.contains(target))),
  );
  useLayoutEffect(() => {
    if (!open) return undefined;
    return listen(layers, { answer: (event) => answer(event), holds: (target) => holds(target), closesOnBack });
  }, [open, closesOnBack]);
}

/** Escape for a screen's own state, answered only while nothing is open over the screen. */
export function useScreenEscape(active: boolean, onEscape: EscapeAnswer): void {
  const answer = useEffectEvent(onEscape);
  useLayoutEffect(() => {
    if (!active) return undefined;
    return listen(screens, { answer: (event) => answer(event), holds: () => true });
  }, [active]);
}
