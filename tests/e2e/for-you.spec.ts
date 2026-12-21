import { expect, test, type Page } from '@playwright/test';

import type { HarnessImproveDismissed, HarnessImproveKeptRow, HarnessImproveProposal, HarnessImproveState } from '../../src/shared/lib/harness-improve/tauri-harness-improve';
import { installDesktopRailRuntime, mountDesktopVault } from './desktop-rail-arrival-harness';
import { installHarnessRuntime, mountHarnessVault } from './harness-tab-fixture';
import { installLibraryWorkHarness } from './library-work-harness';
import { openFolderFromFirstRun } from './open-folder';
import { waitForAnimationsDone } from './settle';

/**
 * For you behind the desktop bridge. The documents' rows are what Rust's `for_you_rows` answers
 * (`src-tauri/crates/vault-document/src/for_you.rs` proves which lines it admits); here a stub
 * answers them, and every command the page sends is recorded so the visit is shown to write nothing.
 */
const VAULT_ROWS = {
  kept: [{ slug: 'capabilities/payment', note: null, questions: [{ line: 12, statement: 'Who owns refunds?' }, { line: 14, statement: 'Which currency first?' }], name: 'Payment', domain: 'Checkout' }],
  questions: [{ slug: 'capabilities/catalog', line: 8, statement: 'Is the catalog cached per region?', name: 'Catalog', domain: null }],
};

type CommandLog = { __forYouCommands: string[] };

async function answerVaultRows(page: Page) {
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
  }, VAULT_ROWS);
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
  await expect(rows.nth(0)).toHaveAttribute('data-row-kind', 'kept');
  await expect(rows.nth(0)).toContainText('Payment is kept for your decision');
  await expect(rows.nth(1)).toContainText('Catalog');
  await expect(rows.nth(1)).toHaveText(/Is the catalog cached per region\?/);
  await expect(page.getByTestId('for-you-evidence')).toContainText('Who owns refunds?');
  await expect(page.getByTestId('for-you-evidence')).toContainText('Which currency first?');

  const sent = await page.evaluate(() => (window as unknown as CommandLog).__forYouCommands);
  expect(sent.filter((command) => /write|save|patch|delete|remove|rename|apply|keep_|undo/.test(command))).toEqual([]);
});

test("an Atlas agent's ask stands first, opens its conversation, and leaves once rejected there", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  const harness = await installLibraryWorkHarness(page, {});
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/?guides=off');
  await page.getByTestId('topology-vault-agent-toggle').click();
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await chat.getByRole('textbox').fill('Write the architecture page.');
  await page.getByTestId('acp-chat-send').click();
  await harness.read(page);
  await harness.wait(page);
  await expect(page.getByTestId('acp-permission-card')).toBeVisible();

  await page.getByTestId('app-nav-rail-item-forYou').click();
  const first = page.getByTestId('for-you-row').first();
  await expect(first).toHaveAttribute('data-row-kind', 'ask');
  await expect(first).toContainText('wants to change');
  await expect(first.getByTestId('for-you-age')).toHaveText(/minute/);
  await expect(page.getByTestId('for-you-evidence')).toContainText('Write the architecture page.');

  await page.getByTestId('for-you-action').click();
  await expect(page).toHaveURL(/\/topology\//);
  const card = page.getByTestId('acp-permission-card');
  await expect(card).toBeInViewport();
  await card.getByTestId('acp-permission-reject').click();
  await expect(card).toHaveCount(0);

  await page.getByTestId('app-nav-rail-item-forYou').click();
  await expect(page.getByTestId('for-you')).toBeVisible();
  await expect(page.locator('[data-testid="for-you-row"][data-row-kind="ask"]')).toHaveCount(0);
});

const NOW = Date.now();
const DAY = 86_400_000;

function proposal(kind: HarnessImproveProposal['kind'], problem: Partial<HarnessImproveProposal['problem']>): HarnessImproveProposal {
  return {
    kind,
    netShare: 0.06,
    cost: { tokens: 310_000, minutes: null, share: 0.06 },
    problem: { count: null, total: null, sessions: null, messages: null, calls: null, contextTokens: null, sizeChars: null, tool: null, minutes: null, longestMinutes: null, ...problem },
    evidence: [{ session8: '3f2a9c01', atMs: NOW - 8 * DAY, agent: null, figure: 41_000 }],
    learning: null,
    triggerAtMs: NOW - 7 * DAY,
    file: `atlas-${kind}.md`,
    bytesAdded: 132,
  };
}

const LONG_SESSION = proposal('longSession', { count: 4, total: 12, messages: 21, contextTokens: 310_000 });
const WAIT_TURNS = proposal('waitTurns', { sessions: 6, turns: 38, largest: 12 });

/** One scene of the page: what Improve holds, the documents' questions, and Claude Code's sessions. */
interface Scene {
  proposals: HarnessImproveProposal[];
  kept?: HarnessImproveKeptRow[];
  dismissed?: HarnessImproveDismissed[];
  questions?: { slug: string; line: number; statement: string; name: string; domain: string | null }[];
  /** Sessions by worktree and state; absent leaves the session list to the runtime. */
  sessions?: { worktree: string; state: 'waitingApproval' | 'waitingAnswer' | 'working' }[];
  memoryPath?: string | null;
  /** Keep answers Rust's refusal for a file changed since the check, and writes nothing. */
  keepRefused?: boolean;
}

/** Each Keep's arguments as the page sent them. */
type KeepLog = { __forYouKeeps: Record<string, unknown>[] };

/**
 * Improve's bridge as a store: Not now moves a proposal into `dismissed` and Restore moves it back;
 * Keep moves it into `kept` and Undo moves it back, so For you and Improve read one state. By default the documents hold no question, so the queue is
 * Improve's.
 */
async function installImproveStore(page: Page, scene: Scene = { proposals: [LONG_SESSION, WAIT_TURNS] }) {
  const state: HarnessImproveState = {
    status: { kind: 'checked', done: 0, total: 0, checkedAtMs: NOW - 3_600_000 },
    noticeShown: true,
    managed: false,
    proposals: scene.proposals,
    moreCount: 0,
    badgeCount: scene.proposals.length,
    notices: [],
    weekly: { rows: [], startingSessions: null, weekSessions: [], thisWeekEarly: false },
    kept: scene.kept ?? [],
    loadedBytes: 11_480,
    load: { indexBytes: 2_310, indexLines: 24, instructionBytes: 9_170, codexBytes: null },
    read: {
      sessions: 42, subagents: 17, waitingSessions: 0, waitingSubagents: 0, skippedLongCommands: 0,
      fromAtMs: NOW - 28 * DAY, toAtMs: NOW - 3_600_000, folders: [], notes: 6, memoryPath: scene.memoryPath ?? null,
      enabled: true, retention: 'd120', interval: 'h6', dismissed: scene.dismissed ?? [],
    },
    memoryFolders: [],
    partial: [],
  };
  const questions = scene.questions ?? [];
  const sessions = scene.sessions ?? null;
  const keepRefused = scene.keepRefused ?? false;
  await page.addInitScript(({ initial, questions, sessions, keepRefused }: { initial: HarnessImproveState; questions: Scene['questions']; sessions: Scene['sessions'] | null; keepRefused: boolean }) => {
    type Internals = { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    const held = structuredClone(initial);
    const aside = new Map<string, HarnessImproveState['proposals'][number]>();
    const keeps: Record<string, unknown>[] = [];
    (window as unknown as KeepLog).__forYouKeeps = keeps;
    const worktrees = [...new Set((sessions ?? []).map((session) => session.worktree))].map((name) => ({ id: name, path: `/Users/probe/storefront/.claude/worktrees/${name}` }));
    internals.invoke = (command, args = {}) => {
      if (command === 'for_you_rows') return Promise.resolve({ kept: [], questions });
      if (command === 'for_you_row_count') return Promise.resolve(questions!.length);
      if (sessions && command === 'work_status_read') return Promise.resolve({ status: 'ready', root: '/Users/probe/storefront', repository: 'storefront', host: 'github.com', baseBranch: 'main', agentProcessesRead: { kind: 'known' }, worktrees });
      if (sessions && command === 'work_status_agent_sessions') {
        return Promise.resolve({ status: 'read', readSerial: 1, rows: sessions.map((session, at) => ({ worktreeId: session.worktree, pid: 100 + at, state: session.state })) });
      }
      if (sessions && command.startsWith('work_status_')) return Promise.resolve(null);
      if (!command.startsWith('harness_improve_')) return inner(command, args);
      const kind = (args as { kind?: string }).kind;
      if (command === 'harness_improve_dismiss') {
        const at = held.proposals.findIndex((row) => row.kind === kind);
        if (at >= 0) aside.set(kind!, held.proposals.splice(at, 1)[0]!);
        held.read.dismissed.push({ kind: kind as never, mode: 'notNow', atMs: Date.now(), bar: null });
      }
      if (command === 'harness_improve_restore' && aside.has(kind!)) {
        held.proposals.unshift(aside.get(kind!)!);
        aside.delete(kind!);
        held.read.dismissed = held.read.dismissed.filter((row) => row.kind !== kind);
      }
      if (command === 'harness_improve_keep') {
        keeps.push(structuredClone(args));
        const at = held.proposals.findIndex((row) => row.kind === kind);
        if (keepRefused || at < 0) return Promise.reject(keepRefused ? 'changedSince' : 'held');
        const kept = held.proposals.splice(at, 1)[0]!;
        aside.set(`keep-${kind}`, kept);
        const row = { keepId: `keep-${kind}`, atMs: Date.now(), kind: kept.kind, file: kept.file, before: null, after: null, watching: 0, verdict: null, edited: false, bytesAdded: kept.bytesAdded };
        held.kept.unshift(row);
        return Promise.resolve(structuredClone(row));
      }
      if (command === 'harness_improve_undo') {
        const keepId = (args as { keepId?: string }).keepId!;
        if (aside.has(keepId)) held.proposals.unshift(aside.get(keepId)!);
        aside.delete(keepId);
        held.kept = held.kept.filter((row) => row.keepId !== keepId);
      }
      if (command === 'harness_improve_state') return Promise.resolve(structuredClone(held));
      return Promise.resolve(null);
    };
  }, { initial: state, questions, sessions, keepRefused });
}

test.describe('a Claude Code memory proposal', () => {
  test.use({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } });

  test.beforeEach(async ({ page }) => {
    await installHarnessRuntime(page);
    await installImproveStore(page);
    await mountHarnessVault(page);
    await page.goto('/en/for-you/');
    await expect(page.getByTestId('for-you')).toHaveAttribute('data-for-you-state', 'rows');
  });

  test('shows its note as a new file, and keeps both answers in view at the end of the stage', async ({ page }) => {
    const stage = page.getByTestId('for-you-detail');
    await expect(stage.getByTestId('for-you-rule')).toContainText('/clear');
    await expect(stage.getByTestId('for-you-new-file')).toHaveText("New file in Claude Code's memory folder");
    await stage.evaluate((element) => element.parentElement?.scrollTo({ top: element.parentElement.scrollHeight }));
    await expect(stage.getByTestId('for-you-action')).toBeInViewport();
    await expect(stage.getByTestId('for-you-not-now')).toBeInViewport();
  });

  test('N sets it aside, selects the next row and offers Undo; no key fires in a field or mid-composition', async ({ page }) => {
    const rows = page.getByTestId('for-you-row');
    await expect(rows).toHaveCount(2);

    // Typed into a field, or still being composed, N is the input method's, not Not now.
    await page.evaluate(() => {
      const field = document.createElement('input');
      field.id = 'probe-field';
      document.body.append(field);
    });
    await page.locator('#probe-field').press('n');
    await page.evaluate(() => {
      document.getElementById('probe-field')?.remove();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ㅜ', code: 'KeyN', isComposing: true, bubbles: true }));
    });
    await expect(rows).toHaveCount(2);

    await rows.first().focus();
    await page.keyboard.press('n');
    await expect(page.locator('[data-testid="for-you-row"][data-row-kind="harness"]:not([data-row-phase="leave"] *)')).toHaveCount(1);
    await expect(rows.last()).toHaveAttribute('aria-current', 'true');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(rows).toHaveCount(2);

    // Improve reads the same store: the proposal is back there too.
    await page.goto('/en/architecture/?view=improve');
    await expect(page.locator('[data-testid="harness-improve-detail"][data-kind="longSession"]')).toBeVisible({ timeout: 30_000 });
  });

  test("Enter presses Improve's Keep with the kind and locale alone; the toast names the file and Undo brings it back", async ({ page }) => {
    const rows = page.getByTestId('for-you-row');
    await expect(page.getByTestId('for-you-detail').getByTestId('for-you-action')).toHaveText(/^Keep/);
    await rows.first().focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('New task, new session: kept in atlas-longSession.md.')).toBeVisible();
    await expect(page.locator('[data-testid="for-you-row"][data-row-kind="harness"]:not([data-row-phase="leave"] *)')).toHaveCount(1);
    expect(await page.evaluate(() => (window as unknown as KeepLog).__forYouKeeps)).toEqual([{ repoRoot: expect.any(String), kind: 'longSession', locale: 'en' }]);

    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(rows).toHaveCount(2);
  });
});

test.describe('a Keep Rust refuses', () => {
  test.use({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } });

  test('writes nothing, keeps the row and says why in one line', async ({ page }) => {
    await installHarnessRuntime(page);
    await installImproveStore(page, { proposals: [LONG_SESSION, WAIT_TURNS], keepRefused: true });
    await mountHarnessVault(page);
    await page.goto('/en/for-you/');
    const stage = page.getByTestId('for-you-detail');
    await stage.getByTestId('for-you-action').click();
    await expect(stage.getByTestId('for-you-refused')).toContainText('atlas-longSession.md changed after the check');
    await expect(page.getByTestId('for-you-row')).toHaveCount(2);
  });
});

const kept = (row: Partial<HarnessImproveKeptRow>): HarnessImproveKeptRow => ({
  keepId: 'k1', atMs: NOW - 9 * DAY, kind: 'waitTurns', file: 'atlas-waitTurns.md', before: 6.3, after: 1.8, watching: null,
  verdict: { kind: 'helped', low: 4, high: 8, sessions: 15 }, edited: false, bytesAdded: 120, ...row,
});
const question = (slug: string, line: number, statement: string, name: string, domain: string | null) => ({ slug, line, statement, name, domain });
const WORKING = [{ worktree: 'main-4', state: 'working' as const }, { worktree: 'feat-for-you-rows', state: 'working' as const }, { worktree: 'fix-release-notes', state: 'working' as const }];
const ORGANIZATION = question('capabilities/organization-folder', 32, 'Do shell commands and agents outside ACP need a judge of their own?', 'Organization', "People's workbench");
const THREE = [LONG_SESSION, WAIT_TURNS, proposal('overlap', { sessions: 9, minutes: 41, peak: 4 })];

/** The four states the design names: a proposal, a question, stopped agents, and nothing waiting. */
const SCENES: Record<'four' | 'fourq' | 'busy' | 'calm', { scene: Scene; select?: string }> = {
  four: { scene: { proposals: THREE, questions: [ORGANIZATION], sessions: WORKING, memoryPath: '/Users/probe/.claude/projects/storefront/memory' }, select: '[data-testid="for-you-row"][data-row-kind="harness"]' },
  fourq: { scene: { proposals: THREE, questions: [ORGANIZATION], sessions: WORKING } },
  busy: {
    scene: {
      proposals: [LONG_SESSION, proposal('bigOutput', { count: 23, sessions: 7, sizeChars: 48_000, tool: 'Bash' }), WAIT_TURNS, proposal('overlap', { sessions: 9, minutes: 41, peak: 4 }), proposal('repeatCommand', { sessions: 5, minutes: 12 })],
      questions: Array.from({ length: 31 }, (_, at) => question(`capabilities/question-${String(at).padStart(2, '0')}`, 4 + at, `Does step ${at + 1} need its own check?`, `Step ${at + 1}`, 'Agent access')),
      sessions: [{ worktree: 'main-4', state: 'waitingApproval' }, { worktree: 'feat-for-you-rows', state: 'waitingAnswer' }, { worktree: 'fix-release-notes', state: 'working' }],
    },
  },
  calm: {
    scene: {
      proposals: [],
      kept: [kept({}), kept({ keepId: 'k2', atMs: NOW - 3 * DAY, kind: 'overlap', before: 12, after: null, verdict: null, watching: 6 })],
      dismissed: [{ kind: 'bigOutput', mode: 'notNow', atMs: NOW - 11 * DAY, bar: null }],
      sessions: WORKING,
    },
  },
};

/** With `FOR_YOU_SHOTS=<dir>`, the four states in both languages at the two widths the design names. */
const SHOTS = process.env.FOR_YOU_SHOTS;
test.describe('the four states, captured', () => {
  test.skip(!SHOTS, 'set FOR_YOU_SHOTS to a folder to capture');
  test.use({ colorScheme: 'dark' });
  for (const [name, { scene, select }] of Object.entries(SCENES)) {
    for (const locale of ['ko', 'en'] as const) {
      for (const width of [1440, 2400]) {
        test(`${name} in ${locale} at ${width}`, async ({ page }) => {
          await page.setViewportSize({ width, height: width === 2400 ? 1350 : 900 });
          await installHarnessRuntime(page);
          await installImproveStore(page, scene);
          await mountHarnessVault(page);
          await page.goto(`/${locale}/for-you/`);
          await expect(page.getByTestId('for-you')).toHaveAttribute('data-for-you-state', name === 'calm' ? 'calm' : 'rows');
          if (name === 'calm') await expect(page.getByTestId('for-you-recent')).toBeVisible();
          else await expect(page.getByTestId('for-you-detail')).toBeVisible();
          if (name === 'busy') await expect(page.getByTestId('for-you-group-stopped')).toBeVisible();
          if (select) await page.locator(select).first().click();
          await page.mouse.move(0, 0);
          await waitForAnimationsDone(page.locator('body'));
          await page.screenshot({ path: `${SHOTS}/${locale}_${name}@${width}.png` });
        });
      }
    }
  }
  for (const locale of ['ko', 'en'] as const) {
    test(`a Keep's toast in ${locale} at 1440`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await installHarnessRuntime(page);
      await installImproveStore(page, SCENES.four.scene);
      await mountHarnessVault(page);
      await page.goto(`/${locale}/for-you/`);
      await page.locator('[data-testid="for-you-row"][data-row-kind="harness"]').first().click();
      await page.getByTestId('for-you-detail').getByTestId('for-you-action').click();
      await expect(page.locator('[data-sonner-toast]')).toBeVisible();
      await page.mouse.move(0, 0);
      await waitForAnimationsDone(page.locator('body'));
      await page.screenshot({ path: `${SHOTS}/${locale}_four-kept@1440.png` });
    });
  }
});
