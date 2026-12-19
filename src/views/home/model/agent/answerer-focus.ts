import { VAULT_AGENT_PANEL_ID } from "@/shared/config/agent/agent-panel";

/** Which dock the picker just opened, so its picker takes focus once drawn. */
export interface AnswererFocusRequest {
  dock: "runtime" | "key";
  nonce: number;
}

const PICKER_SELECTOR: Record<AnswererFocusRequest["dock"], string> = {
  key: `#${VAULT_AGENT_PANEL_ID} [data-testid="vault-agent-answerer"]`,
  runtime: '[data-agent-dock-frame] [data-testid="acp-chat-runtime"]',
};
/** The dock's own close button, when its picker is not drawn (a narrow dock hides it). */
const FALLBACK_SELECTOR: Record<AnswererFocusRequest["dock"], string> = {
  key: '[data-testid="vault-agent-panel-close"]',
  runtime: '[data-agent-dock-frame] [data-testid="analysis-workbench-close"]',
};

function focusable(selector: string): HTMLElement | null {
  const element = document.querySelector<HTMLElement>(selector);
  return element && !element.closest("[inert]") && element.getClientRects().length > 0 ? element : null;
}

/**
 * Puts focus on the newly shown dock's picker, so a second key press after a pick lands there. A dock
 * drawn later is waited for as the page changes; while the picker is not drawn (a narrow dock hides
 * it) the dock's close button holds focus. The person's next key or pointer press ends the wait, so
 * focus never moves later than their own next action. Returns a function that stops waiting.
 */
export function focusAnswererPicker(dock: AnswererFocusRequest["dock"]): () => void {
  let holding = false;
  const attempt = () => {
    const picker = focusable(PICKER_SELECTOR[dock]);
    if (picker) {
      picker.focus({ preventScroll: true });
      return true;
    }
    const fallback = holding ? null : focusable(FALLBACK_SELECTOR[dock]);
    if (fallback) {
      fallback.focus({ preventScroll: true });
      holding = true;
    }
    return false;
  };
  if (attempt()) return () => {};
  const observer = new MutationObserver(() => {
    if (attempt()) stop();
  });
  function stop() {
    observer.disconnect();
    window.removeEventListener("keydown", stop, true);
    window.removeEventListener("pointerdown", stop, true);
  }
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["inert", "hidden", "class", "style", "data-state"],
  });
  window.addEventListener("keydown", stop, true);
  window.addEventListener("pointerdown", stop, true);
  return stop;
}
