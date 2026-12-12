import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';
import type { HarnessImprove } from '@/entities/harness-improve';
import type { HarnessImproveState } from '@/shared/lib/harness-improve/tauri-harness-improve';

import { BIG_OUTPUT_PROPOSAL, improveStateFixture, keptFixture } from './improve-state.fixture';

const bridge = vi.hoisted(() => ({ setEnabled: vi.fn(() => Promise.resolve()), setInterval: vi.fn(() => Promise.resolve()) }));
vi.mock('@/shared/lib/harness-improve/tauri-harness-improve', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/harness-improve/tauri-harness-improve')>()),
  setHarnessImproveEnabled: bridge.setEnabled,
  setHarnessImproveInterval: bridge.setInterval,
}));

const { HarnessImproveView } = await import('./HarnessImproveView');

const REPO = '/Users/probe/storefront';

function improveWith(load: HarnessImprove['load']): HarnessImprove {
  return {
    load,
    actions: {
      keep: vi.fn(() => Promise.resolve(keptFixture({ keepId: 'keep-9', kind: 'longSession', file: 'atlas-long-session.md' }))),
      undo: vi.fn(() => Promise.resolve()),
      dismiss: vi.fn(() => Promise.resolve()),
      restore: vi.fn(() => Promise.resolve()),
      chooseMemoryFolder: vi.fn(() => Promise.resolve()),
      checkNow: vi.fn(() => Promise.resolve()),
      noticeShown: vi.fn(() => Promise.resolve()),
      reload: vi.fn(),
    },
  };
}

/** `now` is the component clock; `locale` picks the catalogue. */
function mount(state: HarnessImproveState, { now, locale = 'en' }: { now?: number; locale?: 'en' | 'ko' } = {}) {
  const improve = improveWith({ status: 'ready', state });
  const onNoticeRendered = vi.fn();
  const tree = (current: HarnessImprove) => (
    <IntlProvider locale={locale} messages={locale === 'ko' ? ko : en} timeZone="UTC" now={now === undefined ? undefined : new Date(now)}>
      <HarnessImproveView repoRoot={REPO} improve={current} onNoticeRendered={onNoticeRendered} />
    </IntlProvider>
  );
  const view = render(tree(improve));
  const rerender = (next: HarnessImproveState) => view.rerender(tree({ ...improve, load: { status: 'ready', state: next } }));
  return { improve, rerender, onNoticeRendered };
}

const NEVER_CHECKED = { kind: 'never', done: 0, total: 0, checkedAtMs: null } as const;

/** Opens the proposal at `index` by its head, as a press does, and returns its card. */
function openProposal(index: number) {
  const card = proposals()[index]!;
  fireEvent.click(within(card).getByTestId('harness-improve-proposal-toggle'));
  return card;
}

const proposals = () => screen.getAllByTestId('harness-improve-proposal');

afterEach(() => {
  bridge.setEnabled.mockClear();
  bridge.setInterval.mockClear();
});

/** Opens the popover behind a trigger, as a press does, and returns its panel. */
function openPopover(trigger: string) {
  fireEvent.click(screen.getByTestId(trigger));
  return screen.getByTestId(trigger === 'harness-improve-interval' ? 'harness-improve-interval-panel' : `${trigger}-panel`);
}

describe('proposals', () => {
  it('opens the first proposal with its problem, evidence, the two files Keep writes and what it costs at session start', () => {
    mount(improveStateFixture());
    const [first, second] = proposals();
    expect(within(first!).getByTestId('harness-improve-problem')).toHaveTextContent(
      '4 of 11 sessions grew past 150K tokens of context or 15 messages from you; the largest reached 334K over 21 messages.',
    );
    expect(first).toHaveTextContent('A note can only make the agent suggest a new session');
    expect(first).toHaveTextContent('14% of your context tokens in the last 7 days · 1M');
    expect(first).toHaveTextContent('Session 3f2a9c01');
    expect(within(first!).getByTestId('harness-improve-preview-note')).toHaveTextContent('name: New task, new session');
    expect(within(first!).getByTestId('harness-improve-preview-index')).toHaveTextContent(
      '- [New task, new session](atlas-long-session.md) — Suggest a new session or /clear',
    );
    expect(first).toHaveTextContent('+132 bytes at every session start');
    expect(first).toHaveTextContent('Only you · Claude Code memory on this Mac, not committed');
    expect(first).toHaveTextContent('After you keep it, Atlas compares this figure');
    expect(within(second!).getByTestId('harness-improve-proposal-toggle')).toHaveAttribute('aria-expanded', 'false');
  });

  it('counts the starting point on a proposal that can be kept before it is measured', () => {
    mount(improveStateFixture({ proposals: [BIG_OUTPUT_PROPOSAL] }));
    const learning = screen.getByTestId('harness-improve-learning');
    expect(learning).toHaveTextContent('Measuring your starting point · 1 of 3 sessions');
    expect(learning).not.toHaveTextContent('Atlas needs');
    expect(openPopover('harness-improve-info-learning')).toHaveTextContent('Atlas needs 2 more sessions after Dec 11');
    expect(screen.getByTestId('harness-improve-keep')).toBeEnabled();
    expect(screen.getByText(/Explore in session c41e0a7d/)).toBeInTheDocument();
  });

  it('names how many more wait below the three shown', () => {
    mount(improveStateFixture({ moreCount: 1 }));
    expect(screen.getByTestId('harness-improve-more')).toHaveTextContent('1 more after these, ranked lower');
  });
});

describe('Keep, Undo and Dismiss', () => {
  it('keeps in the app language, says what was written, and puts it back on Undo in the same place', async () => {
    const { improve, rerender } = mount(improveStateFixture());
    fireEvent.click(screen.getAllByTestId('harness-improve-keep')[0]!);
    expect(improve.actions.keep).toHaveBeenCalledWith('longSession', 'en');
    expect(await screen.findByTestId('harness-improve-kept-line')).toHaveTextContent(
      'Atlas wrote atlas-long-session.md and saved its earlier version.',
    );
    /* The next read no longer offers the kept kind; its line stays where the proposal stood. */
    rerender(improveStateFixture({ proposals: [BIG_OUTPUT_PROPOSAL] }));
    expect(proposals()[0]).toHaveAttribute('data-outcome', 'kept');

    fireEvent.click(screen.getByTestId('harness-improve-undo'));
    expect(improve.actions.undo).toHaveBeenCalledWith('keep-9');
    expect(await screen.findByTestId('harness-improve-undone-line')).toHaveTextContent('Put atlas-long-session.md back as it was.');
  });

  it('says the file changed after the check when Keep is refused, and keeps the proposal', async () => {
    const { improve } = mount(improveStateFixture());
    vi.mocked(improve.actions.keep).mockRejectedValueOnce('changedSince');
    fireEvent.click(screen.getAllByTestId('harness-improve-keep')[0]!);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'atlas-long-session.md changed after the check, so Atlas did not change it.',
    );
    expect(proposals()).toHaveLength(2);
    expect(within(proposals()[0]!).getByTestId('harness-improve-keep')).toBeEnabled();
  });

  it('says an edited note was left in place when Undo removes only its index line', async () => {
    const { improve } = mount(improveStateFixture());
    vi.mocked(improve.actions.undo).mockRejectedValueOnce('noteEdited');
    fireEvent.click(screen.getAllByTestId('harness-improve-keep')[0]!);
    fireEvent.click(await screen.findByTestId('harness-improve-undo'));
    expect(await screen.findByTestId('harness-improve-error')).toHaveTextContent(
      'You edited atlas-long-session.md after Atlas wrote it, so Atlas left it in place and removed only its index line.',
    );
  });

  it('asks once between Not now and Never for this before dismissing', async () => {
    const { improve } = mount(improveStateFixture());
    fireEvent.click(within(openProposal(1)).getByTestId('harness-improve-dismiss'));
    const choice = screen.getByTestId('harness-improve-dismiss-choice');
    expect(choice).toHaveTextContent('Shown again only if it grows by half');
    expect(choice).toHaveTextContent('Not proposed again for storefront');
    fireEvent.click(within(choice).getByTestId('harness-improve-never'));
    await waitFor(() => expect(improve.actions.dismiss).toHaveBeenCalledWith('bigOutput', 'never'));
  });

  it('replaces Keep with Copy under managed settings', () => {
    mount(improveStateFixture({ managed: true }));
    expect(screen.getByTestId('harness-improve-managed')).toHaveTextContent('Your organisation manages Claude Code on this computer');
    expect(screen.queryByTestId('harness-improve-keep')).toBeNull();
    expect(within(proposals()[0]!).getByTestId('harness-improve-copy')).toBeInTheDocument();
  });
});

describe('Since you started', () => {
  it('anchors the weekly figures on the starting point and marks a week with no session', () => {
    mount(improveStateFixture());
    const weekly = screen.getByTestId('harness-improve-weekly');
    expect(within(weekly).getAllByRole('columnheader').map((cell) => cell.getAttribute('aria-label') ?? cell.textContent)).toEqual([
      'Figure',
      'Starting point',
      'Week of Nov 30',
      'Week of Dec 7',
    ]);
    expect(within(weekly).getByTestId('harness-improve-starting-point')).toHaveTextContent('38K');
    expect(within(weekly).getByRole('row', { name: /Context past 150K per turn/ })).toHaveTextContent('—');
  });

  it('marks the week a Keep fell in', () => {
    const state = improveStateFixture();
    state.weekly.rows[0]!.ticks = [{ atMs: state.weekly.rows[0]!.weeks[1]!.weekAtMs + 1000, kind: 'longSession' }];
    mount(state);
    expect(screen.getByRole('img', { name: 'Kept New task, new session on Dec 7' })).toBeInTheDocument();
  });

  it('says nothing is kept yet before the first Keep', () => {
    mount(improveStateFixture());
    expect(screen.getByTestId('harness-improve-kept-empty')).toHaveTextContent('Nothing kept yet.');
  });

  it('shows a change with no figure yet as watching, never as dashes', () => {
    mount(improveStateFixture({ kept: [keptFixture({ before: null, watching: 0 })] }));
    const row = screen.getByTestId('harness-improve-kept-row');
    expect(within(row).queryByTestId('harness-improve-before-after')).toBeNull();
    expect(within(row).getByTestId('harness-improve-watching')).toHaveTextContent('Watching · 0 of 15 sessions');
    expect(row).not.toHaveTextContent('—');
  });

  it('shows Watching with pips until judged, then the verdict with its band, and the honesty line under both', () => {
    mount(
      improveStateFixture({
        kept: [
          keptFixture(),
          keptFixture({
            keepId: 'keep-2',
            kind: 'longCall',
            file: 'atlas-long-call.md',
            before: 12,
            after: 4,
            watching: null,
            verdict: { kind: 'helped', low: 7, high: 17, sessions: 15 },
            edited: true,
          }),
        ],
      }),
    );
    const [watching, judged] = screen.getAllByTestId('harness-improve-kept-row');
    expect(watching).toHaveTextContent('Watching · 6 of 15 sessions');
    expect(within(watching!).getByTestId('harness-improve-before-after')).toHaveTextContent('96 → —');
    expect(watching!.querySelector('[data-pips]')).not.toBeNull();
    expect(within(judged!).getByTestId('harness-improve-verdict')).toHaveTextContent('Helped');
    expect(judged!.querySelector('[data-state-dot]')).not.toBeNull();
    expect(judged).toHaveTextContent('Usual range 7 min to 17 min · 15 sessions after');
    expect(judged).toHaveTextContent('edited by you');
    expect(screen.queryByText(/not a controlled test/)).toBeNull();
    expect(openPopover('harness-improve-info-verdict')).toHaveTextContent('not a controlled test');
  });

  it('shows the bytes loaded at session start, and a change in them only when it is negative', () => {
    const { rerender } = mount(improveStateFixture({ kept: [keptFixture()] }));
    expect(screen.getByTestId('harness-improve-loaded')).toHaveTextContent('Loaded at every session start: 11.5 kB');
    expect(screen.queryByTestId('harness-improve-delta')).toBeNull();
    expect(screen.queryByTestId('harness-improve-change')).toBeNull();
    rerender(improveStateFixture({ kept: [keptFixture()], deltaBytes: -240, changeBytes: -600 }));
    expect(screen.getByTestId('harness-improve-delta')).toHaveTextContent('−240 bytes from 1 Keep');
    expect(screen.getByTestId('harness-improve-change')).toHaveTextContent('−600 bytes since');
  });
});

describe('states', () => {
  it('before the first check says what happens, shows the notice, Check now and what a check looks for', () => {
    const { improve, onNoticeRendered } = mount(improveStateFixture({ status: NEVER_CHECKED, noticeShown: false, proposals: [] }));
    expect(screen.getByTestId('harness-improve-title')).toHaveTextContent('Not checked yet');
    const before = screen.getByTestId('harness-improve-before');
    expect(before).toHaveTextContent('The first check starts on its own once your Mac is idle, and becomes your starting point.');
    expect(within(before).getByTestId('harness-improve-notice')).toHaveTextContent('keeps numbers only. Nothing is sent.');
    expect(onNoticeRendered).toHaveBeenCalledOnce();
    const looksFor = screen.getByTestId('harness-improve-looks-for');
    expect(looksFor).toHaveTextContent('What a check looks for');
    expect(within(looksFor).getAllByRole('listitem').map((item) => item.getAttribute('data-kind'))).toEqual([
      'longSession',
      'bigOutput',
      'repeatCommand',
      'wideSubagent',
      'longCall',
    ]);
    expect(looksFor).toHaveTextContent('Commands holding the session for more than 3 minutes');
    expect(looksFor).toHaveTextContent('costs 2% or more of that week');
    expect(screen.getByTestId('harness-improve-since')).toHaveTextContent(
      'After the first check, one column a week builds up here from your own sessions.',
    );
    /* The block already says it was never checked; the row adds no second sentence. */
    expect(screen.queryByTestId('harness-improve-status')).toBeNull();
    fireEvent.click(screen.getByTestId('harness-improve-check-now'));
    expect(improve.actions.checkNow).toHaveBeenCalledOnce();
  });

  it('counts files while a check runs, and offers no second check until it ends', () => {
    const { rerender } = mount(improveStateFixture({ status: { kind: 'paused', done: 40, total: 274, checkedAtMs: null } }));
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent('Paused while your Mac is busy · 40 of 274 files');
    expect(screen.getByTestId('harness-improve-check-now')).toBeInTheDocument();
    rerender(improveStateFixture({ status: { kind: 'checking', done: 41, total: 274, checkedAtMs: null } }));
    expect(screen.queryByTestId('harness-improve-check-now')).toBeNull();
  });

  it('with nothing to review names when it checked, when the next can start, and what a check looks for', () => {
    const checkedAtMs = improveStateFixture().status.checkedAtMs!;
    mount(improveStateFixture({ status: { kind: 'nothing', done: 0, total: 0, checkedAtMs }, proposals: [], badgeCount: 0 }), {
      now: checkedAtMs + 2 * 3_600_000,
    });
    expect(screen.getByTestId('harness-improve-title')).toHaveTextContent('Nothing to review');
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent('Checked 2 hours ago · The next check can start in about 4 hours.');
    expect(screen.getByTestId('harness-improve-looks-for')).toBeInTheDocument();
    expect(screen.getByTestId('harness-improve-since')).toBeInTheDocument();
  });

  it('raises no alert, toast or card when a check ends; the page only reads again', () => {
    const { rerender } = mount(improveStateFixture({ status: { kind: 'checking', done: 3, total: 9, checkedAtMs: null }, proposals: [] }));
    rerender(improveStateFixture());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getAllByTestId('harness-improve-proposal')).toHaveLength(2);
  });

  it('says where it looked when Claude Code left nothing for this repository', () => {
    mount(
      improveStateFixture({
        proposals: [],
        read: { ...improveStateFixture().read, sessions: 0, subagents: 0, notes: 0 },
      }),
    );
    expect(screen.getByTestId('harness-improve-empty')).toHaveTextContent(
      'Atlas looked in ~/.claude/projects/-Users-probe-storefront and ~/.claude/projects/-Users-probe-storefront/memory',
    );
    expect(screen.getByTestId('harness-improve-title')).toHaveTextContent('Nothing from Claude Code for this repository yet');
    expect(screen.queryByTestId('harness-improve-since')).toBeNull();
  });

  it('says the sessions are still running when those are all it found', () => {
    mount(
      improveStateFixture({
        proposals: [],
        read: { ...improveStateFixture().read, sessions: 0, subagents: 0, notes: 0, waitingSessions: 3 },
      }),
    );
    expect(screen.getByTestId('harness-improve-title')).toHaveTextContent('Claude Code is still working in this repository');
    expect(screen.getByTestId('harness-improve-empty')).toHaveTextContent(
      'Atlas found only sessions still running in ~/.claude/projects/-Users-probe-storefront and',
    );
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent('3 sessions still running are read after 30 idle minutes');
  });

  it('names each reason files were not read, with how many', () => {
    mount(improveStateFixture({ partial: ['denied', 'denied', 'unreadable'] }));
    const partial = screen.getByTestId('harness-improve-partial');
    expect(partial).toHaveTextContent('2 files were not read: no permission to open them.');
    expect(partial).toHaveTextContent('1 file could not be read.');
  });

  it('says in Korean why a file was skipped, as one sentence', () => {
    mount(improveStateFixture({ partial: ['notRegular'] }), { locale: 'ko' });
    expect(screen.getByTestId('harness-improve-partial')).toHaveTextContent('파일 1개는 일반 파일이 아니라 읽지 않았어요.');
  });

  it('asks which memory folder to check before proposing from any', () => {
    const { improve } = mount(
      improveStateFixture({
        memoryFolders: [
          { id: 'a', path: '~/.claude/projects/a/memory', notes: 6, changedAtMs: null, chosen: false },
          { id: 'b', path: '~/.claude/projects/b/memory', notes: 2, changedAtMs: null, chosen: false },
        ],
      }),
    );
    expect(screen.queryByTestId('harness-improve-proposal')).toBeNull();
    fireEvent.click(screen.getAllByTestId('harness-improve-folder')[1]!);
    expect(improve.actions.chooseMemoryFolder).toHaveBeenCalledWith('b');
  });

  it('says Windows is not checked and offers nothing to press', () => {
    mount(improveStateFixture({ status: { kind: 'unsupported', done: 0, total: 0, checkedAtMs: null } }));
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent('Improve checks on macOS only');
    expect(screen.queryByTestId('harness-improve-proposal')).toBeNull();
    expect(screen.queryByTestId('harness-improve-interval')).toBeNull();
  });

  it('collapses what it noticed with nothing to keep', () => {
    mount(improveStateFixture({ notices: [{ kind: 'slowHook', hook: 'pre-commit', averageMs: 340, runs: 12, share: 0.04 }] }));
    fireEvent.click(screen.getByTestId('harness-improve-notices'));
    expect(screen.getByText(/pre-commit took 340 ms on average over 12 runs; all hooks took 4% of turn time/)).toBeInTheDocument();
  });
});

describe('What this read', () => {
  it('lists dismissed kinds with Restore, and what the last check read behind its (i)', async () => {
    const base = improveStateFixture();
    const { improve } = mount(
      improveStateFixture({ read: { ...base.read, dismissed: [{ kind: 'repeatCommand', mode: 'notNow', atMs: base.read.toAtMs!, bar: 0.03 }] } }),
    );
    const read = screen.getByTestId('harness-improve-read');
    const panel = openPopover('harness-improve-info-read');
    expect(panel).toHaveTextContent('42 sessions and 17 subagent runs from Nov 14 to Dec 12');
    expect(panel).toHaveTextContent('Numbers stay 120 days on this Mac');
    expect(read).toHaveTextContent('1 dismissed');
    fireEvent.click(within(read).getByTestId('harness-improve-restore'));
    await waitFor(() => expect(improve.actions.restore).toHaveBeenCalledWith('repeatCommand'));
    expect(screen.getByTestId('harness-improve-info-read')).toHaveTextContent('What the last check read');
  });

  it('keeps the first-check notice once the header no longer shows it', () => {
    mount(improveStateFixture());
    openPopover('harness-improve-info-read');
    expect(screen.getByTestId('harness-improve-read-notice')).toHaveTextContent('keeps numbers only. Nothing is sent.');
  });
});

describe('popovers', () => {
  it('opens the interval list on the chosen interval, and Escape closes it and hands focus back', () => {
    mount(improveStateFixture());
    const trigger = screen.getByTestId('harness-improve-interval');
    expect(trigger).toHaveAttribute('data-interval', 'h6');
    trigger.focus();
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const options = screen.getAllByTestId('harness-improve-interval-option');
    expect(options.map((option) => option.getAttribute('data-interval'))).toEqual(['h1', 'h3', 'h6', 'h9', 'h12', 'h24']);
    expect(document.activeElement).toBe(options[2]);
    expect(options[2]).toHaveAttribute('aria-checked', 'true');

    fireEvent.keyDown(options[2]!, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);
  });

  it('saves the interval an arrow key moves to, then reads the page again', async () => {
    const { improve } = mount(improveStateFixture());
    fireEvent.click(screen.getByTestId('harness-improve-interval'));
    const options = screen.getAllByTestId('harness-improve-interval-option');
    fireEvent.keyDown(options[2]!, { key: 'ArrowUp' });
    await waitFor(() => expect(bridge.setInterval).toHaveBeenCalledWith('h3'));
    await waitFor(() => expect(improve.actions.reload).toHaveBeenCalled());
  });

  it('opens each explanation from its own (i), and Escape returns focus to it', () => {
    mount(improveStateFixture());
    for (const id of ['harness-improve-info-checks', 'harness-improve-info-verdict', 'harness-improve-info-read']) {
      const trigger = screen.getByTestId(id);
      fireEvent.click(trigger);
      const panel = screen.getByTestId(`${id}-panel`);
      expect(trigger).toHaveAttribute('aria-expanded', 'true');
      expect(panel).toHaveAttribute('data-transient-surface', 'anchored');
      expect(document.activeElement).toBe(panel);
      fireEvent.keyDown(panel, { key: 'Escape' });
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(document.activeElement).toBe(trigger);
    }
  });

  it('says how a check works behind the header’s (i), not in the header', () => {
    mount(improveStateFixture());
    expect(screen.queryByText(/sends nothing/)).toBeNull();
    expect(openPopover('harness-improve-info-checks')).toHaveTextContent('sends nothing, and changes no file until you keep a proposal');
  });

  it('turns the background check off from the interval popover and reads again', async () => {
    const { improve } = mount(improveStateFixture());
    const panel = openPopover('harness-improve-interval');
    expect(panel).toHaveTextContent('How often to check');
    expect(screen.getByTestId('harness-improve-interval')).toHaveTextContent('Checks every 6 hours');
    fireEvent.click(within(panel).getByTestId('harness-improve-switch'));
    await waitFor(() => expect(bridge.setEnabled).toHaveBeenCalledWith(false));
    await waitFor(() => expect(improve.actions.reload).toHaveBeenCalled());
  });

  it('closes the interval popover when an interval is picked, and when Check now is pressed', async () => {
    const { improve } = mount(improveStateFixture());
    const trigger = screen.getByTestId('harness-improve-interval');
    const panel = openPopover('harness-improve-interval');
    expect(within(panel).queryByTestId('harness-improve-check-now')).toBeNull();
    fireEvent.click(within(panel).getAllByTestId('harness-improve-interval-option')[3]!);
    await waitFor(() => expect(bridge.setInterval).toHaveBeenCalledWith('h9'));
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);

    openPopover('harness-improve-interval');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByTestId('harness-improve-check-now'));
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(improve.actions.checkNow).toHaveBeenCalledOnce();
  });

  it('explains the starting point and the verdict in their own popovers', () => {
    mount(improveStateFixture({ proposals: [BIG_OUTPUT_PROPOSAL] }));
    expect(openPopover('harness-improve-info-learning')).toHaveTextContent('Your starting point');
    expect(openPopover('harness-improve-info-verdict')).toHaveTextContent('It judges once, after 15 sessions or 28 days');
  });
});

describe('the status time', () => {
  const checkedAtMs = improveStateFixture().status.checkedAtMs!;

  it('reads a check that ended after the component clock last ticked as just now, never as a future time', () => {
    mount(improveStateFixture(), { now: checkedAtMs - 20_000 });
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent('Checked just now · read 42 sessions · 17 subagent runs');
    expect(screen.getByTestId('harness-improve-status')).not.toHaveTextContent(/in \d+ seconds/);
  });

  it('reads the same in Korean: just now, with no time ahead of now', () => {
    mount(improveStateFixture(), { now: checkedAtMs - 20_000, locale: 'ko' });
    const status = screen.getByTestId('harness-improve-status');
    expect(status).toHaveTextContent('방금 점검 · 세션 42개 · 하위 에이전트 실행 17개를 읽었어요');
    expect(status).not.toHaveTextContent('후');
  });

  it('counts sessions alone when no subagent ran', () => {
    const fixture = improveStateFixture();
    mount({ ...fixture, read: { ...fixture.read, subagents: 0 } }, { now: checkedAtMs - 20_000 });
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent(/· read 42 sessions$/);
  });

  it('adds the sessions still being written, apart from what it read', () => {
    const fixture = improveStateFixture();
    mount(
      { ...fixture, read: { ...fixture.read, sessions: 3, subagents: 87, waitingSessions: 3 } },
      { now: checkedAtMs - 20_000, locale: 'ko' },
    );
    expect(screen.getByTestId('harness-improve-status').textContent).toBe(
      '방금 점검 · 세션 3개 · 하위 에이전트 실행 87개를 읽었어요 · 진행 중인 세션 3개는 30분 쉬면 읽어요',
    );
  });

  it('names running subagent runs alone, and both together', () => {
    const fixture = improveStateFixture();
    const { rerender } = mount({ ...fixture, read: { ...fixture.read, waitingSubagents: 1 } }, { now: checkedAtMs - 20_000 });
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent(
      /· 17 subagent runs · 1 subagent run still running is read after 30 idle minutes$/,
    );
    rerender({ ...fixture, read: { ...fixture.read, waitingSessions: 2, waitingSubagents: 4 } });
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent(
      /· 2 sessions and 4 subagent runs still running are read after 30 idle minutes$/,
    );
  });

  it('says nothing of running sessions when there are none', () => {
    mount(improveStateFixture(), { now: checkedAtMs - 20_000 });
    expect(screen.getByTestId('harness-improve-status')).not.toHaveTextContent('still running');
  });

  it('names minutes ago once a minute has passed', () => {
    mount(improveStateFixture(), { now: checkedAtMs + 5 * 60_000, locale: 'ko' });
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent('5분 전 점검');
  });
});

describe('the right column', () => {
  it('tallies kept, helped and watching from the kept list, and sums nothing else', () => {
    mount(
      improveStateFixture({
        kept: [
          keptFixture(),
          keptFixture({ keepId: 'keep-2', kind: 'longCall', watching: null, verdict: { kind: 'helped', low: 7, high: 17, sessions: 15 } }),
        ],
      }),
    );
    const tallies = screen.getByTestId('harness-improve-tallies');
    expect(tallies.querySelector('[data-tally="kept"]')).toHaveTextContent('kept2');
    expect(tallies.querySelector('[data-tally="helped"]')).toHaveTextContent('helped1');
    expect(tallies.querySelector('[data-tally="watching"]')).toHaveTextContent('watching1');
    expect(screen.getByTestId('harness-improve-since')).not.toHaveTextContent(/points|streak|score/i);
  });

  it('shows the starting point and the last two weeks, and every week in a dialog', () => {
    const state = improveStateFixture();
    const row = state.weekly.rows[0]!;
    row.weeks = [{ weekAtMs: row.weeks[0]!.weekAtMs - 7 * 86_400_000, value: 40_000 }, ...row.weeks];
    mount(state);
    const weekly = screen.getByTestId('harness-improve-weekly');
    expect(within(weekly).getAllByRole('columnheader')).toHaveLength(4);
    fireEvent.click(within(weekly).getByTestId('harness-improve-all-weeks'));
    const dialog = screen.getByTestId('harness-improve-all-weeks-dialog');
    expect(within(dialog).getAllByRole('columnheader').map((cell) => cell.getAttribute('aria-label'))).toEqual([
      null,
      null,
      'Week of Nov 23',
      'Week of Nov 30',
      'Week of Dec 7',
    ]);
  });
});
