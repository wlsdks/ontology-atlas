import { expect, test, type Locator, type Page } from '@playwright/test';

import { askServeProgram, documentAnswersIn } from '../../scripts/design/look/source-text-program.mjs';
import type { ForYouVaultRows } from '../../src/shared/lib/vault-folder/native-vault/tauri-for-you';
import { A_SECOND_PARAGRAPH, dropQuestion, INTO_THE_COVERS_LIST, INTO_THE_EXCLUDES_LIST, joinQuestion, UNDER_ITS_QUESTION, type AnswerTrial } from './for-you-answer-trials';
import type { AgentToolCall } from './agent-talks';
import { installLibraryWorkHarness, type LibraryWorkHarness } from './library-work-harness';
import { openFolderFromFirstRun } from './open-folder';
import { waitForAnimationsDone } from './settle';
import { END_OF_TEXT } from './system-keys';
import { MAP_CHAT_DOOR } from './map-chat-door';

/**
 * A question answered from Needs you. A stand-in agent changes the document, or does not, and
 * always says it is done; the documents are Markdown held here and read by the app's own Rust
 * reader, so what the page says of an answer comes from the document. The undo store is a stub that
 * puts a turn's text back; `crates/agent-undo` proves the real one.
 */
class Documents {
  readonly texts = new Map<string, string>();
  readonly atStart: ReadonlyMap<string, string>;
  unreadable = false;
  /** While set, a save of the person's own words waits for it. */
  saving: Promise<void> | null = null;
  /** Other files each write is recorded with, as a call that changes several leaves them. */
  also: readonly string[] = [];
  private readonly groups: { id: string; turn: number; undone: boolean; undoUnfinished: boolean; mayHoldOthers: boolean; files: { path: string; change: 'modified'; heldBack: null }[] }[] = [];
  private readonly before = new Map<string, { slug: string; text: string }>();

  constructor(trials: readonly AnswerTrial[]) {
    for (const trial of trials) this.texts.set(trial.slug, trial.text);
    this.atStart = new Map(this.texts);
  }

  /** The agent's write, recorded for undo as the app's store records it. */
  write(slug: string, change: (text: string) => string, turn: number): string {
    const text = this.texts.get(slug)!;
    const next = change(text);
    expect(next, 'the write changed nothing').not.toBe(text);
    const id = `group-${this.groups.length + 1}`;
    this.before.set(id, { slug, text });
    this.texts.set(slug, next);
    this.groups.push({ id, turn, undone: false, undoUnfinished: false, mayHoldOthers: false, files: [`${slug}.md`, ...this.also].map((path) => ({ path, change: 'modified', heldBack: null })) });
    return next;
  }

  private async rows(locale: string, answered: string[]): Promise<ForYouVaultRows> {
    const read = await askServeProgram({ command: 'for_you_rows_in_texts', notes: [...this.texts], locale, answered });
    if ('error' in read) throw new Error(read.error);
    return read.ok as ForYouVaultRows;
  }

  private changes(conversationId: unknown) {
    return { conversationId, groups: this.groups, unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [] };
  }

  /** What Rust answers a command with; `undefined` leaves it to the harness. */
  async answer(command: string, args: Record<string, unknown>): Promise<{ ok: unknown } | { error: string } | null> {
    switch (command) {
      case 'for_you_rows':
        return { ok: await this.rows(String(args.locale), args.answered as string[]) };
      case 'for_you_row_count':
        return { ok: (await this.rows('en', [])).questions.length };
      case 'document_answers':
        if (this.unreadable) return { error: 'the document could not be read' };
        return { ok: await documentAnswersIn(Object.fromEntries([...this.texts].map(([slug, text]) => [`${slug}.md`, text])), String(args.slug)) };
      case 'agent_undo_changes':
        return { ok: this.changes(args.conversationId) };
      case 'agent_undo_undo': {
        const group = this.groups.find((candidate) => candidate.id === args.groupId)!;
        const held = this.before.get(group.id)!;
        this.texts.set(held.slug, held.text);
        group.undone = true;
        return { ok: { restored: [`${held.slug}.md`], refused: [], changes: this.changes(args.conversationId) } };
      }
      case 'write_vault_text_file':
        await this.saving;
        // The person's own press writes through the app, whose file the reads here then answer from.
        this.texts.set(String(args.relativePath).replace(/\.md$/u, ''), String(args.content));
        return null;
      default:
        return null;
    }
  }
}

const COMMANDS = ['for_you_rows', 'for_you_row_count', 'document_answers', 'agent_undo_changes', 'agent_undo_undo', 'write_vault_text_file'];

async function installDocuments(page: Page, documents: Documents) {
  await page.exposeFunction('__answerDocuments', (command: string, args: Record<string, unknown>) => documents.answer(command, args));
  await page.addInitScript((commands) => {
    type Answer = { ok: unknown } | { error: string } | null;
    const host = window as unknown as {
      __answerDocuments(command: string, args: Record<string, unknown>): Promise<Answer>;
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    };
    const inner = host.__TAURI_INTERNALS__.invoke.bind(host.__TAURI_INTERNALS__);
    host.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
      const answered = commands.includes(command) ? await host.__answerDocuments(command, args) : null;
      if (answered === null) return inner(command, args);
      if ('error' in answered) throw new Error(answered.error);
      return answered.ok;
    };
  }, COMMANDS);
}

const LONG = INTO_THE_COVERS_LIST;
const SHORT = A_SECOND_PARAGRAPH;

/** Leaves for the map, and is gone from the page before anything else happens. */
async function leave(page: Page) {
  await page.getByTestId('app-nav-rail-item-map').or(page.getByTestId('app-nav-rail-item-topology')).first().click();
  await expect(page.getByTestId('for-you')).toHaveCount(0);
}

const rowOf = (page: Page, asked: AnswerTrial) => page.locator(`[data-testid="for-you-row"][data-row-key^="question:${asked.slug}:"][data-row-key*=${JSON.stringify(asked.question)}]`);
const stageOf = (page: Page) => page.locator('[data-stage-phase]:not([data-stage-phase="leave"])');
const field = (page: Page) => stageOf(page).getByTestId('answer-field');
/** The written answer where it stands in the document's own text. */
const answerInText = (page: Page) => stageOf(page).getByTestId('settled-answer');
const turnLine = (page: Page) => stageOf(page).getByTestId('for-you-turn');
const runCard = (page: Page) => page.locator('[data-testid="work-run-card"][data-state="open"]');
/** The folder's conversation, in the panel beside the page. */
const panelTalk = (page: Page) => page.locator('[data-app-talk]').getByTestId('agent-talk-panel').filter({ visible: true });
const badge = (page: Page) => page.getByTestId('app-nav-rail-badge-forYou');

interface Opened {
  harness: LibraryWorkHarness;
  documents: Documents;
}

async function openNeedsYou(page: Page, asked: readonly AnswerTrial[] = [LONG, SHORT], options: Parameters<typeof installLibraryWorkHarness>[1] = {}, locale: 'en' | 'ko' = 'en'): Promise<Opened> {
  // The folder holds the documents from the start, so an answer changes one and adds none.
  const files = { 'project.md': '---\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n', ...Object.fromEntries(asked.map((trial) => [`${trial.slug}.md`, trial.text])) };
  const harness = await installLibraryWorkHarness(page, { runtimeId: 'claude-acp', files, ...options });
  const documents = new Documents(asked);
  await installDocuments(page, documents);
  await openFolderFromFirstRun(page, 'en');
  if (locale !== 'en') await page.goto(`/${locale}/topology/?guides=off`);
  await page.getByTestId('app-nav-rail-item-forYou').click();
  await expect(rowOf(page, asked[0]!)).toBeVisible();
  return { harness, documents };
}

const prompts = async (harness: LibraryWorkHarness, page: Page) => (await harness.snapshot(page)).calls.filter((call) => call.method === 'asked').length;

/** Types an answer and sends it with the key, then waits for the agent to have it. */
async function send(page: Page, { harness }: Opened, trial: AnswerTrial) {
  const before = await prompts(harness, page);
  await rowOf(page, trial).click();
  await field(page).fill(trial.typed);
  await field(page).press('ControlOrMeta+Enter');
  await expect.poll(() => prompts(harness, page)).toBe(before + 1);
  await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'writing');
}

/** From the map's own dock, a conversation of its own, asked one thing and not answered yet. */
async function askOnMap(page: Page, { harness }: Opened, text: string, { afterAnswer = false } = {}) {
  const before = await prompts(harness, page);
  await page.getByTestId(MAP_CHAT_DOOR).click();
  const chat = page.getByTestId('agent-talk-panel').filter({ visible: true });
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  // The map goes on with the latest conversation, here the answer's, until a new one is begun.
  if (afterAnswer) {
    await expect(chat).toContainText('Edit a concept');
    await page.getByTestId('talk-new').filter({ visible: true }).click();
    await expect(chat).not.toContainText('Edit a concept');
  }
  await expect(chat).toHaveAttribute('data-talk-status', 'ready');
  await chat.getByRole('textbox').fill(text);
  await page.getByTestId('talk-send').click();
  await expect.poll(() => prompts(harness, page)).toBe(before + 1);
}

/** One concept write through Atlas's tool, as it starts and once it is done. */
function conceptWrite(toolCallId: string, rawInput: Record<string, unknown>): [AgentToolCall, AgentToolCall] {
  const call = { toolCallId, title: 'mcp__atlas-vault__patch_concept', kind: 'other', rawInput };
  return [{ ...call, status: 'pending' }, { ...call, status: 'completed' }];
}

/** The agent changes the document through Atlas's tool, or does not, and closes with the same words either way. */
async function finish(page: Page, { harness, documents }: Opened, trial: AnswerTrial, change: ((text: string) => string) | null = trial.write) {
  if (change !== null) {
    const next = documents.write(trial.slug, change, harness.agents.turnsKept);
    const [called, done] = conceptWrite(`write-${trial.slug}`, { slug: trial.slug, body: next });
    await harness.tool(page, called);
    await harness.mutateSource(page, `${trial.slug}.md`, next);
    await harness.tool(page, done);
  }
  await harness.answer(page, trial.reply);
}

test.describe('a question answered where it is read', () => {
  test.use({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } });

  test('stands written beside the words as typed, out of every count, and leaves once moved on from', async ({ page }) => {
    const opened = await openNeedsYou(page);
    await expect(badge(page)).toHaveText('2');
    await send(page, opened, LONG);
    // Out of the counts from the press, with the keys back in the queue.
    await expect(badge(page)).toHaveText('1');
    await expect(rowOf(page, LONG)).toBeFocused();
    await expect(rowOf(page, LONG).getByTestId('for-you-mark')).toHaveText('Writing');
    // A second answer can be typed meanwhile, and not sent.
    await rowOf(page, SHORT).click();
    await field(page).fill(SHORT.typed);
    await expect(stageOf(page).getByTestId('for-you-record')).toBeDisabled();
    await field(page).press('ControlOrMeta+Enter');
    expect(await prompts(opened.harness, page)).toBe(1);

    await rowOf(page, LONG).click();
    await finish(page, opened, LONG);
    await expect(turnLine(page)).toHaveText('Written under “Covers”');
    await expect(stageOf(page).getByTestId('for-you-passage')).toContainText(LONG.written);
    await expect(stageOf(page).getByTestId('for-you-typed')).toHaveText(LONG.typed);
    await expect(badge(page)).toHaveText('1');
    await stageOf(page).getByTestId('for-you-next').click();
    await expect(rowOf(page, SHORT)).toBeFocused();
    await expect(field(page)).toHaveValue(SHORT.typed);

    // Moved on from, then left: only the open question is there on return.
    await leave(page);
    await page.getByTestId('app-nav-rail-item-forYou').click();
    await expect(rowOf(page, SHORT)).toBeVisible();
    await expect(rowOf(page, LONG)).toHaveCount(0);
  });

  test("is held, words kept, while a command the map's agent left would end with it, and goes once that has ended", async ({ page }) => {
    let runs = false;
    const opened = await openNeedsYou(page, [LONG, SHORT], { leftRunning: () => runs });
    await leave(page);
    await askOnMap(page, opened, 'Start the dev server.');
    runs = true;
    await opened.harness.answer(page, 'It is running.');
    await expect(page.getByTestId('agent-talk-panel').filter({ visible: true })).toHaveAttribute('data-talk-status', 'ready');
    await page.getByTestId('app-nav-rail-item-forYou').click();
    await rowOf(page, LONG).click();
    await field(page).fill(LONG.typed);
    const record = stageOf(page).getByTestId('for-you-record');
    await expect(record).toBeDisabled();
    await expect(record).toHaveAccessibleDescription('A command that the conversation on Map started is still running. You can send when it ends or when you press Stop. Your text stays. pnpm dev');
    await field(page).press('ControlOrMeta+Enter');
    expect(await prompts(opened.harness, page), 'only the map asked something').toBe(1);
    await expect(panelTalk(page), 'the conversation stays beside it').toContainText('It is running.');

    runs = false;
    await expect(record, 'looked at again while it is read').toBeEnabled({ timeout: 15_000 });
    await expect(field(page)).toHaveValue(LONG.typed);
    await record.click();
    await expect.poll(() => prompts(opened.harness, page)).toBe(2);
  });

  test("goes once the person has ended, from there, a command the map's agent left", async ({ page }) => {
    const line = `node src/server.js ${Array.from({ length: 12 }, (_, at) => `--route=/shop/page-${at}`).join(' ')}`;
    const command = `cd /Users/someone/shop && ${line}`;
    let runs = false;
    const opened = await openNeedsYou(page, [LONG, SHORT], { leftRunning: () => runs && command });
    await leave(page);
    await askOnMap(page, opened, 'Start the dev server.');
    runs = true;
    await opened.harness.tool(page, { toolCallId: 'toolu_1', title: command, kind: 'execute', status: 'completed', rawInput: { command, description: 'Start the shop server', run_in_background: true } });
    await opened.harness.answer(page, 'It is running.');
    await expect(page.getByTestId('agent-talk-panel').filter({ visible: true })).toHaveAttribute('data-talk-status', 'ready');
    await page.getByTestId('app-nav-rail-item-forYou').click();
    await rowOf(page, LONG).click();
    await field(page).fill(LONG.typed);
    const named = stageOf(page).getByTestId('talk-left-command');
    await expect(named).toHaveText(line);
    await expect(named, 'whole, with its folder').toHaveAttribute('title', command);
    const right = async (at: Locator) => { const box = (await at.boundingBox())!; return Math.round(box.x + box.width); };
    expect(await right(field(page)), 'the answer keeps to its half').toBeLessThanOrEqual(await right(stageOf(page).getByTestId('for-you-person')));
    await stageOf(page).getByTestId('for-you-stop-command').click();
    await expect(named).toHaveCount(0);
    runs = false;
    const record = stageOf(page).getByTestId('for-you-record');
    await expect(record).toBeEnabled();
    await expect(field(page)).toHaveValue(LONG.typed);
    await expect(panelTalk(page), 'the talk stays without its agent').toContainText('It is running.');
    await record.click();
    await expect.poll(() => prompts(opened.harness, page)).toBe(2);
    await finish(page, opened, LONG);
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');

    await panelTalk(page).getByRole('textbox').fill('And now?');
    await panelTalk(page).getByTestId('talk-send').click();
    await expect.poll(() => prompts(opened.harness, page)).toBe(3);
    const asked = (await opened.harness.snapshot(page)).calls.filter(({ method }) => method === 'asked').map(({ params }) => (params as { conversation: string }).conversation);
    expect(asked).toEqual([expect.any(String), expect.any(String), expect.any(String)]);
    expect(asked[2], 'the talk goes on in its own conversation').toBe(asked[0]);
    expect(asked[1]).not.toBe(asked[0]);
  });

  test('stays for a person who opened the document to check it, with its Undo and out of every count', async ({ page }) => {
    const opened = await openNeedsYou(page);
    await send(page, opened, LONG);
    await finish(page, opened, LONG);
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
    await stageOf(page).getByTestId('for-you-open-document').click();
    await expect(page.getByTestId('for-you')).toHaveCount(0);
    // Every later return finds it too, not the first alone.
    for (const comeBack of ['from the document', 'from the map']) {
      await page.getByTestId('app-nav-rail-item-forYou').click();
      await expect(rowOf(page, LONG), comeBack).toHaveAttribute('aria-current', 'true');
      await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
      await expect(stageOf(page).getByTestId('for-you-undo')).toBeEnabled();
      await expect(badge(page)).toHaveText('1');
      await expect(page.getByTestId('for-you-head')).toContainText('1 question waiting');
      await leave(page);
    }
    await page.getByTestId('app-nav-rail-item-forYou').click();
    await stageOf(page).getByTestId('for-you-undo').click();
    await expect(field(page)).toHaveValue(LONG.typed);
    await expect(badge(page)).toHaveText('2');
    expect(opened.documents.texts.get(LONG.slug)).toBe(LONG.text);
  });

  for (const trial of [INTO_THE_COVERS_LIST, INTO_THE_EXCLUDES_LIST]) {
    test(`opens the document at the line written: "${trial.written.slice(0, 32)}"`, async ({ page }) => {
      const opened = await openNeedsYou(page, [trial]);
      await send(page, opened, trial);
      await finish(page, opened, trial);
      await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
      await stageOf(page).getByTestId('for-you-open-document').click();
      await expect(page.getByTestId('docs-reading-pane').getByText(trial.written)).toBeInViewport({ ratio: 1 });
    });
  }

  test('strikes the line it answers out once words are typed, and holds what is above the field still', async ({ page }) => {
    const opened = await openNeedsYou(page, [LONG]);
    const sheet = stageOf(page).getByTestId('for-you-sheet');
    const ask = stageOf(page).getByTestId('for-you-quote');
    const struck = sheet.locator('[data-asked-line]');
    await expect(sheet.getByText('Keeps how a customer')).toBeVisible();
    await waitForAnimationsDone(page.locator('body'));
    await expect(struck, 'the card asks it, so the text does not ask again').toHaveCount(0);
    await expect(sheet.getByText(LONG.question)).toHaveCount(1);
    const top = async () => (await ask.boundingBox())?.y;
    // The document is drawn once more when the folder's own read lands, and between the two it stands nowhere.
    let start: number | undefined;
    await expect.poll(async () => (start = await top())).toBeDefined();
    await field(page).click();
    await page.keyboard.type('No');
    await expect(struck).toHaveText(LONG.question);
    await expect(sheet.locator('[data-asked-note]')).toHaveText('Recording the answer removes this line');
    await page.keyboard.type(', none.');
    await expect(field(page), 'the text is drawn again under the cursor').toHaveValue('No, none.');
    await field(page).fill(`${LONG.typed} `.repeat(14));
    await field(page).press(END_OF_TEXT);
    await field(page).pressSequentially('And one last line.');
    expect(await top()).toBe(start);
    const typing = await field(page).evaluate((box: HTMLTextAreaElement) => {
      const style = getComputedStyle(box);
      const end = box.scrollHeight - parseFloat(style.paddingBottom);
      return { cut: end - (box.scrollTop + box.clientHeight), line: parseFloat(style.lineHeight), scrolled: box.scrollTop };
    });
    expect(typing.scrolled).toBeGreaterThan(0);
    expect(typing.cut, 'the caret stands below the field').toBeLessThan(typing.line / 4);
    await send(page, opened, LONG);
    await finish(page, opened, LONG);
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
    await expect(struck).toHaveCount(0);
    await waitForAnimationsDone(page.locator('body'));
    expect(await top()).toBe(start);
  });

  test('says which list a line went into, whose heading is what makes it a no', async ({ page }) => {
    const opened = await openNeedsYou(page, [INTO_THE_EXCLUDES_LIST], {}, 'ko');
    await send(page, opened, INTO_THE_EXCLUDES_LIST);
    await finish(page, opened, INTO_THE_EXCLUDES_LIST);
    await expect(turnLine(page)).toHaveText('문서의 ‘다루지 않는 것’에 기록했어요');
    await expect(answerInText(page)).toContainText(INTO_THE_EXCLUDES_LIST.written);
  });

  test('marks an answer among what the document covers, addresses it there, and never scrolls by itself', async ({ page }) => {
    const opened = await openNeedsYou(page, [INTO_THE_COVERS_LIST]);
    await send(page, opened, INTO_THE_COVERS_LIST);
    await finish(page, opened, INTO_THE_COVERS_LIST);
    await expect(answerInText(page)).toHaveCount(1);
    await expect(answerInText(page)).toContainText(INTO_THE_COVERS_LIST.written);
    await expect(answerInText(page), 'a day in the reader’s words, not the English mark').not.toContainText("a person's answer");
    expect(await stageOf(page).locator('[data-pane-scroll]').evaluateAll((panes) => panes.every((pane) => pane.scrollTop === 0))).toBe(true);
    await stageOf(page).getByTestId('for-you-open-document').click();
    await expect(page).toHaveURL(/\/docs\/\?slug=.*organization-folder.*#includes$/);
  });

  test('marks an answer written as a paragraph of its own', async ({ page }) => {
    const opened = await openNeedsYou(page, [A_SECOND_PARAGRAPH]);
    await send(page, opened, A_SECOND_PARAGRAPH);
    await finish(page, opened, A_SECOND_PARAGRAPH);
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
    await expect(stageOf(page).getByTestId('for-you-passage')).toContainText(A_SECOND_PARAGRAPH.written);
    await expect(answerInText(page)).toHaveCount(1);
    await expect(answerInText(page)).toContainText(A_SECOND_PARAGRAPH.written);
  });

  test("quotes the opening of a long reply without its marks, and keeps Undo and the document in view", async ({ page }) => {
    const opened = await openNeedsYou(page, [UNDER_ITS_QUESTION]);
    await send(page, opened, UNDER_ITS_QUESTION);
    await finish(page, opened, UNDER_ITS_QUESTION);
    const said = stageOf(page).getByTestId('for-you-said');
    await expect(said).toContainText('어긋나는 점:');
    await expect(said).not.toContainText('**');
    for (const id of ['for-you-undo', 'for-you-see-conversation', 'for-you-document-head']) await expect(stageOf(page).getByTestId(id)).toBeInViewport();
    await expect(rowOf(page, UNDER_ITS_QUESTION).getByTestId('for-you-mark')).toHaveText('Still open');
  });

  for (const { name, change, stage, counted } of [
    { name: 'the agent wrote nothing', change: null, stage: 'notWritten', counted: true },
    { name: 'the agent only removed the question', change: dropQuestion(LONG), stage: 'lost', counted: false },
    { name: 'the agent left the question and put the answer under it', change: UNDER_ITS_QUESTION.write, stage: 'keptOpen', counted: true },
    { name: "the agent wrote the answer on the question's own line", change: joinQuestion(LONG), stage: 'partly', counted: false },
  ] as const) {
    test(`never says written when ${name} and says it is done`, async ({ page }) => {
      const opened = await openNeedsYou(page, [LONG]);
      await send(page, opened, LONG);
      await finish(page, opened, LONG, change);
      await expect(turnLine(page)).toHaveAttribute('data-answer-stage', stage);
      await expect(stageOf(page)).not.toContainText('Written into the document');
      await expect(rowOf(page, LONG)).toBeVisible();
      await expect(page.getByTestId('for-you-group-questions')).toContainText(counted ? 'Questions in documents' : 'Questions to check');
      await expect(page.getByTestId('for-you-head')).toContainText(counted ? '1 question waiting' : 'Nothing');
      if (counted) await expect(badge(page)).toHaveText('1');
      else await expect(badge(page)).toHaveCount(0);
      if (stage === 'notWritten') await expect(field(page)).toHaveValue(LONG.typed);
      if (stage === 'keptOpen') await expect(field(page)).toHaveValue('');
    });
  }

  test('an undo takes back the second answer alone, to the byte, and puts its words back in the field', async ({ page }) => {
    const opened = await openNeedsYou(page);
    await send(page, opened, SHORT);
    await finish(page, opened, SHORT);
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
    await send(page, opened, LONG);
    await finish(page, opened, LONG);
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');

    await stageOf(page).getByTestId('for-you-undo').click();
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'undone');
    await expect(field(page)).toHaveValue(LONG.typed);
    await expect(badge(page)).toHaveText('1');
    expect(opened.documents.texts.get(LONG.slug)).toBe(LONG.text);
    expect(opened.documents.texts.get(SHORT.slug)).toBe(SHORT.write(SHORT.text));
    await rowOf(page, SHORT).click();
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
  });

  test('keeps the words typed for a question that is reworded, until the person discards them', async ({ page }) => {
    const { harness, documents } = await openNeedsYou(page);
    await rowOf(page, LONG).click();
    await field(page).fill(LONG.typed);
    await rowOf(page, SHORT).click();

    const reworded = LONG.text.replace(LONG.question, 'Is this asked in other words now?');
    documents.texts.set(LONG.slug, reworded);
    await harness.mutateSource(page, `${LONG.slug}.md`, reworded);
    await expect(page.locator('[data-testid="for-you-row"]').filter({ hasText: 'Is this asked in other words now?' })).toHaveCount(1);
    await expect(rowOf(page, LONG)).toHaveCount(1);
    await rowOf(page, LONG).click();
    await expect(field(page)).toHaveValue(LONG.typed);
    await expect(stageOf(page)).toContainText('This question was changed or removed in the document. Your answer stays until you move or discard it.');
    await field(page).press('ControlOrMeta+Enter');
    expect(await prompts(harness, page)).toBe(0);

    // Left and come back to, the words are still there.
    await leave(page);
    await page.getByTestId('app-nav-rail-item-forYou').click();
    await rowOf(page, LONG).click();
    await expect(field(page)).toHaveValue(LONG.typed);
    await stageOf(page).getByTestId('for-you-discard').click();
    await expect(rowOf(page, LONG)).toHaveCount(0);

    // Discarded by mistake, they come back; moved, they stand under the new words, ready to send.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(rowOf(page, LONG)).toHaveAttribute('aria-current', 'true');
    await expect(field(page)).toHaveValue(LONG.typed);
    await expect(stageOf(page).getByTestId('for-you-moves')).toContainText('Is this asked in other words now?');
    // A press this soon after the last one is taken for its second click.
    await expect(async () => {
      await stageOf(page).getByTestId('for-you-move').click({ timeout: 500 });
      await expect(stageOf(page).getByTestId('for-you-move')).toHaveCount(0, { timeout: 200 });
    }).toPass();
    await expect(rowOf(page, LONG)).toHaveCount(0);
    await expect(stageOf(page)).toContainText('Is this asked in other words now?');
    await expect(field(page)).toHaveValue(LONG.typed);
    await expect(field(page)).toBeFocused();
    await field(page).press('ControlOrMeta+Enter');
    await expect.poll(() => prompts(harness, page)).toBe(1);
  });

  test('keeps the field under the person when its document is set aside mid-sentence', async ({ page }) => {
    const { harness, documents } = await openNeedsYou(page);
    await rowOf(page, LONG).click();
    await field(page).click();
    const setAside = LONG.text.replace(/^---\n/u, '---\nreview_state: human_decides\n');
    documents.texts.set(LONG.slug, setAside);
    await harness.mutateSource(page, `${LONG.slug}.md`, setAside);
    await expect(page.locator('[data-testid="for-you-row"][data-row-kind="kept"]')).toHaveCount(1);

    await expect(field(page)).toBeFocused();
    await expect(stageOf(page)).toContainText('This document waits for your own decision, so no answer can be sent now.');
    await page.keyboard.type(LONG.typed);
    await expect(field(page)).toHaveValue(LONG.typed);
    await field(page).press('ControlOrMeta+Enter');
    expect(await prompts(harness, page)).toBe(0);
    await rowOf(page, SHORT).click();
    await expect(field(page)).toHaveValue('');
    await rowOf(page, LONG).click();
    await expect(field(page)).toHaveValue(LONG.typed);

    // Back among the open questions, the same words can go.
    documents.texts.set(LONG.slug, LONG.text);
    await harness.mutateSource(page, `${LONG.slug}.md`, LONG.text);
    await expect(page.locator('[data-testid="for-you-row"][data-row-kind="kept"]')).toHaveCount(0);
    await expect(field(page)).toHaveValue(LONG.typed);
    await field(page).press('ControlOrMeta+Enter');
    await expect.poll(() => prompts(harness, page)).toBe(1);
  });

  test('cannot be undone while an agent works in the folder, and can once it ends', async ({ page }) => {
    const opened = await openNeedsYou(page);
    await send(page, opened, LONG);
    await finish(page, opened, LONG);
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
    await page.getByTestId('app-nav-rail-item-map').or(page.getByTestId('app-nav-rail-item-topology')).first().click();
    await askOnMap(page, opened, 'Tidy the map.');
    await page.getByTestId('app-nav-rail-item-forYou').click();
    await rowOf(page, LONG).click();
    const undo = stageOf(page).getByTestId('for-you-undo');
    await expect(undo).toBeDisabled();
    await expect(stageOf(page)).toContainText('You can undo when the agent finishes.');
    await opened.harness.answer(page, 'Done.');
    await expect(undo).toBeEnabled();
    await expect(stageOf(page)).not.toContainText('You can undo when the agent finishes.');
  });

  test('cannot be sent while an agent is stopped in the map, whose request stays open', async ({ page }) => {
    const opened = await openNeedsYou(page, [LONG], { runtimeId: 'codex-acp', permissionCommand: 'pnpm test' });
    await page.goto('/en/topology/?guides=off');
    await page.getByTestId(MAP_CHAT_DOOR).click();
    const chat = page.getByTestId('agent-talk-panel');
    await expect(chat).toHaveAttribute('data-talk-status', 'ready');
    await chat.getByRole('textbox').fill('Run the tests.');
    await page.getByTestId('talk-send').click();
    await opened.harness.read(page);
    await opened.harness.wait(page);
    await expect(page.getByTestId('talk-permission-card')).toBeVisible();
    await page.getByTestId('app-nav-rail-item-forYou').click();

    const sent = await prompts(opened.harness, page);
    await rowOf(page, LONG).click();
    await field(page).fill(LONG.typed);
    await expect(stageOf(page).getByTestId('for-you-record')).toBeDisabled();
    await expect(stageOf(page)).toContainText('Answer the stopped agent first.');
    await field(page).press('ControlOrMeta+Enter');
    expect(await prompts(opened.harness, page)).toBe(sent);
    expect(opened.harness.agents.count('answered')).toBe(0);
    await expect(page.locator('[data-testid="for-you-row"][data-row-kind="ask"]')).toHaveCount(1);
  });

  test('keeps the question under the cursor, and answers nothing, when a request arrives above it', async ({ page }) => {
    const opened = await openNeedsYou(page, [LONG], { runtimeId: 'codex-acp', permissionCommand: 'pnpm test' });
    await page.goto('/en/topology/?guides=off');
    await page.getByTestId(MAP_CHAT_DOOR).click();
    const chat = page.getByTestId('agent-talk-panel');
    await expect(chat).toHaveAttribute('data-talk-status', 'ready');
    await chat.getByRole('textbox').fill('Run the tests.');
    await page.getByTestId('talk-send').click();
    await expect.poll(() => prompts(opened.harness, page)).toBe(1);
    await page.getByTestId('app-nav-rail-item-forYou').click();

    // The first row is shown and typed into without ever being picked.
    await field(page).click();
    await page.keyboard.type('No separate');
    await opened.harness.read(page);
    await opened.harness.wait(page);
    const request = page.locator('[data-testid="for-you-row"][data-row-kind="ask"]');
    await expect(request).toHaveCount(1);
    await page.keyboard.type(' judge.');
    await page.keyboard.press('Enter');
    await page.keyboard.type('One reader is enough.');
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue('No separate judge.\nOne reader is enough.');
    await expect(rowOf(page, LONG)).toHaveAttribute('aria-current', 'true');
    await expect(request).toHaveCount(1);
    expect(opened.harness.agents.count('answered')).toBe(0);
  });

  test('keeps the words of an answer it could not find while the document is checked', async ({ page }) => {
    const opened = await openNeedsYou(page, [LONG]);
    await send(page, opened, LONG);
    await finish(page, opened, LONG, dropQuestion(LONG));
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'lost');
    await stageOf(page).getByTestId('for-you-open-document').click();
    await expect(page.getByTestId('for-you')).toHaveCount(0);
    await page.getByTestId('app-nav-rail-item-forYou').click();
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'lost');
    await expect(stageOf(page).getByTestId('for-you-typed')).toHaveText(LONG.typed);
    // Put back, the question takes the words again.
    await stageOf(page).getByTestId('for-you-undo').click();
    await expect(field(page)).toHaveValue(LONG.typed);
  });

  test('waits here for a person who left while it was being written', async ({ page }) => {
    const opened = await openNeedsYou(page, [LONG]);
    await send(page, opened, LONG);
    await leave(page);
    await page.getByTestId('app-nav-rail-item-forYou').click();
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'writing');
    await expect(field(page)).toHaveAttribute('readonly', '');
    await leave(page);
    await finish(page, opened, LONG);
    await page.getByTestId('app-nav-rail-item-forYou').click();
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
    await expect(rowOf(page, LONG).getByTestId('for-you-mark')).toHaveText('Written into the document');
  });

  test('keeps the run card off its own item, and shows it beside any other', async ({ page }) => {
    const opened = await openNeedsYou(page);
    await send(page, opened, LONG);
    await expect(runCard(page)).toHaveCount(0);
    await rowOf(page, SHORT).click();
    await expect(runCard(page)).toHaveAttribute('data-phase', 'running');
    await rowOf(page, LONG).click();
    await expect(runCard(page)).toHaveCount(0);
    await finish(page, opened, LONG);
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
    await expect(runCard(page)).toHaveCount(0);
    // Read here, so the card has nothing left to say beside another item.
    await rowOf(page, SHORT).click();
    await expect(field(page)).toBeVisible();
    await expect(runCard(page)).toHaveCount(0);
  });

  test('the card on another screen names the document Claude wrote, and opens the conversation', async ({ page }) => {
    const opened = await openNeedsYou(page, [LONG]);
    await send(page, opened, LONG);
    await leave(page);
    await expect(runCard(page)).toHaveAttribute('data-phase', 'running');
    await finish(page, opened, LONG);
    await expect(runCard(page)).toHaveAttribute('data-phase', 'written');
    await expect(runCard(page).getByTestId('work-run-title')).toHaveText('1 file written');
    await expect(runCard(page).getByTestId('work-run-detail')).toContainText('organization-folder');
    await runCard(page).getByTestId('work-run-open-conversation').click();
    await expect(page.getByTestId('agent-talk-panel')).toContainText(`Edit a concept${LONG.slug}`);
  });

  test('See the conversation opens it while it is written, once it is, and after an undo', async ({ page }) => {
    const opened = await openNeedsYou(page, [LONG]);
    const chat = page.getByTestId('unknowns-agent-dock').getByTestId('agent-talk-panel');
    const seeIt = async (says: string) => {
      await stageOf(page).getByTestId('for-you-see-conversation').click();
      await expect(chat).toContainText(says);
      await expect(chat).toBeInViewport();
      await page.getByTestId('app-nav-rail-item-forYou').click();
      await expect(turnLine(page)).toBeVisible();
    };
    await send(page, opened, LONG);
    await seeIt(LONG.typed);
    await finish(page, opened, LONG);
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
    await seeIt(`Edit a concept${LONG.slug}`);
    await stageOf(page).getByTestId('for-you-undo').click();
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'undone');
    await seeIt(`Edit a concept${LONG.slug}`);
  });

  test("See the conversation opens the answer's own, though a later one was begun on the map", async ({ page }) => {
    const opened = await openNeedsYou(page, [LONG]);
    await send(page, opened, LONG);
    await finish(page, opened, LONG);
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
    await leave(page);
    await askOnMap(page, opened, 'What is a launch?', { afterAnswer: true });
    await opened.harness.answer(page, 'A day.');
    await expect(page.getByTestId('agent-talk-panel').filter({ visible: true })).toContainText('A day.');

    await page.getByTestId('app-nav-rail-item-forYou').click();
    await stageOf(page).getByTestId('for-you-see-conversation').click();
    const dock = page.getByTestId('unknowns-agent-dock').getByTestId('agent-talk-panel');
    await expect(dock).toContainText(`Edit a concept${LONG.slug}`);
    await expect(dock).not.toContainText('What is a launch?');
  });

  test('See the conversation leaves while the map works, ends nothing there, and comes back by itself', async ({ page }) => {
    const opened = await openNeedsYou(page, [LONG]);
    await send(page, opened, LONG);
    await finish(page, opened, LONG);
    const link = stageOf(page).getByTestId('for-you-see-conversation');
    await expect(link).toBeVisible();
    await leave(page);
    await askOnMap(page, opened, 'What is a launch?', { afterAnswer: true });
    await page.getByTestId('app-nav-rail-item-forYou').click();
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
    await expect(link).toHaveCount(0);

    await opened.harness.answer(page, 'A day.');
    await expect(link).toBeVisible();
    expect((await opened.harness.snapshot(page)).calls.filter((call) => call.method === 'stopped')).toEqual([]);
    await link.click();
    await expect(page.getByTestId('unknowns-agent-dock').getByTestId('agent-talk-panel')).toContainText(`Edit a concept${LONG.slug}`);
  });

  test("See the conversation opens the answers' own, and none of the talk in the panel", async ({ page }) => {
    const opened = await openNeedsYou(page, [LONG, SHORT]);
    await send(page, opened, LONG);
    await finish(page, opened, LONG);
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
    await leave(page);
    await askOnMap(page, opened, 'What is a launch?', { afterAnswer: true });
    await opened.harness.answer(page, 'A day.');
    await expect(page.getByTestId('agent-talk-panel').filter({ visible: true })).toContainText('A day.');
    await page.getByTestId('app-nav-rail-item-forYou').click();
    // The panel goes on showing the map's conversation, so the second answer goes on where the first one was given.
    await send(page, opened, SHORT);
    await finish(page, opened, SHORT);
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
    await expect(panelTalk(page), 'nothing in the panel is replaced').toContainText('A day.');
    await expect(panelTalk(page)).not.toContainText(SHORT.slug);

    await rowOf(page, LONG).click();
    await stageOf(page).getByTestId('for-you-see-conversation').click();
    const dock = page.getByTestId('unknowns-agent-dock').getByTestId('agent-talk-panel');
    await expect(dock).toContainText(`Edit a concept${LONG.slug}`);
    await expect(dock).not.toContainText('What is a launch?');
  });

  test('Done lets the only result go at once, and the page says nothing waits', async ({ page }) => {
    const opened = await openNeedsYou(page, [LONG]);
    await send(page, opened, LONG);
    await expect(stageOf(page).getByTestId('for-you-done')).toHaveCount(0);
    await page.keyboard.press('j');
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'writing');
    await finish(page, opened, LONG);
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'written');
    await expect(stageOf(page).getByTestId('for-you-done')).toHaveText('Done');
    await expect(stageOf(page)).toContainText('You can undo it here until you press Done.');
    await page.keyboard.press('j');
    await expect(page.getByTestId('for-you')).toHaveAttribute('data-for-you-state', 'calm');
    await expect(rowOf(page, LONG)).toHaveCount(0);
    await leave(page);
    await page.getByTestId('app-nav-rail-item-forYou').click();
    await expect(page.getByTestId('for-you')).toHaveAttribute('data-for-you-state', 'calm');
  });

  test('the request the answer waits on is a row here, answered on its card', async ({ page }) => {
    const opened = await openNeedsYou(page, [LONG, SHORT], { runtimeId: 'codex-acp', permissionCommand: 'pnpm test' });
    await send(page, opened, LONG);
    await opened.harness.read(page);
    await opened.harness.wait(page);
    await expect(turnLine(page)).toHaveAttribute('data-answer-stage', 'asking');
    await stageOf(page).getByTestId('for-you-see-request').click();
    await expect(page.locator('[data-testid="for-you-row"][data-row-kind="ask"]')).toHaveAttribute('aria-current', 'true');
    // Shown here, so no card asks it a second time; beside another item the card asks it.
    await expect(runCard(page)).toHaveCount(0);
    await rowOf(page, SHORT).click();
    await expect(runCard(page)).toHaveAttribute('data-phase', 'asking');
  });

  test('sends nothing when the document cannot be read first, and keeps the words', async ({ page }) => {
    const opened = await openNeedsYou(page, [LONG]);
    opened.documents.unreadable = true;
    await rowOf(page, LONG).click();
    await field(page).fill(LONG.typed);
    await stageOf(page).getByTestId('for-you-record').click();
    await expect(stageOf(page)).toContainText('Atlas could not read the document, so nothing was sent.');
    await expect(field(page)).toHaveValue(LONG.typed);
    await expect(stageOf(page).getByTestId('for-you-record')).toBeEnabled();
    expect(await prompts(opened.harness, page)).toBe(0);
  });
});

/** With `FOR_YOU_SHOTS=<dir>`, the results a real agent's answers reach, at the widths the design names. */
const SHOTS = process.env.FOR_YOU_SHOTS;
const RESERVED: AnswerTrial = { ...SHORT, text: SHORT.text.replace(/^---\n/u, '---\nreview_state: human_decides\n') };
const keptRow = (page: Page) => page.locator('[data-testid="for-you-row"][data-row-kind="kept"]');

test('a document kept for the person takes their words as typed, asks no agent, and lets go only at their mark', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { harness, documents } = await openNeedsYou(page, [LONG, RESERVED]);
  await keptRow(page).click();
  await field(page).fill(RESERVED.typed);
  await leave(page);
  await page.getByTestId('app-nav-rail-item-forYou').click();
  await keptRow(page).click();
  await expect(field(page), 'half-typed words wait for the person').toHaveValue(RESERVED.typed);
  expect(documents.texts.get(RESERVED.slug)).toBe(RESERVED.text);

  await field(page).press('ControlOrMeta+Enter');
  await expect(stageOf(page).getByTestId('for-you-landed')).toHaveAttribute('data-written', 'true');
  await expect(answerInText(page)).toContainText('come back valid for 30 days');
  expect(documents.texts.get(RESERVED.slug)).toContain('review_state: human_decides');
  expect(documents.texts.get(RESERVED.slug)).not.toContain(`- ${RESERVED.question}`);
  expect(await prompts(harness, page), 'nothing goes to an agent').toBe(0);

  await stageOf(page).getByTestId('for-you-undo').click();
  await expect(field(page)).toHaveValue(RESERVED.typed);
  expect(documents.texts.get(RESERVED.slug), 'to the byte').toBe(RESERVED.text);

  await stageOf(page).getByTestId('for-you-record').click();
  await stageOf(page).getByTestId('for-you-decided').click();
  await expect(keptRow(page)).toHaveCount(0);
  expect(documents.texts.get(RESERVED.slug)).not.toContain('human_decides');

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await keptRow(page).click();
  await expect(stageOf(page).getByTestId('for-you-typed'), 'undoing the mark brings the answer back').toHaveText(RESERVED.typed);
  await stageOf(page).getByTestId('for-you-undo').click();
  await expect(field(page)).toHaveValue(RESERVED.typed);
  expect(documents.texts.get(RESERVED.slug), 'and its own Undo with it').toBe(RESERVED.text);
});

test('two kept documents answered while the first is still being saved, and the page left meanwhile, both keep their answer', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const second: AnswerTrial = { ...LONG, slug: 'capabilities/second', text: LONG.text.replace(/^---\n/u, '---\nreview_state: human_decides\n').replace(/^uid: .*$/mu, 'uid: 00000000-0000-4000-8000-000000000077') };
  const { documents } = await openNeedsYou(page, [LONG, RESERVED, second]);
  let save = () => undefined as void;
  documents.saving = new Promise((resolve) => { save = resolve; });
  const kept = (trial: AnswerTrial) => keptRow(page).filter({ hasText: trial.question });
  for (const trial of [RESERVED, second]) {
    await kept(trial).click();
    await field(page).fill(trial.typed);
    await field(page).press('ControlOrMeta+Enter');
    await expect(field(page)).not.toBeEditable();
  }
  await leave(page);
  await page.getByTestId('app-nav-rail-item-forYou').click();
  await kept(RESERVED).click();
  await expect(field(page), 'the write is still under way').not.toBeEditable();
  save();
  await expect(stageOf(page).getByTestId('for-you-landed')).toHaveAttribute('data-written', 'true');
  await keptRow(page).nth(1).click();
  await expect(stageOf(page).getByTestId('for-you-typed')).toHaveText(second.typed);
  await keptRow(page).nth(0).click();
  await expect(stageOf(page).getByTestId('for-you-typed')).toHaveText(RESERVED.typed);
  await stageOf(page).getByTestId('for-you-undo').click();
  await expect(field(page)).toHaveValue(RESERVED.typed);
  expect(documents.texts.get(RESERVED.slug)).toBe(RESERVED.text);
  expect(documents.texts.get(second.slug)).toContain('a person');
});

const CORRECTED = 'It is charged once the parcel leaves.';
const REVIEWED: AnswerTrial = {
  ...SHORT, slug: 'capabilities/pay', question: 'none', typed: 'The card is charged once the parcel leaves.', written: CORRECTED, reply: 'I corrected the document.',
  text: `---\nuid: 00000000-0000-4000-8000-000000000031\nkind: capability\ntitle: Pay an invoice\nreview_state: confirmed\nreviewed_at: "2026-12-01T09:00:00+09:00"\nreviewed_digest: "${'0'.repeat(32)}"\n---\n\nThe card is charged at the order.\n`,
  write: (text) => text.replace('The card is charged at the order.', `${CORRECTED} (a person's answer, 2026-12-28)`),
};
const fixTurn = (page: Page) => page.getByTestId('review-fix-turn');
const openReview = async (page: Page, locale: 'en' | 'ko' = 'en') => {
  const opened = await openNeedsYou(page, [LONG, REVIEWED], {}, locale);
  await page.getByTestId('app-nav-rail-item-changes').click();
  await page.getByTestId('review-wrong').click();
  return opened;
};
const correction = (page: Page) => page.getByTestId('review-fix').getByTestId('answer-field');

test.describe('a description Review asks about', () => {
  test('is corrected from the card, shown written where it stands, and taken back in one press', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const opened = await openReview(page);
    const { harness, documents } = opened;
    await correction(page).fill(REVIEWED.typed);
    await page.getByTestId('app-nav-rail-item-forYou').click();
    await expect(page.locator('[data-testid="for-you-row"][data-row-kind="question"]'), 'a correction is no question of Needs you').toHaveCount(1);
    await page.getByTestId('app-nav-rail-item-changes').click();
    await expect(correction(page), 'half-typed words wait for the person').toHaveValue(REVIEWED.typed);
    expect(await prompts(harness, page)).toBe(0);

    await correction(page).press('ControlOrMeta+Enter');
    await expect.poll(() => prompts(harness, page)).toBe(1);
    await expect(fixTurn(page)).toHaveAttribute('data-fix-stage', 'writing');
    await finish(page, opened, REVIEWED);
    await expect(fixTurn(page)).toHaveAttribute('data-fix-stage', 'written');
    await expect(page.getByTestId('review-fix-passage')).toHaveText(CORRECTED);
    await expect(page.getByTestId('review-question').getByTestId('settled-answer')).toContainText(CORRECTED);
    expect(documents.texts.get(REVIEWED.slug), 'the review stays the person’s to give').toContain('reviewed_at: "2026-12-01T09:00:00+09:00"');

    await page.getByTestId('review-fix-undo').click();
    await expect(fixTurn(page)).toHaveAttribute('data-fix-stage', 'undone');
    await expect(correction(page)).toHaveValue(REVIEWED.typed);
    expect(documents.texts.get(REVIEWED.slug)).toBe(REVIEWED.text);

    // Taken back, the question stands as before: the field closes and opens again with the words.
    const wrong = page.getByTestId('review-wrong');
    await wrong.click();
    await expect(page.getByTestId('review-fix')).toHaveCount(0);
    await expect(page.getByTestId('review-still-right')).toBeVisible();
    await wrong.click();
    await expect(correction(page)).toHaveValue(REVIEWED.typed);
    await expect(fixTurn(page)).toHaveCount(0);
  });

  test('leaves Review for good once the person presses Still right on it', async ({ page }) => {
    const opened = await openReview(page);
    await correction(page).fill(REVIEWED.typed);
    await page.getByTestId('review-correct').click();
    await expect.poll(() => prompts(opened.harness, page)).toBe(1);
    await finish(page, opened, REVIEWED);
    await expect(page.getByTestId('review-fix-then')).toContainText('Still right');
    await page.getByTestId('review-still-right').click();
    await expect(page.getByTestId('review-asks')).toHaveCount(0);
    await page.getByTestId('app-nav-rail-item-forYou').click();
    await page.getByTestId('app-nav-rail-item-changes').click();
    await expect(page.getByTestId('review-asks')).toHaveCount(0);
  });

  test('is not called corrected when the agent says so and changed nothing', async ({ page }) => {
    const opened = await openReview(page);
    await correction(page).fill(REVIEWED.typed);
    await page.getByTestId('review-correct').click();
    await expect.poll(() => prompts(opened.harness, page)).toBe(1);
    await finish(page, opened, REVIEWED, null);
    await expect(fixTurn(page)).toHaveAttribute('data-fix-stage', 'notWritten');
    await expect(correction(page)).toHaveValue(REVIEWED.typed);
    await page.getByTestId('review-wrong').click();
    await expect(page.getByTestId('review-fix')).toHaveCount(0);
  });
});

test.describe('an answer, captured', () => {
  test.skip(!SHOTS, 'set FOR_YOU_SHOTS to a folder to capture');
  test.use({ colorScheme: 'dark' });
  const CAPTURES = [
    { name: 'written-covers', trial: INTO_THE_COVERS_LIST, change: INTO_THE_COVERS_LIST.write, stage: 'written' },
    { name: 'written-excludes', trial: INTO_THE_EXCLUDES_LIST, change: INTO_THE_EXCLUDES_LIST.write, stage: 'written' },
    { name: 'written-also', trial: INTO_THE_COVERS_LIST, change: INTO_THE_COVERS_LIST.write, stage: 'written', also: ['capabilities/vault-conversation-agent.md', 'domains/customer-work.md', 'project.md'] },
    { name: 'written-paragraph', trial: A_SECOND_PARAGRAPH, change: A_SECOND_PARAGRAPH.write, stage: 'written' },
    { name: 'keptOpen', trial: UNDER_ITS_QUESTION, change: UNDER_ITS_QUESTION.write, stage: 'keptOpen' },
    { name: 'partly', trial: INTO_THE_COVERS_LIST, change: joinQuestion(INTO_THE_COVERS_LIST), stage: 'partly' },
    { name: 'lost', trial: INTO_THE_COVERS_LIST, change: dropQuestion(INTO_THE_COVERS_LIST), stage: 'lost' },
    { name: 'notWritten', trial: INTO_THE_COVERS_LIST, change: null, stage: 'notWritten' },
  ] as const;
  test('a long answer typed, and the conversation opened from its link, in ko at 1440', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const opened = await openNeedsYou(page, [LONG], {}, 'ko');
    await field(page).fill(`${LONG.typed} `.repeat(5));
    await field(page).pressSequentially('마지막 줄이에요.');
    await waitForAnimationsDone(page.locator('body'));
    await page.screenshot({ path: `${SHOTS}/ko_typing-long@1440.png` });
    await send(page, opened, LONG);
    await finish(page, opened, LONG);
    await stageOf(page).getByTestId('for-you-see-conversation').click();
    await expect(page.getByTestId('unknowns-agent-dock')).toContainText('organization-folder');
    await waitForAnimationsDone(page.locator('body'));
    await page.screenshot({ path: `${SHOTS}/ko_conversation@1440.png` });
  });
  for (const [width, height] of [[1040, 720], [1728, 1085], [1920, 1050]] as const) {
    test(`a kept document and a correction in ko at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const shot = async (name: string) => {
        await page.mouse.move(0, 0);
        await waitForAnimationsDone(page.locator('body'));
        await page.screenshot({ path: `${SHOTS}/ko_${name}@${width}.png` });
      };
      const opened = await openNeedsYou(page, [LONG, RESERVED, REVIEWED], {}, 'ko');
      await keptRow(page).click();
      await field(page).fill(RESERVED.typed);
      await shot('kept-typed');
      await field(page).press('ControlOrMeta+Enter');
      await expect(stageOf(page).getByTestId('for-you-landed')).toBeVisible();
      await shot('kept-landed');
      await page.getByTestId('app-nav-rail-item-changes').click();
      await page.getByTestId('review-wrong').click();
      await shot('fix-open');
      await correction(page).fill(REVIEWED.typed);
      await correction(page).press('ControlOrMeta+Enter');
      await expect(fixTurn(page)).toHaveAttribute('data-fix-stage', 'writing');
      await shot('fix-writing');
      await finish(page, opened, REVIEWED);
      await expect(fixTurn(page)).toHaveAttribute('data-fix-stage', 'written');
      await shot('fix-written');
      await page.keyboard.press('ControlOrMeta+j');
      await expect(panelTalk(page).first()).toBeVisible();
      await shot('fix-chat');
    });
  }
  for (const { locale, width, height } of [
    { locale: 'ko', width: 1040, height: 720 },
    { locale: 'ko', width: 1440, height: 900 },
    { locale: 'ko', width: 1728, height: 1084 },
    { locale: 'en', width: 1440, height: 900 },
  ] as const) {
    for (const { name, trial, change, stage, ...more } of CAPTURES) {
      test(`${name} in ${locale} at ${width}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        const opened = await openNeedsYou(page, [trial], {}, locale);
        if ('also' in more) opened.documents.also = more.also;
        await send(page, opened, trial);
        await finish(page, opened, trial, change);
        await expect(turnLine(page)).toHaveAttribute('data-answer-stage', stage);
        await page.mouse.move(0, 0);
        await waitForAnimationsDone(page.locator('body'));
        await page.screenshot({ path: `${SHOTS}/${locale}_turn-${name}@${width}.png` });
      });
    }
  }
});
