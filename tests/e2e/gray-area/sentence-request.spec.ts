import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import type { GrayAreaChange, GrayAreaSnapshot } from '../../../src/shared/lib/project-source/tauri-gray-area';
import { waitForAnimationsDone } from '../settle';
import evidence from './fixtures/storefront-evidence.json' with { type: 'json' };
import { checkGrayArea, folderFiles, grayAreaPanel, installGrayAreaHarness, openChangedPage } from './harness';

/** The online store example in Korean, whose change opens with an empty line as a new function's does. */
const { changes, ...snapshot } = evidence;
const [change] = changes as GrayAreaChange[];
const STORE = {
  locale: 'ko' as const,
  concept: 'capabilities/coupon-redeem',
  files: folderFiles(join(process.cwd(), 'samples/storefront.ko')),
  snapshot: snapshot as unknown as GrayAreaSnapshot,
  change: { ...change!, parts: change!.parts.map((part) => ({ ...part, lines: [{ added: true, text: '' }, ...part.lines] })) },
  runtimeIds: ['claude-acp' as const],
};
const ANSWER = '문서의 문장은 이제 맞지 않아요. 결제가 실패해도 쿠폰은 사용된 채로 남아요.\n\n**확인한 것**\n\n- coupon-wallet.ts의 되돌리는 줄이 사라졌어요.\n- 다른 호출부는 없어요.';
const PROPOSAL = '- 쿠폰 사용\n\n쿠폰 사용의 “결제가 실패하면 쿠폰을 돌려줘야 해요.”를 “결제가 실패하면 고객 센터가 다시 발급해요.”로 바꿔요.\n\n까닭은 이래요.';

const press = (page: Page, name: string) => grayAreaPanel(page).getByRole('button', { name, exact: true }).click();

const sent = async (page: Page, work: Awaited<ReturnType<typeof installGrayAreaHarness>>) =>
  (await work.snapshot(page)).calls.filter((call) => call.method === 'session/prompt')
    .map((call) => (call.params as { params: { prompt: Array<{ text: string }> } }).params.prompt[0]!.text);

test('asks for the sentence at one press, and the conversation shows both requests as one line, live and told again', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 949 });
  const work = await installGrayAreaHarness(page, { ...STORE, listsConversations: true });
  await checkGrayArea(page);
  await openChangedPage(page);
  const first = page.getByTestId('gray-area-changed-code').locator('span.whitespace-pre-wrap');
  await expect(first.first()).not.toHaveText(/^\s*$/);

  await press(page, 'Claude Agent에게 묻기');
  await press(page, '보내기');
  await expect.poll(async () => (await sent(page, work)).length).toBe(1);
  await work.answer(page, ANSWER);
  const answer = page.getByTestId('gray-area-answer');
  await expect(answer).toContainText('사용된 채로 남아요.');
  await expect(answer).not.toContainText('확인한 것');
  await waitForAnimationsDone(grayAreaPanel(page));

  await press(page, '보낼 프롬프트 보기');
  const seen = await page.getByTestId('gray-area-exact-request').textContent();
  await press(page, '고칠 문장 부탁하기');
  await expect.poll(async () => (await sent(page, work)).length).toBe(2);
  await expect(page.getByTestId('gray-area-run')).toHaveAttribute('data-state', 'running');
  await expect(page.getByTestId('analysis-workbench'), 'nothing leads away from the finding').toHaveCount(0);
  await work.answer(page, PROPOSAL);
  await expect(answer).toHaveAttribute('data-proposal', 'true');
  await expect(answer).toContainText('쿠폰을 돌려줘야 해요.”를 “결제가 실패하면 고객 센터가 다시 발급해요.”로 바꿔요.');
  await expect(answer).not.toContainText('까닭은');
  await expect(answer).toContainText('문서에는 아직 쓰지 않았어요.');
  const texts = await sent(page, work);
  expect(texts[1], 'what is sent is what the panel showed').toBe(seen);
  for (const text of texts) expect(text).toContain('do not recompute them');

  await press(page, '대화 열기');
  const dock = page.getByTestId('analysis-workbench');
  const short = dock.locator('[data-acp-entry="user"]');
  const lines = [/^‘.+’ 문서가 지금 코드와 맞는지 확인해 주세요\.$/, /^‘.+’ 검사에서 본 문서 중 고칠 문장을 제안해 주세요\. 파일은 고치지 마세요\.$/];
  await expect(short).toHaveText(lines);
  await expect(page.getByRole('textbox', { name: '메시지', exact: true })).toHaveText('');
  await expect(dock).not.toContainText('bodyDigest');

  // Told again: a new conversation, then this one from the history.
  await dock.getByTestId('acp-chat-new').click();
  await expect(short).toHaveCount(0);
  await dock.getByTestId('acp-chat-history').click();
  const past = page.getByTestId('acp-chat-history-item').filter({ hasText: '문서가 지금 코드와 맞는지' });
  await expect(past).toHaveCount(1);
  await past.click();
  await expect(page.getByTestId('acp-chat-history-list')).toHaveCount(0);
  await expect(short).toHaveText(lines);
  await expect(dock).not.toContainText('bodyDigest');
});

test('the conversation suggests about the chosen concept by its own name, whatever was checked', async ({ page }) => {
  const work = await installGrayAreaHarness(page, STORE);
  await checkGrayArea(page);
  await openChangedPage(page);
  await press(page, 'Claude Agent에게 묻기');
  await press(page, '보내기');
  await expect.poll(async () => (await sent(page, work)).length).toBe(1);
  await work.answer(page, ANSWER);
  await expect(page.getByTestId('gray-area-answer')).toBeVisible();
  await press(page, '대화 열기');
  const dock = page.getByTestId('analysis-workbench');
  await expect(dock.getByRole('heading', { level: 2 })).toContainText('검사 · 보유 쿠폰함');
  await dock.getByTestId('acp-chat-new').click();
  const suggestions = dock.locator('[data-testid^="acp-chat-suggestion-"]');
  await expect(suggestions.first()).toContainText('「쿠폰 사용」');
  await expect(suggestions.filter({ hasText: '보유 쿠폰함' })).toHaveCount(0);
});

test('the evidence begins as far under its heading as it ends above the edge', async ({ page }) => {
  await installGrayAreaHarness(page, STORE);
  await checkGrayArea(page);
  const heading = page.getByTestId('gray-area-evidence');
  await heading.click();
  await waitForAnimationsDone(grayAreaPanel(page));
  const room = await heading.evaluate((button) => {
    const below = button.nextElementSibling!;
    const box = below.getBoundingClientRect();
    return { above: below.querySelector('dt')!.getBoundingClientRect().top - box.top, under: box.bottom - below.lastElementChild!.getBoundingClientRect().bottom };
  });
  expect(room.above).toBeGreaterThan(8);
  expect(Math.abs(room.above - room.under)).toBeLessThanOrEqual(1);
});
