import type { AnswererFocusRequest } from "@/widgets/acp-chat-panel";
import { VAULT_AGENT_PANEL_ID } from "@/shared/config/agent/agent-panel";
import { focusWhenDrawn } from "@/shared/lib/focus-intent/focus-when-drawn";

const PICKER_SELECTOR: Record<AnswererFocusRequest["dock"], string> = {
  key: `#${VAULT_AGENT_PANEL_ID} [data-testid="vault-agent-answerer"]`,
  runtime: '[data-agent-dock-frame] [data-testid="acp-chat-runtime"]',
};
function focusable(selector: string): HTMLElement | null {
  const element = document.querySelector<HTMLElement>(selector);
  return element && !element.closest("[inert]") && element.getClientRects().length > 0 ? element : null;
}

/**
 * Puts focus on the newly shown dock's picker, so a second key press after a pick lands there. A dock
 * drawn later is waited for as the page changes. The person's next key or pointer press ends the wait, so
 * focus never moves later than their own next action. Returns a function that stops waiting.
 */
export function focusAnswererPicker(dock: AnswererFocusRequest["dock"]): () => void {
  return focusWhenDrawn(document.body, () => {
    const picker = focusable(PICKER_SELECTOR[dock]);
    picker?.focus({ preventScroll: true });
    return picker !== null;
  });
}
