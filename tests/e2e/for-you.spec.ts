import { expect, test, type Page } from '@playwright/test';

import type { HarnessImproveProposal, HarnessImproveState } from '../../src/shared/lib/harness-improve/tauri-harness-improve';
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

/**
 * Improve's bridge as a store: Not now moves a proposal into `dismissed` and Restore moves it back,
 * so For you and Improve read one state. The documents hold no question, so the queue is Improve's.
 */
async function installImproveStore(page: Page) {
  const state: HarnessImproveState = {
    status: { kind: 'checked', done: 0, total: 0, checkedAtMs: NOW - 3_600_000 },
    noticeShown: true,
    managed: false,
    proposals: [proposal('longSession', { count: 4, total: 12, messages: 21, contextTokens: 310_000 }), proposal('waitTurns', { sessions: 6, turns: 38, largest: 12 })],
    moreCount: 0,
    badgeCount: 2,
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
    partial: [],
  };
  await page.addInitScript((initial: HarnessImproveState) => {
    type Internals = { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    const held = structuredClone(initial);
    const aside = new Map<string, HarnessImproveState['proposals'][number]>();
    internals.invoke = (command, args = {}) => {
      if (command === 'for_you_rows') return Promise.resolve({ kept: [], questions: [] });
      if (command === 'for_you_row_count') return Promise.resolve(0);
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
      if (command === 'harness_improve_state') return Promise.resolve(structuredClone(held));
      return Promise.resolve(null);
    };
  }, state);
}

test.describe('a Claude Code habit proposal', () => {
  test.use({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } });

  test.beforeEach(async ({ page }) => {
    await installHarnessRuntime(page);
    await installImproveStore(page);
    await mountHarnessVault(page);
    await page.goto('/en/for-you/');
    await expect(page.getByTestId('for-you')).toHaveAttribute('data-for-you-state', 'rows');
  });

  test('shows its note and what it adds, and keeps both answers in view at the end of the stage', async ({ page }) => {
    const stage = page.getByTestId('for-you-detail');
    await expect(stage.getByTestId('for-you-rule')).toContainText('/clear');
    await expect(stage.getByTestId('for-you-bytes')).toHaveText('+132 bytes each session');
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
});

/** With `FOR_YOU_SHOTS=<dir>`, the proposal stage in both languages at the two widths the design names. */
const SHOTS = process.env.FOR_YOU_SHOTS;
test.describe('the proposal stage, captured', () => {
  test.skip(!SHOTS, 'set FOR_YOU_SHOTS to a folder to capture');
  test.use({ colorScheme: 'dark' });
  for (const locale of ['ko', 'en'] as const) {
    for (const width of [1440, 2400]) {
      test(`${locale} at ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height: width === 2400 ? 1350 : 900 });
        await installHarnessRuntime(page);
        await installImproveStore(page);
        await mountHarnessVault(page);
        await page.goto(`/${locale}/for-you/`);
        await expect(page.getByTestId('for-you-detail')).toBeVisible();
        await waitForAnimationsDone(page.locator('body'));
        await page.screenshot({ path: `${SHOTS}/${locale}_four@${width}.png` });
      });
    }
  }
});
