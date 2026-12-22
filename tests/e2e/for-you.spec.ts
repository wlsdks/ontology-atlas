import { expect, test, type Page } from '@playwright/test';

import type { HarnessImproveDismissed, HarnessImproveKeptRow, HarnessImproveProposal, HarnessImproveState } from '../../src/shared/lib/harness-improve/tauri-harness-improve';
import { longQuestion, shortQuestion, type AskedQuestion } from './for-you-documents-fixture';
import { installDesktopRailRuntime, mountDesktopVault } from './desktop-rail-arrival-harness';
import { installHarnessRuntime, mountHarnessVault } from './harness-tab-fixture';
import type { ForYouVaultRows, QuestionRow, RowDocument } from '../../src/shared/lib/vault-folder/native-vault/tauri-for-you';
import { installLibraryWorkHarness } from './library-work-harness';
import { openFolderFromFirstRun } from './open-folder';
import { waitForAnimationsDone } from './settle';
import { TOAST_SHIFT_VAR } from '../../src/shared/ui/toast/toast-clearance';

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

/** An item that came up by itself takes no answer for 400 ms (`use-press-guard.ts`); call it once the item is shown. */
async function afterItsPause(page: Page) {
  await page.waitForFunction((from) => Date.now() - from > 400, await page.evaluate(() => Date.now()));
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
  await expect(page.getByTestId('for-you-fact-task')).toContainText('Write the architecture page.');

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
  questions?: QuestionRow[];
  documents?: RowDocument[];
  /** Sessions by worktree and state; absent leaves the session list to the runtime. */
  sessions?: { worktree: string; branch?: string; state: 'waitingApproval' | 'waitingAnswer' | 'working' }[];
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
  const documents = scene.documents ?? [];
  const sessions = scene.sessions ?? null;
  const keepRefused = scene.keepRefused ?? false;
  await page.addInitScript(({ initial, questions, documents, sessions, keepRefused }: { initial: HarnessImproveState; questions: QuestionRow[]; documents: RowDocument[]; sessions: Scene['sessions'] | null; keepRefused: boolean }) => {
    type Internals = { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    const held = structuredClone(initial);
    const aside = new Map<string, HarnessImproveState['proposals'][number]>();
    const keeps: Record<string, unknown>[] = [];
    (window as unknown as KeepLog).__forYouKeeps = keeps;
    const worktrees = [...new Map((sessions ?? []).map((session) => [session.worktree, session.branch ?? null]))].map(([name, branch]) => ({ id: name, branch, path: `/Users/probe/storefront/.claude/worktrees/${name}` }));
    internals.invoke = (command, args = {}) => {
      if (command === 'for_you_rows') return Promise.resolve({ kept: [], questions, documents });
      if (command === 'for_you_row_count') return Promise.resolve(questions.length);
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
  }, { initial: state, questions, documents, sessions, keepRefused });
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

  test('shows its note as a new file, with both answers in view without scrolling', async ({ page }) => {
    const stage = page.getByTestId('for-you-detail');
    await expect(stage.getByTestId('for-you-rule')).toContainText('/clear');
    await expect(stage.getByTestId('for-you-new-file')).toHaveText("atlas-longSession.md · New file in Claude Code's memory folder");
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
    await afterItsPause(page);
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
    await expect(stage.getByTestId('for-you-action')).toHaveText(/^Keep/);
    await afterItsPause(page);
    await stage.getByTestId('for-you-action').click();
    await expect(stage.getByTestId('for-you-refused')).toContainText('atlas-longSession.md changed after the check');
    await expect(page.getByTestId('for-you-row')).toHaveCount(2);
  });
});

const kept = (row: Partial<HarnessImproveKeptRow>): HarnessImproveKeptRow => ({
  keepId: 'k1', atMs: NOW - 9 * DAY, kind: 'waitTurns', file: 'atlas-waitTurns.md', before: 6.3, after: 1.8, watching: null,
  verdict: { kind: 'helped', low: 4, high: 8, sessions: 15 }, edited: false, bytesAdded: 120, ...row,
});
const step = (at: number): QuestionRow => ({ slug: `capabilities/question-${String(at).padStart(2, '0')}`, line: 4 + at, statement: `Does step ${at + 1} need its own check?`, name: `Step ${at + 1}`, domain: 'Agent access' });
const WORKING: Scene['sessions'] = [{ worktree: 'main-4', state: 'working' }, { worktree: 'feat-for-you-rows', state: 'working' }, { worktree: 'fix-release-notes', state: 'working' }];
const evidenceRow = (session8: string, agent: string | null, hoursAgo: number, figure: number) => ({ session8, agent, atMs: NOW - 8 * DAY - hoursAgo * 3_600_000, figure });
const WIDE_SUBAGENT: HarnessImproveProposal = {
  ...proposal('wideSubagent', { count: 240, calls: 212, contextTokens: 310_000 }),
  cost: { tokens: 6_200_000, minutes: null, share: 0.06 },
  evidence: [
    evidenceRow('3f2a9c01', 'Explore', 2, 212),
    evidenceRow('3f2a9c01', 'general-purpose', 6, 174),
    evidenceRow('81bd02ee', 'general-purpose', 24, 131),
    evidenceRow('90aa17c4', 'Explore', 35, 118),
    evidenceRow('90aa17c4', 'general-purpose', 52, 96),
  ],
};
const inMinutes = (kind: HarnessImproveProposal['kind'], problem: Partial<HarnessImproveProposal['problem']>, figure: number): HarnessImproveProposal => ({
  ...proposal(kind, problem),
  cost: { tokens: null, minutes: problem.minutes ?? null, share: 0.04 },
  evidence: [evidenceRow('3f2a9c01', null, 2, figure)],
});
const THREE = [WIDE_SUBAGENT, inMinutes('longCall', { count: 980, sessions: 121, minutes: 4_100, longestMinutes: 54 }, 54), inMinutes('overlap', { sessions: 9, minutes: 41, peak: 17 }, 12)];
const asked = (...rows: AskedQuestion[]) => ({ questions: rows.map((row) => row.question), documents: rows.map((row) => row.document) });
/** The question's one primary act: send the answer, or connect the agent that would. */
const SEND = '[data-testid="for-you-record"], [data-testid="for-you-connect"]';
const ROW = (kind: string) => `[data-testid="for-you-row"][data-row-kind="${kind}"]`;

type SceneName = 'question' | 'short' | 'proposal' | 'session' | 'busy' | 'calm';

/** Every form the page takes but an Atlas agent's ask, which only a real conversation raises. */
function sceneOf(name: SceneName, locale: 'ko' | 'en'): { scene: Scene; select?: string } {
  const memoryPath = '/Users/probe/.claude/projects/storefront/memory';
  const long = asked(longQuestion(locale));
  const waiting: Scene['sessions'] = [{ worktree: 'main-4', branch: 'feat/needs-input-layout', state: 'waitingApproval' }, { worktree: 'fix-release-notes', state: 'working' }];
  switch (name) {
    case 'question':
      return { scene: { proposals: THREE, ...long, sessions: WORKING, memoryPath } };
    case 'short':
      return { scene: { proposals: THREE, ...asked(shortQuestion(locale)), sessions: WORKING, memoryPath } };
    case 'proposal':
      return { scene: { proposals: THREE, ...long, sessions: WORKING, memoryPath }, select: ROW('harness') };
    case 'session':
      return { scene: { proposals: THREE, ...long, sessions: waiting, memoryPath }, select: ROW('session') };
    case 'busy':
      return {
        scene: {
          proposals: [LONG_SESSION, proposal('bigOutput', { count: 23, sessions: 7, sizeChars: 48_000, tool: 'Bash' }), WAIT_TURNS, proposal('overlap', { sessions: 9, minutes: 41, peak: 4 }), proposal('repeatCommand', { sessions: 5, minutes: 12 })],
          questions: Array.from({ length: 31 }, (_, at) => step(at)),
          sessions: [...waiting, { worktree: 'feat-for-you-rows', branch: 'feat/for-you-rows', state: 'waitingAnswer' }],
        },
      };
    case 'calm':
      return {
        scene: {
          proposals: [],
          kept: [kept({}), kept({ keepId: 'k2', atMs: NOW - 3 * DAY, kind: 'overlap', before: 12, after: null, verdict: null, watching: 6 })],
          dismissed: [{ kind: 'bigOutput', mode: 'notNow', atMs: NOW - 11 * DAY, bar: null }],
          sessions: WORKING,
        },
      };
  }
}

async function openScene(page: Page, name: SceneName, locale: 'ko' | 'en') {
  const { scene, select } = sceneOf(name, locale);
  await installHarnessRuntime(page);
  await installImproveStore(page, scene);
  await mountHarnessVault(page);
  await page.goto(`/${locale}/for-you/`);
  await expect(page.getByTestId('for-you')).toHaveAttribute('data-for-you-state', name === 'calm' ? 'calm' : 'rows');
  if (name === 'calm') await expect(page.getByTestId('for-you-recent')).toBeVisible();
  // Improve and the session list answer after the documents, so the scene has settled once every group stands.
  else for (const group of ['questions', 'harness', ...(name === 'session' || name === 'busy' ? ['stopped'] : [])]) await expect(page.getByTestId(`for-you-group-${group}`)).toBeVisible();
  if (select) await page.locator(select).first().click();
  await expect(page.getByTestId('for-you-detail-leaving')).toHaveCount(0);
  await page.mouse.move(0, 0);
  await waitForAnimationsDone(page.locator('body'));
}

/** Rust's reading of every waiting command: shown whole, or cut. */
async function answerCommandRead(page: Page, whole: boolean) {
  await page.addInitScript((whole) => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> } }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    internals.invoke = (command, args = {}) =>
      command === 'work_status_command_line'
        ? Promise.resolve({ line: { words: whole ? [String(args.command)] : ['pnpm', 'build'], full: String(args.command), description: null, scriptLines: null, kind: 'test' }, push: null, whole })
        : inner(command, args);
  }, whole);
}

/** A chain and a loop: more than one command, so Rust shows only its first and never calls it whole. */
const CHAINED_COMMAND = 'pnpm build && for width in 1040 1440 1728; do\n  node scripts/design/ui-look.mjs --route=/ko/for-you/ --widths=$width --out=shots/$width\ndone';

/** An Atlas agent stopped on a command, over the conversation that raised it. */
async function openStoppedAgent(page: Page, locale: 'ko' | 'en', whole = true, permissionNamesFolder = true) {
  const harness = await installLibraryWorkHarness(page, { runtimeId: 'codex-acp', permissionCommand: whole ? 'pnpm vitest run src/views/for-you' : CHAINED_COMMAND, permissionNamesFolder });
  await answerVaultRows(page, { kept: [], ...asked(longQuestion(locale)) });
  await answerCommandRead(page, whole);
  await openFolderFromFirstRun(page, 'en');
  await page.goto(`/${locale}/topology/?guides=off`);
  await page.getByTestId('topology-vault-agent-toggle').click();
  const chat = page.getByTestId('acp-chat-panel');
  await expect(chat).toHaveAttribute('data-acp-status', 'ready');
  await chat.getByRole('textbox').fill(locale === 'ko' ? '이 화면이 창 높이를 다 쓰게 바꾸고, 바뀐 화면의 테스트를 돌려 줘.' : 'Make this screen use the whole window, then run its tests.');
  await page.getByTestId('acp-chat-send').click();
  await harness.read(page);
  await harness.wait(page);
  await expect(page.getByTestId('acp-permission-card')).toBeVisible();
  await page.getByTestId('app-nav-rail-item-forYou').click();
  await expect(page.getByTestId('for-you-detail')).toHaveAttribute('data-row-kind', 'ask');
  await expect(page.getByTestId(whole ? 'for-you-deny' : 'for-you-action')).toBeVisible();
  await page.mouse.move(0, 0);
  await waitForAnimationsDone(page.locator('body'));
  return harness;
}

test.describe("an Atlas agent's command answered on its card", () => {
  test.use({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } });
  const answersOf = async (harness: Awaited<ReturnType<typeof installLibraryWorkHarness>>, page: Page) =>
    (await harness.snapshot(page)).calls
      .filter((call) => call.method === 'response')
      .map((call) => (call.params as { result?: { outcome?: { optionId?: string } } }).result?.outcome?.optionId);

  test('Enter only focuses Deny, held or not; one press sends its one answer and focus stands on the next row', async ({ page }) => {
    const harness = await openStoppedAgent(page, 'en');
    await page.getByTestId('for-you-row').first().focus();
    await page.keyboard.down('Enter');
    // A second down without an up is what a held key sends.
    await page.keyboard.down('Enter');
    await expect(page.getByTestId('for-you-deny')).toBeFocused();
    await page.keyboard.up('Enter');
    expect(await answersOf(harness, page)).toEqual([]);

    await page.keyboard.press('Enter');
    await expect.poll(() => answersOf(harness, page)).toEqual(['reject']);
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
    if (process.env.WORDS_SHOT) await page.screenshot({ path: `${process.env.WORDS_SHOT}-folder.png` });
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

/** Where the first line of an element's text stands: a box with no height sits on the baseline. */
const baseline = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((element) => {
    const mark = document.createElement('span');
    mark.style.cssText = 'display:inline-block;width:0;height:0';
    element.prepend(mark);
    const { bottom } = mark.getBoundingClientRect();
    mark.remove();
    return bottom;
  });

test.describe('the two panes fill the window', () => {
  test.use({ colorScheme: 'dark' });

  for (const size of WINDOWS) {
    test(`at ${size.width}: both reach the foot, their first lines share a baseline, and nothing runs wide`, async ({ page }) => {
      await page.setViewportSize(size);
      await openScene(page, 'question', 'en');
      for (const pane of ['for-you-queue', 'for-you-stage']) {
        const box = (await page.getByTestId(pane).boundingBox())!;
        expect(Math.abs(box.y + box.height - size.height), pane).toBeLessThanOrEqual(1);
      }
      const stageBox = (await page.getByTestId('for-you-stage').boundingBox())!;
      expect(Math.abs(stageBox.x + stageBox.width - size.width)).toBeLessThanOrEqual(1);
      const [group, head] = [await baseline(page, '[data-testid="for-you-group-questions"] h2'), await baseline(page, '[data-testid="for-you-who"] b')];
      expect(Math.abs(group - head)).toBeLessThanOrEqual(1);
      await expect(page.getByTestId('for-you-sheet')).toBeVisible();
      await expect(page.locator(SEND)).toBeInViewport({ ratio: 1 });
      // The answer is typed with the document in view: its first lines at every supported width.
      await expect(page.getByTestId('for-you-definition')).toBeInViewport();
      expect(await overflowing(page)).toEqual([]);

      await page.locator(ROW('harness')).first().click();
      await expect(page.getByTestId('for-you-detail-leaving')).toHaveCount(0);
      await expect(page.getByTestId('for-you-action')).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('for-you-not-now')).toBeInViewport({ ratio: 1 });
      expect(await overflowing(page)).toEqual([]);
    });

    test(`at ${size.width}: a short question is one card, its free height split two above and three below`, async ({ page }) => {
      await page.setViewportSize(size);
      await openScene(page, 'short', 'en');
      const card = (await page.getByTestId('for-you-card').boundingBox())!;
      const stage = (await page.getByTestId('for-you-stage').boundingBox())!;
      const [left, right] = [card.x - stage.x, stage.x + stage.width - card.x - card.width];
      expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
      const [above, below] = [card.y - stage.y, stage.y + stage.height - card.y - card.height];
      expect(above).toBeGreaterThanOrEqual(16);
      if (above > 40) expect(below / above).toBeCloseTo(1.5, 0);
      await expect(page.locator(SEND)).toBeInViewport({ ratio: 1 });
      expect(await overflowing(page)).toEqual([]);
    });
  }

  test('the last item settled hands the queue its width back to the calm page', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installHarnessRuntime(page);
    await installImproveStore(page, { proposals: [LONG_SESSION] });
    await mountHarnessVault(page);
    await page.goto('/en/for-you/');
    await expect(page.getByTestId('for-you-row')).toHaveCount(1);
    await page.keyboard.press('n');
    await expect(page.getByTestId('for-you')).toHaveAttribute('data-for-you-state', 'calm');
    await expect(page.getByTestId('for-you-queue')).toHaveCount(0);
    await waitForAnimationsDone(page.locator('body'));
    const [work, stage] = [(await page.getByTestId('for-you-work').boundingBox())!, (await page.getByTestId('for-you-stage').boundingBox())!];
    expect(Math.abs(stage.width - work.width)).toBeLessThanOrEqual(1);
    expect(await overflowing(page)).toEqual([]);
  });
});

/**
 * Undo stands for ten seconds after a Keep or Not now, while the person is already on the next item,
 * so the toast covers neither of that item's buttons.
 */
test.describe('the Undo toast', () => {
  test.use({ colorScheme: 'dark' });

  for (const { width, height, next } of [
    { width: 1040, height: 720, next: 'harness' },
    { width: 1040, height: 720, next: 'question' },
    { width: 1440, height: 900, next: 'harness' },
    { width: 1440, height: 900, next: 'question' },
    { width: 1728, height: 1084, next: 'question' },
  ]) {
    test(`leaves the next ${next}'s buttons clear at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openScene(page, 'proposal', 'ko');
      await page.getByTestId('for-you-not-now').click();
      const toast = page.locator('[data-sonner-toast]').first();
      await expect(toast).toBeVisible();
      if (next === 'question') await page.locator(ROW('question')).first().click();
      await expect(page.getByTestId('for-you-detail')).toHaveAttribute('data-row-kind', next);
      const stage = page.locator('[data-stage-phase]:not([data-stage-phase="leave"])');
      await waitForAnimationsDone(page.locator('body'));
      await expect(async () => {
        const box = (await toast.boundingBox())!;
        const sheet = (await page.getByTestId('for-you-stage').boundingBox())!;
        // Centred on the sheet, less the step aside it takes when a control stands within its gap
        // (`toast-clearance.ts`): the queue's rows are taller in some systems' Korean type.
        const aside = await page.evaluate((name) => Number.parseFloat(document.documentElement.style.getPropertyValue(name)) || 0, TOAST_SHIFT_VAR);
        expect(Math.abs(box.x - aside + box.width / 2 - (sheet.x + sheet.width / 2))).toBeLessThanOrEqual(2);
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
      for (const name of ['question', 'short', 'proposal', 'session', 'busy', 'calm'] as const) {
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
    test(`a Keep's toast in ${locale} at 1440`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openScene(page, 'proposal', locale);
      await page.getByTestId('for-you-detail').getByTestId('for-you-action').click();
      await expect(page.locator('[data-sonner-toast]')).toBeVisible();
      await page.mouse.move(0, 0);
      await waitForAnimationsDone(page.locator('body'));
      await page.screenshot({ path: `${SHOTS}/${locale}_kept@1440.png` });
    });
  }
});
