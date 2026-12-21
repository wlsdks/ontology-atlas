import { cleanup, render } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';

import { AskBlock, type AskActions } from './AskBlock';

const HEREDOC = "API_TOKEN=marker cat > x <<'E'\nhi\nE";
const actions: AskActions = { answers: new Map(), onAnswer: () => undefined, onOpenThere: () => undefined, claimFocus: () => false };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The row's line as layout would size it: `overflow` px of it beyond the box, down or across. */
function layOut({ down, across }: { down: number; across: number }) {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(20);
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(20 + down);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(400 + across);
}

const PUSH = ['git', 'push', '--force', 'origin', 'main'];
const commandAsk = (choices: string[]) => ({
  ask: {
    kind: 'atlas', waitKey: 's:2', question: { kind: 'command' }, command: PUSH.join(' '), path: null, notCommitted: null, choices, openThere: false, sinceMs: 0,
    line: { words: PUSH, full: PUSH.join(' '), description: null, scriptLines: null, kind: null },
  },
}) as unknown as RunningAgent;
const pathAsk = {
  ask: { kind: 'atlas', waitKey: 's:3', question: { kind: 'outsideAccess' }, line: null, command: null, path: '/Users/someone/far/away/secrets.txt', notCommitted: null, choices: ['allow_once', 'reject_once'], openThere: false, sinceMs: 0 },
} as unknown as RunningAgent;

function show(agent: RunningAgent) {
  return render(
    <IntlProvider locale="en" messages={en}>
      <AskBlock agent={agent} actions={actions} name={null} />
    </IntlProvider>,
  ).container;
}

describe('AskBlock', () => {
  it('shows no command text before Rust has read it, so a secret in it never shows', () => {
    const agent = {
      ask: { kind: 'atlas', waitKey: 's:1', question: { kind: 'command' }, line: null, command: HEREDOC, path: null, notCommitted: null, choices: [], openThere: true, sinceMs: 0 },
    } as unknown as RunningAgent;
    const { container } = render(
      <IntlProvider locale="en" messages={en}>
        <AskBlock agent={agent} actions={actions} name={null} />
      </IntlProvider>,
    );
    expect(container.textContent).not.toContain('marker');
    expect(container.textContent).not.toContain('API_TOKEN');
    expect(container.querySelector('[data-testid="running-ask-allow"]')).toBeNull();
    expect(container.querySelector('[data-testid="running-ask-open-there"]')).not.toBeNull();
  });

  it('offers Allow for a whole command the row shows to its last word', () => {
    layOut({ down: 0, across: 0 });
    const row = show(commandAsk(['allow_once', 'reject_once']));
    expect(row.querySelector('[data-testid="running-ask-allow"]')).not.toBeNull();
    expect(row.querySelector('[data-testid="running-ask-open-there"]')).toBeNull();
  });

  it('sends a whole command to its conversation when the row hides its last words', () => {
    layOut({ down: 20, across: 0 });
    const row = show(commandAsk(['allow_once', 'reject_once']));
    expect(row.querySelector('[data-testid="running-ask-allow"]')).toBeNull();
    expect(row.querySelector('[data-testid="running-ask-deny"]')).toBeNull();
    expect(row.querySelector('[data-testid="running-ask-open-there"]')).not.toBeNull();
  });

  it('sends a read outside the folder to its conversation when the row cuts its path', () => {
    layOut({ down: 0, across: 120 });
    const row = show(pathAsk);
    expect(row.querySelector('[data-testid="running-ask-allow"]')).toBeNull();
    expect(row.querySelector('[data-testid="running-ask-open-there"]')).not.toBeNull();
  });
});
