import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Open Tab-trapping surfaces, oldest first. Only the last one answers Tab and Escape: two traps would
 * fight over one Tab, and one Escape would close a question and the form it asks about.
 */
const openTabTraps: symbol[] = [];

/** A hidden control takes no focus; where the browser cannot tell (jsdom), every control counts as shown. */
function isShown(element: HTMLElement): boolean {
  return typeof element.checkVisibility === "function" ? element.checkVisibility() : true;
}

/** Tab enters a radio group at its checked radio only; arrows move inside it. */
function isPassedRadio(element: HTMLElement, container: HTMLElement): boolean {
  if (!(element instanceof HTMLInputElement) || element.type !== "radio" || element.checked || !element.name) return false;
  return container.querySelector(`input[type="radio"][name="${CSS.escape(element.name)}"]:checked`) !== null;
}

/**
 * Where Tab goes from focus that is on none of the dialog's controls (the container, a row with
 * `tabIndex={-1}`, the page behind): the next control after it in document order, or the previous
 * one for Shift+Tab, wrapping. O(controls).
 */
function nextFromOutsideTheList(items: readonly HTMLElement[], active: Element | null, container: HTMLElement, backwards: boolean): HTMLElement {
  if (!active || active === container || !container.contains(active)) return backwards ? items.at(-1)! : items[0]!;
  const after = (item: HTMLElement) => Boolean(active.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING);
  if (backwards) return [...items].reverse().find((item) => !after(item)) ?? items.at(-1)!;
  return items.find(after) ?? items[0]!;
}

interface UseDialogFocusTrapOptions {
  open: boolean;
  onEscape?: () => void;
  /** `none` when the content focuses a control itself; the container holds focus until it does. */
  initialFocus?: "container" | "first" | "none";
  restoreFocus?: boolean;
  /**
   * A non-modal surface passes `false`: trapping focus while the outside is live locks keyboard
   * users out (WAI-ARIA). The settings dock is one.
   */
  trapTab?: boolean;
}

/** Modal focus contract shared by product overlays: focus moves in on open, Tab/Shift+Tab stay inside, Escape is optionally consumed, and the exact opener gets focus back on close. */
export function useDialogFocusTrap<T extends HTMLElement>({
  open,
  onEscape,
  initialFocus = "container",
  restoreFocus = true,
  trapTab = true,
}: UseDialogFocusTrapOptions): RefObject<T | null> {
  const containerRef = useRef<T | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onEscapeRef = useRef(onEscape);

  useLayoutEffect(() => {
    onEscapeRef.current = onEscape;
  }, [onEscape]);

  /*
   * A layout effect, so focus and Escape move in with the commit that shows the surface. A passive
   * effect runs after the paint: a key pressed between the two went to the opener, and the panel
   * behind closed along with the dialog.
   */
  useLayoutEffect(() => {
    if (!open) return undefined;
    const container = containerRef.current;
    if (!container) return undefined;

    /*
     * A child that focused itself during commit (`autoFocus`) is already inside the container; it is
     * never the opener, or close would restore focus to an element that unmounts with the dialog.
     */
    const active = document.activeElement;
    if (active instanceof HTMLElement && !container.contains(active)) previousFocusRef.current = active;

    const focusables = () =>
      Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (element) =>
          !element.hasAttribute("disabled") &&
          element.getAttribute("aria-hidden") !== "true" &&
          !element.closest("[inert]") &&
          !isPassedRadio(element, container) &&
          isShown(element),
      );

    if (initialFocus === "first") {
      (focusables()[0] ?? container).focus({ preventScroll: true });
    } else if (initialFocus === "container" || !container.contains(active)) {
      container.focus({ preventScroll: true });
    }

    const trapId = Symbol('tab-trap');
    if (trapTab) openTabTraps.push(trapId);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && onEscapeRef.current) {
        if (trapTab && openTabTraps.at(-1) !== trapId) return;
        event.preventDefault();
        event.stopPropagation();
        onEscapeRef.current();
        return;
      }
      if (event.key !== "Tab" || !trapTab || event.defaultPrevented) return;
      if (openTabTraps.at(-1) !== trapId) return;

      /*
       * Every Tab is moved here, not only the wrap: WebKit leaves buttons out of Tab order unless
       * the person turned "Press Tab to highlight each item" on, which strands focus on the first.
       */
      event.preventDefault();
      const items = focusables();
      if (items.length === 0) {
        container.focus({ preventScroll: true });
        return;
      }
      const active = document.activeElement;
      const at = active instanceof HTMLElement ? items.indexOf(active) : -1;
      (at === -1
        ? nextFromOutsideTheList(items, active, container, event.shiftKey)
        : items[(at + (event.shiftKey ? -1 : 1) + items.length) % items.length]!
      ).focus({ preventScroll: true });
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      const trapAt = openTabTraps.indexOf(trapId);
      if (trapAt >= 0) openTabTraps.splice(trapAt, 1);
    };
  }, [initialFocus, open, trapTab]);

  /* Passive: React puts back whatever focus moved while it commits, so a layout cleanup could not return it. */
  useEffect(() => {
    if (!open || !restoreFocus || !containerRef.current) return undefined;
    return () => {
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previous?.isConnected) {
        previous.focus({ preventScroll: true });
        return;
      }
      /**
       * Never drop to `body` when the opening control is gone: the button that opens the shortcut sheet
       * unmounts while the sheet is open, so focus returns to the start of `<main>` rather than the top of
       * the document.
       */
      const main = document.querySelector<HTMLElement>("main#main");
      if (main) main.focus({ preventScroll: true });
    };
  }, [open, restoreFocus]);

  return containerRef;
}
