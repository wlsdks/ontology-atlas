import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';

import { monitorOf } from '@/widgets/work-monitor/model/monitor.fixture';
import type { MonitorActions } from '@/widgets/work-monitor';
import type { AtlasAsk } from './ask-words';
import { ANSWER_GUARD_MS } from '@/widgets/work-monitor/ui/ask/use-answer-guard';
import { WaitCard } from './WaitCard';

const PUSH = ['git', 'push', '--force', 'origin', 'main'];
const askOf = (patch: Partial<AtlasAsk> = {}): AtlasAsk => ({
  kind: 'atlas', waitKey: 's:1', question: { kind: 'command' }, command: PUSH.join(' '), path: null, notCommitted: null,
  choices: ['allow_once', 'reject_once'], openThere: true, folder: '/repo', sinceMs: 0,
  line: { words: PUSH, full: PUSH.join(' '), description: null, scriptLines: null, kind: null },
  ...patch,
});

/** A command box of `down` px more text than it shows, or a word `across` px wider than it. */
function layOut({ down = 0, across = 0 }) {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(40);
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(40 + down);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(360);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(360 + across);
}
let top = 0;
let sent: [string, string][] = [];
const actionsOf = (patch: Partial<MonitorActions> = {}): MonitorActions => ({ ...monitorOf().actions, onAnswer: (key, choice) => {
    sent.push([key, choice]);
    return { choice, response: 'sent' };
  }, ...patch });
const card = (ask: AtlasAsk, actions = actionsOf()) => (
  <IntlProvider locale="en" messages={en}>
    <WaitCard ask={ask} actions={actions} seeCommits={null} />
  </IntlProvider>
);
const allow = () => screen.getByTestId('running-ask-allow');
const press = (button: HTMLElement) => {
  fireEvent.pointerDown(button);
  fireEvent.click(button);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
  top = 100;
  sent = [];
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(20, top, 300, 32));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it.each([
  [{ changes: 1, files: ['a.md'], isWhole: true }, 'It wants to change a file in this folder'],
  [{ changes: 1, files: ['a.md', 'b.md'], isWhole: true }, 'It wants to change 2 files in this folder'],
  [{ changes: 3, files: ['a.md'], isWhole: false }, 'It wants to make 3 changes'],
])('counts what a card holds: %o', (held, question) => {
  render(card(askOf({ question: { kind: 'card', action: 'edit', target: held.files.join(', '), card: held }, command: null, line: null, choices: [], openThere: true })));
  expect(screen.getByTestId('running-ask-question').textContent).toBe(question);
  expect(screen.getByTestId('running-ask-command').textContent).toBe(held.files.join(', '));
});

describe('a press answers only what the person can have seen', () => {
  it('is ignored under 500 ms after the card appeared, and answers the drawn request once after it', () => {
    render(card(askOf()));
    vi.advanceTimersByTime(ANSWER_GUARD_MS - 1);
    press(allow());
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(101);
    press(allow());
    expect(sent).toEqual([['s:1', 'allow_once']]);
  });

  it('is ignored when it began too early, however late it is let go', () => {
    render(card(askOf()));
    vi.advanceTimersByTime(400);
    fireEvent.pointerDown(allow());
    vi.advanceTimersByTime(1000);
    fireEvent.click(allow());
    expect(sent).toEqual([]);
  });

  it.each<[string, Partial<AtlasAsk>]>([
    ['another request', { waitKey: 's:2' }],
    ['another command of the same request', { line: { ...askOf().line!, words: ['git', 'push', 'origin', 'next'] } }],
    ['another count of files left behind', { question: { kind: 'push', count: 2, remote: 'origin' }, notCommitted: 4 }],
  ])('waits again under %s on the same button', (_, change) => {
    const { rerender } = render(card(askOf()));
    vi.advanceTimersByTime(2000);
    rerender(card(askOf(change)));
    press(allow());
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(600);
    press(allow());
    expect(sent).toEqual([[change.waitKey ?? 's:1', 'allow_once']]);
  });

  it('waits again when the card moved, also without a new render, and not when it stayed', () => {
    const { rerender } = render(card(askOf()));
    vi.advanceTimersByTime(2000);
    top = 180;
    press(allow());
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(600);
    rerender(card(askOf()));
    press(allow());
    expect(sent).toHaveLength(1);
  });

  it('takes no key held down from before, and one new press of Enter', () => {
    render(card(askOf()));
    fireEvent.keyDown(allow(), { key: 'Enter' });
    vi.advanceTimersByTime(600);
    // The browser turns a repeated Enter into a click unless the page prevents it.
    expect(fireEvent.keyDown(allow(), { key: 'Enter', repeat: true })).toBe(false);
    expect(sent).toEqual([]);
    fireEvent.keyDown(allow(), { key: 'Enter' });
    fireEvent.click(allow());
    expect(sent).toHaveLength(1);
  });

  it('waits again when the page itself moved focus to Deny', () => {
    let free = false;
    const actions = actionsOf({ claimFocus: () => free });
    const { rerender } = render(card(askOf({ choices: [] }), actions));
    vi.advanceTimersByTime(2000);
    free = true;
    rerender(card(askOf(), actions));
    const deny = screen.getByTestId('running-ask-deny');
    expect(document.activeElement).toBe(deny);
    fireEvent.keyDown(deny, { key: 'Enter' });
    fireEvent.click(deny);
    expect(sent).toEqual([]);
  });
});

describe('what a card may answer here', () => {
  it('shows no command text before Rust has read it, so a secret in it never shows', () => {
    const { container } = render(card(askOf({ line: null, command: "API_TOKEN=marker cat > x <<'E'\nhi\nE", choices: [] })));
    expect(container.innerHTML).not.toContain('marker');
    expect(screen.queryByTestId('running-ask-allow')).toBeNull();
    expect(screen.queryByTestId('running-ask-open-there')).not.toBeNull();
  });

  const outside = (words: string[], full: string | null, tool = 'Bash') =>
    ({ kind: 'outside', tool: 'claudeCode', waitsFor: 'approval', sinceMs: 0, question: null, push: null, terminal: null, folder: '/repo', step: { step: { tool, line: { words, full, description: null, scriptLines: null, kind: null } } } }) as unknown as AtlasAsk;

  it('says that more follows where a command is shown in part, and nothing where all of it is there', () => {
    const { rerender, unmount } = render(card(outside(['npm', 'publish', '--dry-run'], 'npm publish --dry-run && rm -rf dist')));
    expect(screen.getByTestId('running-ask-goes-on')).toHaveTextContent(en.workStatus.ask.commandGoesOn);
    rerender(card(outside(['npm', 'publish', '--dry-run'], 'npm  publish --dry-run')));
    expect(screen.queryByTestId('running-ask-goes-on')).toBeNull();
    unmount();
    layOut({ down: 20 });
    render(card(outside(['git', 'log'], 'git log')));
    expect(screen.queryByTestId('running-ask-goes-on')).not.toBeNull();
  });

  it('names the file an outside agent waits to write', () => {
    const { container } = render(card(outside(['src/pay/total.ts'], null, 'Write')));
    expect(container).toHaveTextContent('Wants to change total.ts');
  });

  it('names the folder to open, with no door, when the request\u2019s own conversation cannot open from here', () => {
    render(card(askOf({ choices: [], openThere: false, folder: '/repo/.claude/worktrees/b' })));
    expect(screen.queryByTestId('running-ask-open-there')).toBeNull();
    expect(screen.queryByTestId('running-ask-allow')).toBeNull();
    expect(screen.getByTestId('running-ask-where')).toHaveTextContent('Open this folder in Atlas to answer');
    expect(screen.getByTitle('/repo/.claude/worktrees/b')).toBeInTheDocument();
  });

  it('offers Allow for a command it shows to its last word', () => {
    layOut({});
    render(card(askOf()));
    expect(screen.getByTestId('running-ask-command').textContent).toBe(PUSH.join(' '));
    expect(allow()).not.toBeNull();
    expect(screen.queryByTestId('running-ask-open-there')).toBeNull();
  });

  it.each<[string, { down?: number; across?: number }, Partial<AtlasAsk>]>([
    ['the last words of a command', { down: 20 }, {}],
    ['the end of a long word in a command', { across: 120 }, {}],
    ['the end of a path outside the folder', { across: 120 }, { line: null, question: { kind: 'outsideAccess' }, path: '/sample/far/away/notes.txt' }],
  ])('sends a request to its conversation when it hides %s', (_, hidden, request) => {
    layOut(hidden);
    render(card(askOf(request)));
    expect(screen.queryByTestId('running-ask-allow')).toBeNull();
    expect(screen.queryByTestId('running-ask-deny')).toBeNull();
    expect(screen.queryByTestId('running-ask-open-there')).not.toBeNull();
  });

  it('says what an answer did, and offers both again when it could not be sent', () => {
    const { rerender } = render(card(askOf(), actionsOf({ answers: new Map([['s:1', { choice: 'allow_once', response: 'answeredThere' }]]) })));
    expect(screen.getByRole('status').textContent).toBe('Already answered in its conversation. Nothing was sent.');
    expect(screen.queryByTestId('running-ask-allow')).toBeNull();
    rerender(card(askOf(), actionsOf({ answers: new Map([['s:1', { choice: 'allow_once', response: 'failed' }]]) })));
    expect(allow()).not.toBeNull();
  });
});

it('writes a command in full where it has a pane of its own, unless even that may be cut', () => {
  const long = `curl ${'x'.repeat(300)}`;
  const line = { words: ['curl'], full: long, description: null, scriptLines: null, kind: null };
  const drawn = (ask: AtlasAsk) => (
    <IntlProvider locale="en" messages={en}>
      <WaitCard ask={ask} actions={actionsOf()} seeCommits={null} whole />
    </IntlProvider>
  );
  const { rerender } = render(drawn(askOf({ line })));
  expect(screen.getByTestId('running-ask-command').textContent).toBe(long);
  rerender(drawn(askOf({ line: { ...line, full: 'x'.repeat(4096) } })));
  expect(screen.getByTestId('running-ask-command').textContent).toBe('curl');
});
