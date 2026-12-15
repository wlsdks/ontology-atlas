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
 * Puts focus on the newly shown dock's picker, so a second key press after a pick lands there; a
 * dock drawn a few frames later is waited for. Returns a function that stops waiting.
 */
export function focusAnswererPicker(dock: AnswererFocusRequest["dock"], maxFrames: number): () => void {
  let frame = 0;
  let framesLeft = maxFrames;
  const attempt = () => {
    const target = focusable(PICKER_SELECTOR[dock]) ?? (framesLeft === 0 ? focusable(FALLBACK_SELECTOR[dock]) : null);
    if (target) {
      target.focus({ preventScroll: true });
      return;
    }
    if (framesLeft === 0) return;
    framesLeft -= 1;
    frame = window.requestAnimationFrame(attempt);
  };
  attempt();
  return () => window.cancelAnimationFrame(frame);
}
