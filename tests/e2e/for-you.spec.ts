import { expect, test, type Page } from '@playwright/test';

import type { HarnessImproveState } from '../../src/shared/lib/harness-improve/tauri-harness-improve';
import { boardAnswer, worktreeAnswer } from '../helpers/work-status-answers';
import { fakeOperations } from './fake-operations';
import { longQuestion, shortQuestion, type AskedQuestion } from './for-you-documents-fixture';
import { installDesktopRailRuntime, mountDesktopVault } from './desktop-rail-arrival-harness';
import { installHarnessRuntime, mountHarnessVault } from './harness-tab-fixture';
import type { ForYouVaultRows, QuestionRow, RowDocument } from '../../src/shared/lib/vault-folder/native-vault/tauri-for-you';
import { installLibraryWorkHarness } from './library-work-harness';
import { openFolderFromFirstRun } from './open-folder';
import { waitForAnimationsDone } from './settle';
import { MAP_CHAT_DOOR } from './map-chat-door';
import { AREA_GAP, AREA_INSET, SHEET_GAP } from './page-fit';
import type { SampleSession } from './monitor-sessions-fixture';
import { taskOf } from './work-screen-fixture';

/**
 * For you behind the desktop bridge. The documents' rows are what Rust's `for_you_rows` answers
 * (`src-tauri/crates/vault-document/src/for_you.rs` proves which lines it admits); here a stub
 * answers them, and every command the page sends is recorded so the visit is shown to write nothing.
 */
const VAULT_ROWS = {
  kept: [{ slug: 'capabilities/payment', note: null, questions: [{ line: 12, statement: 'Who owns refunds?' }, { line: 14, statement: 'Which currency first?' }], name: 'Payment', domain: 'Checkout' }],
  questions: [{ slug: 'capabilities/catalog', line: 8, statement: 'Is the catalog cached per region?', name: 'Catalog', domain: null }],
  documents: [],
};

type CommandLog = { __forYouCommands: string[] };

async function answerVaultRows(page: Page, answer: ForYouVaultRows = VAULT_ROWS) {
  await page.addInitScript((rows) => {
    const internals = (window as unknown as {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    const log: string[] = [];
    (window as unknown as CommandLog).__forYouCommands = log;
    internals.invoke = (command, args = {}) => {
      log.push(command);
      if (command === 'for_you_rows') return Promise.resolve(rows);
      if (command === 'for_you_row_count') return Promise.resolve(rows.kept.length + rows.questions.length);
      return inner(command, args);
    };
  }, answer);
}

test('admits a question and a kept concept, its questions in its detail, and writes nothing', async ({ page }) => {
  await installDesktopRailRuntime(page);
  await answerVaultRows(page);
  await mountDesktopVault(page);
  await expect(page.getByTestId('app-nav-rail-badge-forYou')).toHaveText('2');

  await page.evaluate(() => (window as unknown as CommandLog).__forYouCommands.splice(0));
  await page.getByTestId('app-nav-rail-item-forYou').click();
  await expect(page.getByTestId('for-you')).toHaveAttribute('data-for-you-state', 'rows');

  const rows = page.getByTestId('for-you-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveText(/Is the catalog cached per region\?/);
  await expect(rows.nth(0)).toContainText('Catalog');
  await expect(rows.nth(1)).toHaveAttribute('data-row-kind', 'kept');
  await expect(rows.nth(1)).toContainText('Who owns refunds?');
  await expect(rows.nth(1)).toContainText('Payment');
  await rows.nth(1).click();
  await expect(page.getByTestId('for-you-ask')).toHaveText('Who owns refunds?');
  await expect(page.getByTestId('for-you-others')).toContainText('Which currency first?');

  const sent = await page.evaluate(() => (window as unknown as CommandLog).__forYouCommands);
  expect(sent.filter((command) => /write|save|patch|delete|remove|rename|apply|keep_|undo/.test(command))).toEqual([]);
});

test("an Atlas agent's ask stands first, opens its conversation, and leaves once rejected there", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  const harness = await installLibraryWorkHarness(page, {});
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');
  await page.getByTestId(MAP_CHAT_DOOR).click();
  const chat = page.getByTestId('agent-talk-panel');
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  await chat.getByRole('textbox').fill('Write the architecture page.');
  await page.getByTestId('talk-send').click();
  await harness.read(page);
  await harness.wait(page);
  await expect(page.getByTestId('talk-permission-card')).toBeVisible();

  await page.getByTestId('app-nav-rail-item-forYou').click();
  const first = page.getByTestId('for-you-row').first();
  await expect(first).toHaveAttribute('data-row-kind', 'ask');
  await expect(first).toContainText('wants to change');
  // Its first minute carries no age, only that it just stopped.
  await expect(first.getByTestId('for-you-age')).toHaveCount(0);
  await expect(page.getByTestId('for-you-stop-clock')).toHaveText('Stopped just now');
  await expect(page.getByTestId('for-you-fact-task')).toContainText('Write the architecture page.');

  await page.getByTestId('for-you-action').click();
  await expect(page).toHaveURL(/\/topology\//);
  const card = page.getByTestId('talk-permission-card');
  await expect(card).toBeInViewport();
  await card.getByTestId('talk-permission-reject').click();
  await expect(card).toHaveCount(0);

  await page.getByTestId('app-nav-rail-item-forYou').click();
  await expect(page.getByTestId('for-you')).toBeVisible();
  await expect(page.locator('[data-testid="for-you-row"][data-row-kind="ask"]')).toHaveCount(0);
});

const NOW = Date.now();
const DAY = 86_400_000;

/** One scene of the page: how many proposals Improve holds, the documents' questions, and Claude Code's sessions. */
interface Scene {
  proposals: number;
  questions?: QuestionRow[];
  documents?: RowDocument[];
  /** Sessions by worktree and state; absent leaves the session list to the runtime. */
  sessions?: { worktree: string; branch?: string; state: 'waitingApproval' | 'waitingAnswer' | 'working' }[];
}

async function installScene(page: Page, { proposals, questions = [], documents = [], sessions }: Scene) {
  const improve: HarnessImproveState = {
    status: { kind: 'checked', done: 0, total: 0, checkedAtMs: NOW - 3_600_000 },
    noticeShown: true,
    managed: false,
    proposals: [],
    moreCount: 0,
    badgeCount: proposals,
    notices: [],
    weekly: { rows: [], startingSessions: null, weekSessions: [], thisWeekEarly: false },
    kept: [],
    loadedBytes: 11_480,
    load: { indexBytes: 2_310, indexLines: 24, instructionBytes: 9_170, codexBytes: null },
    read: {
      sessions: 42, subagents: 17, waitingSessions: 0, waitingSubagents: 0, skippedLongCommands: 0,
      fromAtMs: NOW - 28 * DAY, toAtMs: NOW - 3_600_000, folders: [], notes: 6, memoryPath: null,
      enabled: true, retention: 'd120', interval: 'h6', dismissed: [],
    },
    memoryFolders: [],
    chosenFolderMissing: false,
    partial: [],
  };
  await page.addInitScript(({ improve, questions, documents, hasSessions }: { improve: HarnessImproveState; questions: QuestionRow[]; documents: RowDocument[]; hasSessions: boolean }) => {
    type Internals = { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    internals.invoke = (command, args = {}) => {
      if (command === 'for_you_rows') return Promise.resolve({ kept: [], questions, documents });
      if (command === 'for_you_row_count') return Promise.resolve(questions.length);
      if (hasSessions && command.startsWith('work_status_')) return Promise.resolve(null);
      if (!command.startsWith('harness_improve_')) return inner(command, args);
      return Promise.resolve(command === 'harness_improve_state' ? structuredClone(improve) : null);
    };
  }, { improve, questions, documents, hasSessions: sessions !== undefined });
  await fakeOperations(page, { acts_cut_off: () => [] });
  if (!sessions) return;
  const branches = new Map(sessions.map((session) => [session.worktree, session.branch ?? null]));
  await fakeOperations(page, {
    work_status_read: () => boardAnswer({
      root: '/Users/probe/storefront', repository: 'storefront', host: 'github.com',
      worktrees: [...branches].map(([name, branch]) => worktreeAnswer(name, { branch, path: `/Users/probe/storefront/.claude/worktrees/${name}` })),
    }),
    work_status_agent_sessions: () => ({ status: 'read', readSerial: 1, rows: sessions.map((session, at) => ({ worktreeId: session.worktree, pid: 100 + at, state: session.state })) }),
  });
}

const step = (at: number): QuestionRow => ({ slug: `capabilities/question-${String(at).padStart(2, '0')}`, line: 4 + at, statement: `Does step ${at + 1} need its own check?`, name: `Step ${at + 1}`, domain: 'Agent access' });
const WORKING: Scene['sessions'] = [{ worktree: 'main-4', state: 'working' }, { worktree: 'feat-for-you-rows', state: 'working' }, { worktree: 'fix-release-notes', state: 'working' }];
const asked = (...rows: AskedQuestion[]) => ({ questions: rows.map((row) => row.question), documents: rows.map((row) => row.document) });
/** The question's one primary act: send the answer, or connect the agent that would. */
const SEND = '[data-testid="for-you-record"], [data-testid="for-you-connect"]';
const ROW = (kind: string) => `[data-testid="for-you-row"][data-row-kind="${kind}"]`;

type SceneName = 'question' | 'short' | 'session' | 'busy' | 'calm';

/** Every form the page takes but an Atlas agent's ask, which only a real conversation raises. */
function sceneOf(name: SceneName, locale: 'ko' | 'en'): Scene {
  const long = asked(longQuestion(locale));
  const waiting: Scene['sessions'] = [{ worktree: 'main-4', branch: 'feat/needs-input-layout', state: 'waitingApproval' }, { worktree: 'fix-release-notes', state: 'working' }];
  switch (name) {
    case 'question':
      return { proposals: 3, ...long, sessions: WORKING };
    case 'short':
      return { proposals: 3, ...asked(shortQuestion(locale)), sessions: WORKING };
    case 'session':
      return { proposals: 3, ...asked(longQuestion(locale), shortQuestion(locale)), sessions: waiting };
    case 'busy':
      return { proposals: 5, questions: Array.from({ length: 31 }, (_, at) => step(at)), sessions: [...waiting, { worktree: 'feat-for-you-rows', branch: 'feat/for-you-rows', state: 'waitingAnswer' }] };
    case 'calm':
      return { proposals: 3, sessions: WORKING };
  }
}

async function openScene(page: Page, name: SceneName, locale: 'ko' | 'en') {
  await installHarnessRuntime(page);
  await installScene(page, sceneOf(name, locale));
  await mountHarnessVault(page);
  await page.goto(`/${locale}/for-you/`);
  await expect(page.getByTestId('for-you')).toHaveAttribute('data-for-you-state', name === 'calm' ? 'calm' : 'rows');
  // The session list answers after the documents, so the scene has settled once every group stands.
  if (name === 'calm') await expect(page.getByTestId('for-you-calm-improve')).toBeVisible();
  else for (const group of ['questions', ...(name === 'session' || name === 'busy' ? ['stopped'] : [])]) await expect(page.getByTestId(`for-you-group-${group}`)).toBeVisible();
  if (name === 'session') await page.locator(ROW('session')).first().click();
  await expect(page.getByTestId('for-you-detail-leaving')).toHaveCount(0);
  await page.mouse.move(0, 0);
  await waitForAnimationsDone(page.locator('body'));
}

/** Rust's reading of every waiting command: shown whole, or cut. */
const answerCommandRead = (page: Page, whole: boolean) =>
  fakeOperations(page, {
    work_status_command_line: ({ command }) => ({ line: { words: whole ? [command] : ['pnpm', 'build'], full: command, description: null, scriptLines: null, kind: 'test' }, push: null, whole }),
  });

/** A chain and a loop: more than one command, so Rust shows only its first and never calls it whole. */
const CHAINED_COMMAND = 'pnpm build && for width in 1040 1440 1728; do\n  node scripts/design/ui-look.mjs --route=/ko/for-you/ --widths=$width --out=shots/$width\ndone';

/** An Atlas agent stopped on a command, over the conversation that raised it. */
async function openStoppedAgent(page: Page, locale: 'ko' | 'en', whole = true, permissionNamesFolder = true) {
  const harness = await installLibraryWorkHarness(page, { runtimeId: 'codex-acp', permissionCommand: whole ? 'pnpm vitest run src/views/for-you' : CHAINED_COMMAND, permissionNamesFolder });
  await answerVaultRows(page, { kept: [], ...asked(longQuestion(locale)) });
  await answerCommandRead(page, whole);
  await openFolderFromFirstRun(page, 'en');
  await page.goto(`/${locale}/topology/?guides=off`);
  await page.getByTestId(MAP_CHAT_DOOR).click();
  const chat = page.getByTestId('agent-talk-panel');
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  await chat.getByRole('textbox').fill(locale === 'ko' ? '이 화면이 창 높이를 다 쓰게 바꾸고, 바뀐 화면의 테스트를 돌려 줘.' : 'Make this screen use the whole window, then run its tests.');
  await page.getByTestId('talk-send').click();
  await harness.read(page);
  await harness.wait(page);
  await expect(page.getByTestId('talk-permission-card')).toBeVisible();
  await page.getByTestId('app-nav-rail-item-forYou').click();
  await expect(page.getByTestId('for-you-detail')).toHaveAttribute('data-row-kind', 'ask');
  await expect(page.getByTestId(whole ? 'for-you-deny' : 'for-you-action')).toBeVisible();
  await page.mouse.move(0, 0);
  await waitForAnimationsDone(page.locator('body'));
  return harness;
}

test.describe("an Atlas agent's command answered on its card", () => {
  test.use({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } });
  const answersOf = (harness: Awaited<ReturnType<typeof installLibraryWorkHarness>>) =>
    harness.agents.calls.flatMap((call) => (call.method === 'answered' ? [call.params.answer.kind] : []));

  test('Enter only focuses Deny, held or not; one press sends its one answer and focus stands on the next row', async ({ page }) => {
    const harness = await openStoppedAgent(page, 'en');
    await page.getByTestId('for-you-row').first().focus();
    await page.keyboard.down('Enter');
    // A second down without an up is what a held key sends.
    await page.keyboard.down('Enter');
    await expect(page.getByTestId('for-you-deny')).toBeFocused();
    await page.keyboard.up('Enter');
    expect(answersOf(harness)).toEqual([]);

    await page.keyboard.press('Enter');
    await expect.poll(() => answersOf(harness)).toEqual(['refuse']);
    const next = page.locator(ROW('question'));
    await expect(next).toBeFocused();
    await expect(next).toHaveAttribute('aria-current', 'true');
    await expect(page.locator(ROW('ask'))).toHaveCount(0);
    await expect(page.getByText('Denied. The agent does not do this.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  });

  test('a command whose folder the agent did not name says so beside its buttons', async ({ page }) => {
    await openStoppedAgent(page, 'en', true, false);
    await expect(page.getByTestId('for-you-detail')).toContainText('The agent did not say which folder this runs in.');
    await expect(page.getByTestId('for-you-deny')).toBeVisible();
  });

  test('a command Rust cut offers no Allow, only its conversation', async ({ page }) => {
    await openStoppedAgent(page, 'en', false);
    await expect(page.getByTestId('for-you-allow')).toHaveCount(0);
    await expect(page.getByTestId('for-you-detail').getByRole('button')).toHaveCount(1);
    await expect(page.getByTestId('for-you-foot')).toContainText('Only one short, plain command can be allowed here');
    await page.getByTestId('for-you-action').click();
    await expect(page).toHaveURL(/\/topology\//);
  });
});

/** The narrowest window the app supports, then the ones the design was drawn at. */
const WINDOWS = [{ width: 1040, height: 720 }, { width: 1440, height: 900 }, { width: 1728, height: 1084 }, { width: 2400, height: 1350 }];

/** Text that runs past a pane's right edge, and any pane or page wider than its window. */
const overflowing = (page: Page) =>
  page.evaluate(() => {
    const wide: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth) wide.push('page');
    for (const pane of document.querySelectorAll<HTMLElement>('[data-testid="for-you-stage"], [data-testid="for-you-queue"], [data-pane-scroll]')) {
      if (pane.scrollWidth > pane.clientWidth) wide.push(`${pane.dataset.testid ?? 'scroller'} ${pane.scrollWidth} > ${pane.clientWidth}`);
      const edge = pane.getBoundingClientRect().right;
      for (const element of pane.querySelectorAll('p, h2, h3, li, dd, code, button')) {
        if (element.getBoundingClientRect().right > edge + 0.5) wide.push(element.textContent!.slice(0, 40));
      }
    }
    return wide;
  });

test.describe('the two panes fill the page', () => {
  test.use({ colorScheme: 'dark' });

  for (const size of WINDOWS) {
    test(`at ${size.width}: both reach the foot, each answer is in view, and nothing runs wide`, async ({ page }) => {
      await page.setViewportSize(size);
      await openScene(page, 'question', 'en');
      const bar = (await page.getByTestId('status-bar').boundingBox())!;
      for (const pane of ['for-you-queue', 'for-you-stage']) {
        const box = (await page.getByTestId(pane).boundingBox())!;
        const foot = pane === 'for-you-stage' ? AREA_INSET : 0;
        expect(Math.abs(box.y + box.height - (bar.y - SHEET_GAP - foot)), pane).toBeLessThanOrEqual(1);
      }
      const stageBox = (await page.getByTestId('for-you-stage').boundingBox())!;
      expect(Math.abs(stageBox.x + stageBox.width - (size.width - SHEET_GAP - AREA_GAP))).toBeLessThanOrEqual(1);
      await expect(page.getByTestId('for-you-quote')).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('for-you-sheet')).toBeVisible();
      await expect(page.locator(SEND)).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('for-you-document-head')).toBeInViewport({ ratio: 1 });
      expect((await page.getByTestId('for-you-detail').innerText()).split('\n').filter(Boolean).slice(0, 2)).toEqual([await page.getByTestId('for-you-who').innerText(), await page.getByTestId('for-you-quote').innerText()]);
      await expect(page.getByTestId('for-you').locator('canvas')).toHaveCount(0);
      await expect(page.getByTestId('app-nav-rail-badge-forYou')).toHaveText('1');
      expect(await overflowing(page)).toEqual([]);
    });
  }

  test('nothing to answer takes the whole page, counts nothing, and leads to the memory proposals in Harness', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openScene(page, 'calm', 'en');
    await expect(page.getByTestId('for-you-calm')).toHaveText('Nothing needs your answer now');
    await expect(page.getByTestId('app-nav-rail-badge-forYou')).toHaveCount(0);
    const [work, stage] = [(await page.getByTestId('for-you-work').boundingBox())!, (await page.getByTestId('for-you-stage').boundingBox())!];
    expect(Math.abs(stage.width + AREA_GAP - work.width)).toBeLessThanOrEqual(1);
    expect(await overflowing(page)).toEqual([]);
    await page.getByTestId('for-you-calm-improve').getByRole('link').click();
    await expect(page).toHaveURL(/\/architecture\/\?view=improve/);
  });
});

/** The word on an answered request stands while the person is already on the next item, so it covers none of that item's buttons. */
test.describe('the toast after Deny', () => {
  test.use({ colorScheme: 'dark' });

  for (const { width, height } of WINDOWS.slice(0, 3)) {
    test(`leaves the next item's buttons clear at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openStoppedAgent(page, 'ko');
      await page.getByTestId('for-you-deny').click();
      const toast = page.locator('[data-sonner-toast]').first();
      await expect(toast).toBeVisible();
      await expect(page.getByTestId('for-you-detail')).toHaveAttribute('data-row-kind', 'question');
      const stage = page.locator('[data-stage-phase]:not([data-stage-phase="leave"])');
      await waitForAnimationsDone(page.locator('body'));
      await expect(async () => {
        const box = (await toast.boundingBox())!;
        const buttons = await stage.getByRole('button').all();
        expect(buttons.length).toBeGreaterThan(0);
        for (const button of buttons) {
          const at = (await button.boundingBox())!;
          const apart = at.y + at.height <= box.y || box.y + box.height <= at.y || at.x + at.width <= box.x || box.x + box.width <= at.x;
          expect(apart, `${await button.textContent()} under the toast`).toBe(true);
        }
      }).toPass({ timeout: 5_000 });
    });
  }
});

/** With `FOR_YOU_SHOTS=<dir>`, every form in both languages at the widths the design names. */
const SHOTS = process.env.FOR_YOU_SHOTS;
test.describe('every form, captured', () => {
  test.skip(!SHOTS, 'set FOR_YOU_SHOTS to a folder to capture');
  test.use({ colorScheme: 'dark' });
  for (const locale of ['ko', 'en'] as const) {
    for (const size of WINDOWS) {
      for (const name of ['question', 'short', 'session', 'busy', 'calm'] as const) {
        test(`${name} in ${locale} at ${size.width}`, async ({ page }) => {
          await page.setViewportSize(size);
          await openScene(page, name, locale);
          await page.screenshot({ path: `${SHOTS}/${locale}_${name}@${size.width}.png` });
        });
      }
      test(`stopped in ${locale} at ${size.width}`, async ({ page }) => {
        await page.setViewportSize(size);
        await openStoppedAgent(page, locale);
        await page.screenshot({ path: `${SHOTS}/${locale}_stopped@${size.width}.png` });
      });
      test(`a cut command in ${locale} at ${size.width}`, async ({ page }) => {
        await page.setViewportSize(size);
        await openStoppedAgent(page, locale, false);
        await page.screenshot({ path: `${SHOTS}/${locale}_stopped-cut@${size.width}.png` });
      });
    }
  }
});

test("the name of a waiting task stands whole beside Japanese words, in the smallest window too", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  const name = 'DOCS-214 explain free shipping before the coupon';
  const task = taskOf(NOW, { branch: 'feat/needs-input-layout', name, pid: 100 } as SampleSession, { folder: '/Users/probe/storefront/.claude/worktrees/main-4' });
  await installHarnessRuntime(page);
  await installScene(page, sceneOf('session', 'en'));
  await page.addInitScript((started) => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, ...rest: unknown[]): Promise<unknown> } }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    internals.invoke = (command, ...rest) => (command === 'started_work_list' ? Promise.resolve({ is: 'done', value: [started] }) : inner(command, ...rest));
  }, task);
  await mountHarnessVault(page);
  await page.goto('/ja/for-you/');
  await page.locator(ROW('session')).first().click();
  const shown = page.getByTestId('for-you-who').last().getByText(name);
  await expect(shown).toBeVisible();
  await expect(page.getByTestId('for-you-stop-clock').last()).toBeVisible();
  expect(await shown.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});
