import { cleanup, render } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it } from 'vitest';

import en from '../../../../../messages/en.json';
import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';

import { AskBlock, type AskActions } from './AskBlock';

const HEREDOC = "API_TOKEN=marker cat > x <<'E'\nhi\nE";
const actions: AskActions = { answers: new Map(), onAnswer: () => undefined, onOpenThere: () => undefined, claimFocus: () => false };

afterEach(cleanup);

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
});
