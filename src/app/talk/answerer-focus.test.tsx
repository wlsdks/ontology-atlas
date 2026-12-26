import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VAULT_AGENT_PANEL_ID } from '@/shared/config/agent/agent-panel';

import { focusAnswererPicker } from './answerer-focus';

/** jsdom lays nothing out; an element reads as drawn unless it carries `data-undrawn`. */
function drawnUnlessMarked(this: HTMLElement) {
  return (this.hasAttribute('data-undrawn') ? [] : [{}]) as unknown as DOMRectList;
}

/** Lets the page's mutation records reach the wait. */
const mutationsDelivered = () => new Promise<void>((resolve) => queueMicrotask(resolve));

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(drawnUnlessMarked);
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('focusAnswererPicker', () => {
  it('puts focus on the picker of the dock a pick just opened, so the next key lands there', () => {
    document.body.innerHTML = `
      <div data-agent-dock-frame><button data-testid="acp-chat-runtime">runtime</button></div>
      <div id="${VAULT_AGENT_PANEL_ID}"><button data-testid="vault-agent-answerer">key</button></div>`;
    focusAnswererPicker('key');
    expect(document.activeElement).toHaveAttribute('data-testid', 'vault-agent-answerer');
    focusAnswererPicker('runtime');
    expect(document.activeElement).toHaveAttribute('data-testid', 'acp-chat-runtime');
  });

  it('waits for a dock drawn later, however many frames it takes, and stops at the next key', async () => {
    const stop = focusAnswererPicker('key');
    expect(document.activeElement).toBe(document.body);
    document.body.innerHTML = `<div id="${VAULT_AGENT_PANEL_ID}"><button data-testid="vault-agent-answerer">key</button></div>`;
    await mutationsDelivered();
    expect(document.activeElement).toHaveAttribute('data-testid', 'vault-agent-answerer');
    stop();

    (document.activeElement as HTMLElement).blur();
    focusAnswererPicker('runtime');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    document.body.innerHTML = `<div data-agent-dock-frame><button data-testid="acp-chat-runtime">runtime</button></div>`;
    await mutationsDelivered();
    expect(document.activeElement).toBe(document.body);
  });

  it("holds focus on the dock's close button while its picker is not drawn, and never focuses an inert or undrawn picker", async () => {
    document.body.innerHTML = `
      <div inert><div id="${VAULT_AGENT_PANEL_ID}"><button data-testid="vault-agent-answerer">key</button></div></div>
      <button data-testid="vault-agent-panel-close">close</button>`;
    const stop = focusAnswererPicker('key');
    expect(document.activeElement).toHaveAttribute('data-testid', 'vault-agent-panel-close');
    document.querySelector('[inert]')!.removeAttribute('inert');
    await mutationsDelivered();
    expect(document.activeElement).toHaveAttribute('data-testid', 'vault-agent-answerer');
    stop();
  });
});
