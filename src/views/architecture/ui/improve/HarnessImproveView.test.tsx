import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider, useTranslations } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';
import type { HarnessImprove } from '@/entities/harness-improve';
import type { HarnessImproveState } from '@/shared/lib/harness-improve/tauri-harness-improve';

import { BIG_OUTPUT_PROPOSAL, improveStateFixture, keptFixture, OVERLAP_PROPOSAL } from './improve-state.fixture';

const toasts = vi.hoisted(() => ({ warning: vi.fn() }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), message: vi.fn(), warning: toasts.warning },
  Toaster: () => null,
}));
const bridge = vi.hoisted(() => ({ setEnabled: vi.fn(() => Promise.resolve()), setInterval: vi.fn(() => Promise.resolve()) }));
vi.mock('@/shared/lib/harness-improve/tauri-harness-improve', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/harness-improve/tauri-harness-improve')>()),
  setHarnessImproveEnabled: bridge.setEnabled,
  setHarnessImproveInterval: bridge.setInterval,
}));

const { HarnessImproveView, StatusStrip } = await import('./HarnessImproveView');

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
      <HarnessImproveView listSeat={null} repoRoot={REPO} improve={current} onNoticeRendered={onNoticeRendered} onReadAgain={vi.fn()} another={null} />
    </IntlProvider>
  );
  const view = render(tree(improve));
  const rerender = (next: HarnessImproveState) => view.rerender(tree({ ...improve, load: { status: 'ready', state: next } }));
  return { improve, rerender, onNoticeRendered };
}

const NEVER_CHECKED = { kind: 'never', done: 0, total: 0, checkedAtMs: null } as const;

const proposals = () => screen.getAllByTestId('harness-improve-proposal');
const detail = () => screen.getByTestId('harness-improve-detail');

afterEach(() => {
  bridge.setEnabled.mockClear();
  bridge.setInterval.mockClear();
});

describe('a repository that cannot be read', () => {
  it('offers another folder beside a retry that reads the connection again too', () => {
    const improve = improveWith({ status: 'failed', error: new Error('harness-improve-read') });
    const onReadAgain = vi.fn();
    render(
      <IntlProvider locale="en" messages={en} timeZone="UTC">
        <HarnessImproveView listSeat={null} repoRoot={REPO} improve={improve} onReadAgain={onReadAgain} another={<button type="button">Another folder</button>} />
      </IntlProvider>,
    );
    const failed = within(screen.getByTestId('harness-improve-failed'));
    expect(failed.getByRole('button', { name: 'Another folder' })).toBeVisible();
    fireEvent.click(failed.getByRole('button', { name: en.harness.retry }));
    expect(improve.actions.reload).toHaveBeenCalledTimes(1);
    expect(onReadAgain).toHaveBeenCalledTimes(1);
  });
});

describe('before the first check', () => {
  it('draws no empty board: Check now beside the title, and the four facts report the notice rendered', () => {
    const { onNoticeRendered, improve } = mount(improveStateFixture({ status: NEVER_CHECKED, proposals: [], noticeShown: false }));
    expect(screen.queryByTestId('harness-improve-board')).toBeNull();
    expect(screen.queryByTestId('harness-improve-status')).toBeNull();
    expect(screen.getByTestId('harness-improve-notice')).toHaveTextContent('Nothing until you press Keep');
    expect(onNoticeRendered).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('harness-improve-check-now'));
    expect(improve.actions.checkNow).toHaveBeenCalledTimes(1);
  });

  it('shows how far a running check has come and offers no Check now', () => {
    mount(improveStateFixture({ status: { kind: 'checking', done: 3, total: 9, checkedAtMs: null }, proposals: [] }));
    expect(screen.getByTestId('harness-improve-status')).toHaveAttribute('data-status', 'checking');
    expect(screen.getAllByTestId('harness-improve-progress')[0]).toHaveAttribute('aria-valuenow', '3');
    expect(screen.queryByTestId('harness-improve-check-now')).toBeNull();
  });
});

describe('the board', () => {
  it('selects the first proposal on arrival and says in words what its dots draw', () => {
    mount(improveStateFixture());
    expect(proposals()[0]).toHaveAttribute('aria-selected', 'true');
    const dots = within(detail()).getByTestId('harness-improve-dots');
    expect(dots).toHaveAttribute('aria-hidden', 'true');
    expect(dots.dataset).toMatchObject({ dots: '334', dotsToLimit: '150' });
    expect(within(detail()).getByTestId('harness-improve-lead')).toHaveTextContent("One session's context grew to 334K tokens. Over 150K, Atlas counts it as long.");
    expect(within(detail()).getByTestId('harness-improve-rule')).toHaveTextContent(en.harnessImprove.rules.newSession.body);
  });

  it('shows both files as Keep writes them on a press of the file name', () => {
    mount(improveStateFixture());
    const files = within(detail()).getByTestId('harness-improve-raw-toggle');
    expect(files).toHaveAccessibleName(expect.stringContaining(en.harnessImprove.detail.raw));
    fireEvent.click(files);
    expect(files).toHaveAttribute('aria-expanded', 'true');
    expect(within(detail()).getByTestId('harness-improve-preview-index')).toHaveTextContent('atlas-long-session.md');
  });

  it('draws no dots for a session long only by its messages, and shows where it happened instead', () => {
    const state = improveStateFixture();
    const long = state.proposals[0]!;
    mount({ ...state, proposals: [{ ...long, problem: { ...long.problem, contextTokens: 90_000 } }] });
    expect(within(detail()).queryByTestId('harness-improve-dots')).toBeNull();
    expect(within(detail()).getByTestId('harness-improve-lead')).toHaveTextContent('15 messages');
    expect(within(detail()).getAllByTestId('harness-improve-evidence-row')).toHaveLength(2);
  });

  it('moves the selection with a press and with the arrow keys', () => {
    mount(improveStateFixture());
    fireEvent.click(proposals()[1]!);
    expect(detail()).toHaveAttribute('data-kind', 'bigOutput');
    expect(within(detail()).getByTestId('harness-improve-learning')).toBeInTheDocument();
    fireEvent.keyDown(proposals()[1]!, { key: 'Home' });
    expect(detail()).toHaveAttribute('data-kind', 'longSession');
  });

  it('draws every other kind below the bar by share, and names only when the state carries no shares', () => {
    const measured = [
      { kind: 'overlap', share: 0.004, unit: 'minutes' },
      { kind: 'waitTurns', share: 0.011, unit: 'tokens' },
    ] as const;
    const { rerender } = mount(improveStateFixture({ measured: [...measured] }));
    const below = () => screen.getAllByTestId('harness-improve-below');
    expect(below().map((row) => row.dataset.kind).slice(0, 2)).toEqual(['waitTurns', 'overlap']);
    expect(below()[0]!.querySelector('[data-share]')).toHaveAttribute('data-share', '0.011');
    rerender(improveStateFixture({ measured: undefined }));
    expect(below()).toHaveLength(5);
    expect(screen.getByTestId('harness-improve-board').querySelectorAll('[data-group="below"] [data-share]')).toHaveLength(0);
  });

  it('names a group past the bar Not proposed with its reason, and the lead claims nothing below the bar', () => {
    const checkedAtMs = improveStateFixture().status.checkedAtMs;
    mount(
      improveStateFixture({
        proposals: [],
        kept: [],
        status: { kind: 'nothing', done: 0, total: 0, checkedAtMs },
        measured: [
          { kind: 'longSession', share: 0.1, unit: 'tokens' },
          { kind: 'longCall', share: 0.012, unit: 'minutes' },
        ],
      }),
    );
    const group = screen.getByTestId('harness-improve-board').querySelector<HTMLElement>('[data-group="notProposed"]')!;
    expect(within(group).getByRole('heading')).toHaveTextContent(en.harnessImprove.board.group.notProposed);
    expect(group).toHaveTextContent(en.harnessImprove.board.legend.notProposed);
    expect(within(group).getAllByTestId('harness-improve-below')).toHaveLength(7);
    expect(screen.queryByText(en.harnessImprove.lead.nothing)).toBeNull();
    expect(screen.getByTestId('harness-improve-last-facts')).toHaveTextContent('1.2%');
  });

  it('labels the bar on the first group that is not Kept when nothing is proposed', () => {
    mount(improveStateFixture({ proposals: [], kept: [keptFixture()], measured: [{ kind: 'longCall', share: 0.012, unit: 'minutes' }] }));
    const below = screen.getByTestId('harness-improve-board').querySelector('[data-group="below"]')!;
    expect(below).toHaveTextContent(en.harnessImprove.board.axis.bar);
  });

  it('shows the overlap limit and the shared-machine pattern behind its (i)', () => {
    mount(improveStateFixture({ proposals: [OVERLAP_PROPOSAL] }));
    expect(within(detail()).getByTestId('harness-improve-overlap-limit')).toHaveTextContent(en.harnessImprove.kinds.overlap.limit);
    expect(screen.getByTestId('harness-improve-info-shared-machine-panel')).toHaveTextContent(en.harnessImprove.info.sharedMachine.cannotSee);
  });

  it('names how many more wait past the three shown', () => {
    mount(improveStateFixture({ moreCount: 2 }));
    expect(screen.getByTestId('harness-improve-more')).toBeInTheDocument();
  });
});

describe('Keep, Undo and Skip', () => {
  it('keeps in the app language and selects the kept change it returns', async () => {
    const { improve, rerender } = mount(improveStateFixture());
    fireEvent.click(within(detail()).getByTestId('harness-improve-keep'));
    await waitFor(() => expect(improve.actions.keep).toHaveBeenCalledWith('longSession', 'en'));
    rerender(improveStateFixture({ proposals: [BIG_OUTPUT_PROPOSAL], kept: [keptFixture({ keepId: 'keep-9', kind: 'longSession', file: 'atlas-long-session.md' })] }));
    await waitFor(() => expect(screen.getByTestId('harness-improve-kept-detail')).toHaveAttribute('data-kind', 'longSession'));
  });

  it('says the file changed after the check when Keep is refused, and keeps the proposal', async () => {
    const { improve } = mount(improveStateFixture());
    vi.mocked(improve.actions.keep).mockRejectedValueOnce('changedSince');
    fireEvent.click(within(detail()).getByTestId('harness-improve-keep'));
    expect(await screen.findByRole('alert')).toHaveTextContent('atlas-long-session.md');
    expect(proposals()).toHaveLength(2);
  });

  it('names the folder the press found once the page has read it', async () => {
    const fixture = improveStateFixture();
    const { improve, rerender } = mount({ ...fixture, read: { ...fixture.read, memoryPath: null } });
    vi.mocked(improve.actions.keep).mockRejectedValueOnce('memoryFolderFound');
    fireEvent.click(within(detail()).getByTestId('harness-improve-keep'));
    await waitFor(() => expect(within(detail()).getByTestId('harness-improve-keep')).toBeEnabled());
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(fixture);
    expect(screen.getByRole('alert')).toHaveTextContent(fixture.read.memoryPath!);
  });

  it('puts a kept change back on Undo and says an edited note was left in place', async () => {
    const kept = keptFixture({ verdict: { kind: 'helped', low: 72, high: 118, sessions: 15 }, after: 41, watching: null });
    const { improve } = mount(improveStateFixture({ proposals: [], kept: [kept] }));
    vi.mocked(improve.actions.undo).mockRejectedValueOnce('noteEdited');
    fireEvent.click(screen.getByTestId('harness-improve-kept-row'));
    const keptDetail = screen.getByTestId('harness-improve-kept-detail');
    expect(within(keptDetail).getByTestId('harness-improve-verdict')).toHaveAttribute('data-verdict', 'helped');
    expect(within(keptDetail).getByTestId('harness-improve-before-after')).toHaveTextContent('+154 bytes');
    fireEvent.click(within(keptDetail).getByTestId('harness-improve-kept-undo'));
    await waitFor(() => expect(improve.actions.undo).toHaveBeenCalledWith('keep-1'));
    expect(await screen.findByTestId('harness-improve-undone-line')).toHaveTextContent('atlas-wide-subagent.md');
  });

  it('reaches a kept change by Tab when no proposal is selected', () => {
    mount(improveStateFixture({ proposals: [], kept: [keptFixture()] }));
    expect(screen.getByTestId('harness-improve-kept-row')).toHaveAttribute('tabindex', '0');
  });

  it('asks once between Not now and Never before skipping', async () => {
    const { improve } = mount(improveStateFixture());
    fireEvent.click(within(detail()).getByTestId('harness-improve-dismiss'));
    expect(screen.getByTestId('harness-improve-dismiss-choice')).toHaveTextContent('storefront');
    fireEvent.click(screen.getByTestId('harness-improve-never'));
    await waitFor(() => expect(improve.actions.dismiss).toHaveBeenCalledWith('longSession', 'never'));
  });

  it('says a Never the app refused did not happen', async () => {
    const { improve } = mount(improveStateFixture());
    vi.mocked(improve.actions.dismiss).mockRejectedValueOnce(new Error('state file locked'));
    fireEvent.click(within(detail()).getByTestId('harness-improve-dismiss'));
    fireEvent.click(screen.getByTestId('harness-improve-never'));
    await waitFor(() => expect(toasts.warning).toHaveBeenCalledWith(en.harnessImprove.action.refused, expect.anything()));
  });

  it('starts the next proposal with its skip choices closed and focus on its row', async () => {
    const { rerender } = mount(improveStateFixture());
    fireEvent.click(within(detail()).getByTestId('harness-improve-dismiss'));
    screen.getByTestId('harness-improve-not-now').focus();
    fireEvent.click(screen.getByTestId('harness-improve-not-now'));
    await waitFor(() => expect(screen.getByTestId('harness-improve-not-now')).toHaveFocus());
    rerender(improveStateFixture({ proposals: [BIG_OUTPUT_PROPOSAL] }));
    expect(detail()).toHaveAttribute('data-kind', BIG_OUTPUT_PROPOSAL.kind);
    expect(screen.queryByTestId('harness-improve-dismiss-choice')).toBeNull();
    expect(proposals()[0]).toHaveFocus();
  });

  it('leaves focus where the person moved it while a write was running', async () => {
    const { improve, rerender } = mount(improveStateFixture());
    screen.getByTestId('harness-improve-keep').focus();
    fireEvent.click(screen.getByTestId('harness-improve-keep'));
    proposals()[1]!.focus();
    await waitFor(() => expect(improve.actions.keep).toHaveBeenCalled());
    rerender(improveStateFixture({ proposals: [BIG_OUTPUT_PROPOSAL], kept: [keptFixture({ keepId: 'keep-9', kind: 'longSession' })] }));
    expect(proposals()[0]).toHaveFocus();
  });

  it('replaces Keep with Copy under managed settings', () => {
    mount(improveStateFixture({ managed: true }));
    expect(screen.queryByTestId('harness-improve-keep')).toBeNull();
    expect(screen.getByTestId('harness-improve-copy')).toBeInTheDocument();
    expect(screen.queryByText(en.harnessImprove.proposal.scopePersonal)).toBeNull();
  });
});

describe('states', () => {
  it('with nothing to review names the kind closest to the bar in the last check', () => {
    mount(improveStateFixture({ proposals: [], status: { kind: 'nothing', done: 0, total: 0, checkedAtMs: improveStateFixture().status.checkedAtMs }, measured: [{ kind: 'longSession', share: 0.018, unit: 'tokens' }] }));
    expect(screen.getByTestId('harness-improve-title')).toHaveTextContent(en.harnessImprove.stage.nothing);
    expect(screen.getByTestId('harness-improve-last-facts')).toHaveTextContent('1.8%');
  });

  it('says where it looked when Claude Code left nothing for this repository', () => {
    const fixture = improveStateFixture();
    mount({ ...fixture, proposals: [], read: { ...fixture.read, sessions: 0, subagents: 0, notes: 0 } });
    expect(screen.getByTestId('harness-improve-empty')).toHaveTextContent('~/.claude/projects/-Users-probe-storefront');
    expect(screen.queryByTestId('harness-improve-board')).toBeNull();
  });

  it('asks which memory folder to check before proposing from any', () => {
    const { improve } = mount(
      improveStateFixture({
        folderQuestion: 'several',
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

  it('asks before it uses the only folder there is in place of the chosen one', async () => {
    const { improve, rerender } = mount(improveStateFixture());
    vi.mocked(improve.actions.keep).mockRejectedValueOnce('held');
    const keep = within(detail()).getByTestId('harness-improve-keep');
    keep.focus();
    fireEvent.click(keep);
    await waitFor(() => expect(keep).toBeEnabled());
    rerender(
      improveStateFixture({
        folderQuestion: 'chosenNotFound',
        memoryFolders: [{ id: 'b', path: '~/.claude-work/projects/b/memory', notes: 2, changedAtMs: null, chosen: false }],
      }),
    );
    expect(screen.queryByTestId('harness-improve-keep')).toBeNull();
    expect(screen.getByTestId('harness-improve-title')).toHaveTextContent('2');
    expect(screen.getByTestId('harness-improve-folders')).toContainElement(document.activeElement as HTMLElement);
    fireEvent.click(screen.getByTestId('harness-improve-folder'));
    expect(improve.actions.chooseMemoryFolder).toHaveBeenCalledWith('b');
  });

  it('says checks are off because a newer Atlas wrote the settings', () => {
    mount(improveStateFixture({ status: { kind: 'off', done: 0, total: 0, checkedAtMs: null, offReason: 'newerSettings' } }));
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent(en.harnessImprove.status.offNewerSettings);
  });

  it('says a newer Atlas wrote what was checked here, in place of an empty list', () => {
    mount(improveStateFixture({ status: { kind: 'off', done: 0, total: 0, checkedAtMs: null, offReason: 'newerHistory' }, proposals: [], kept: [] }));
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent(en.harnessImprove.status.offNewerHistory);
    expect(screen.queryByTestId('harness-improve-check-now')).toBeNull();
    expect(screen.queryByTestId('harness-improve-empty')).toBeNull();
  });

  it('says checks are off because their consent could not be saved', () => {
    mount(improveStateFixture({ status: { kind: 'off', done: 0, total: 0, checkedAtMs: null, offReason: 'consentNotSaved' } }));
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent(en.harnessImprove.status.offConsentNotSaved);
  });

  it('says checks are off because the settings could not be read', () => {
    mount(improveStateFixture({ status: { kind: 'off', done: 0, total: 0, checkedAtMs: null, offReason: 'damagedSettings' } }));
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent(en.harnessImprove.status.offDamagedSettings);
  });

  it('says checks are off while the settings are not handed over', () => {
    mount(improveStateFixture({ status: { kind: 'off', done: 0, total: 0, checkedAtMs: null, offReason: 'unreadSettings' } }));
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent(en.harnessImprove.status.offUnreadSettings);
  });

  it('says Windows is not checked and offers nothing to press', () => {
    mount(improveStateFixture({ status: { kind: 'unsupported', done: 0, total: 0, checkedAtMs: null } }));
    expect(screen.getByTestId('harness-improve-status')).toHaveAttribute('data-status', 'unsupported');
    expect(screen.queryByTestId('harness-improve-board')).toBeNull();
    expect(screen.queryByRole('button', { name: en.harnessImprove.action.checkNow })).toBeNull();
  });

  it('names each reason files were not read behind what the last check read', () => {
    mount(improveStateFixture({ partial: ['notRegular', 'denied', 'denied'] }), { locale: 'ko' });
    fireEvent.click(screen.getByTestId('harness-improve-read-toggle'));
    expect(screen.getByTestId('harness-improve-partial')).toHaveTextContent('파일 1개는 일반 파일이 아니라 읽지 않았어요.');
    expect(screen.getByTestId('harness-improve-partial').querySelectorAll('li')).toHaveLength(2);
  });
});

function StripInIts({ state }: { state: HarnessImproveState }) {
  return <StatusStrip state={state} t={useTranslations('harnessImprove')} />;
}

describe('the status strip', () => {
  const checkedAtMs = improveStateFixture().status.checkedAtMs!;
  const mountStatus = (state: HarnessImproveState, { now, locale = 'en' }: { now: number; locale?: 'en' | 'ko' }) =>
    render(
      <IntlProvider locale={locale} messages={locale === 'ko' ? ko : en} timeZone="UTC" now={new Date(now)}>
        <StripInIts state={state} />
      </IntlProvider>,
    );

  it('reads a check that ended after the component clock last ticked as just now, in either language', () => {
    mountStatus(improveStateFixture(), { now: checkedAtMs - 20_000 });
    expect(screen.getByTestId('harness-improve-status').textContent).toBe('Checked just now · read 42 sessions');
  });

  it('puts the sessions still being written after what it read, in tertiary ink', () => {
    const fixture = improveStateFixture();
    mountStatus({ ...fixture, read: { ...fixture.read, sessions: 2, waitingSessions: 3 } }, { now: checkedAtMs - 20_000, locale: 'ko' });
    expect(screen.getByTestId('harness-improve-status').textContent).toBe('방금 점검 · 세션 2개 읽음');
    expect(screen.getByTestId('harness-improve-waiting').textContent).toBe('아직 진행 중인 세션 3개는 끝나고 30분 뒤에 읽어요');
  });

  it('names minutes ago once a minute has passed', () => {
    mountStatus(improveStateFixture(), { now: checkedAtMs + 5 * 60_000, locale: 'ko' });
    expect(screen.getByTestId('harness-improve-status')).toHaveTextContent('5분 전 점검');
  });
});
