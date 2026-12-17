import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VAULT_AGENT_PANEL_ID } from '@/shared/config/agent/agent-panel';

import { focusAnswererPicker } from './answerer-focus';

/** jsdom lays nothing out; an element reads as drawn unless it carries `data-undrawn`. */
function drawnUnlessMarked(this: HTMLElement) {
  return (this.hasAttribute('data-undrawn') ? [] : [{}]) as unknown as DOMRectList;
}

let frames: FrameRequestCallback[] = [];
const runFrame = () => frames.shift()?.(0);

beforeEach(() => {
  frames = [];
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(drawnUnlessMarked);
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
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
    focusAnswererPicker('key', 3);
    expect(document.activeElement).toHaveAttribute('data-testid', 'vault-agent-answerer');
    focusAnswererPicker('runtime', 3);
    expect(document.activeElement).toHaveAttribute('data-testid', 'acp-chat-runtime');
  });

  it('waits for a dock drawn a few frames later', () => {
    focusAnswererPicker('key', 3);
    expect(document.activeElement).toBe(document.body);
    document.body.innerHTML = `<div id="${VAULT_AGENT_PANEL_ID}"><button data-testid="vault-agent-answerer">key</button></div>`;
    runFrame();
    expect(document.activeElement).toHaveAttribute('data-testid', 'vault-agent-answerer');
  });

  it("falls back to the dock's close button once the frames run out, and never focuses an inert or undrawn picker", () => {
    document.body.innerHTML = `
      <div inert><div id="${VAULT_AGENT_PANEL_ID}"><button data-testid="vault-agent-answerer">key</button></div></div>
      <button data-testid="vault-agent-panel-close">close</button>`;
    focusAnswererPicker('key', 1);
    expect(document.activeElement).toBe(document.body);
    runFrame();
    expect(document.activeElement).toHaveAttribute('data-testid', 'vault-agent-panel-close');
  });
});
