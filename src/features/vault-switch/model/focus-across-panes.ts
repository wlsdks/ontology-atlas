import { focusWithoutTooltip } from '@/shared/ui/hints/tooltip';

/**
 * A switch swaps the page for the opening pane and back, and each pane draws its own chip or tabs: one
 * that held focus as it left hands it to the next that mounts, unless the person presses a key
 * or the pointer first, so focus never moves later than their own next action.
 */
let focusPasses = false;

export function passFocusToNextPane() {
  if (focusPasses) return;
  focusPasses = true;
  const drop = () => {
    focusPasses = false;
    window.removeEventListener('keydown', drop, true);
    window.removeEventListener('pointerdown', drop, true);
  };
  window.addEventListener('keydown', drop, true);
  window.addEventListener('pointerdown', drop, true);
}

export function takePassedFocus(node: HTMLElement) {
  if (!focusPasses) return;
  focusPasses = false;
  const active = document.activeElement;
  if (!active || active === document.body) focusWithoutTooltip(node, { preventScroll: true });
}
