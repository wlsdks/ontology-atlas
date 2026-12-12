import { expect, test, type CDPSession } from '@playwright/test';
import { installDesktopRailRuntime } from '../desktop-rail-arrival-harness';

const PROBES = [
  { lang: 'ja', text: 'Atlas 0123', expectPretendard: true },
  { lang: 'ja', text: 'ひらがなカタカナ', expectPretendard: false },
  { lang: 'ja', text: '接続地図検索', expectPretendard: false },
  { lang: 'zh-Hans', text: 'Atlas 0123', expectPretendard: true },
  { lang: 'zh-Hans', text: '连接地图检索', expectPretendard: false },
] as const;

async function platformFonts(cdp: CDPSession, selector: string): Promise<string[]> {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  return fonts.map((font) => font.familyName);
}

test.describe('CJK font fallback', () => {
  // One page holds every probe: each is its own element, sampled under its own lang.
  test('Latin keeps Pretendard and kana and han leave it, in Japanese and Simplified Chinese', async ({ page }) => {
    await installDesktopRailRuntime(page);
    await page.goto('/en/');
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    for (const [index, probe] of PROBES.entries()) {
      await test.step(`${probe.lang}: "${probe.text}" ${probe.expectPretendard ? 'keeps' : 'leaves'} Pretendard`, async () => {
        const id = `cjk-probe-${index}`;
        await page.evaluate(
          ({ id, lang, text }) => {
            document.documentElement.lang = lang;
            const el = document.createElement('p');
            el.id = id;
            el.style.transition = 'none';
            el.textContent = text;
            document.body.append(el);
          },
          { id, lang: probe.lang, text: probe.text },
        );
        const faces = async () => {
          // Hydration can restore the route locale; each sample owns this simulated future locale.
          await page.evaluate(async (lang) => {
            document.documentElement.lang = lang;
            await document.fonts.ready;
          }, probe.lang);
          const fonts = await platformFonts(cdp, `#${id}`);
          return {
            lang: await page.locator('html').getAttribute('lang'),
            hasFont: fonts.length > 0,
            usesPretendard: fonts.some((font) => /pretendard/i.test(font)),
          };
        };
        await expect.poll(faces).toEqual({
          lang: probe.lang,
          hasFont: true,
          usesPretendard: probe.expectPretendard,
        });
      });
    }
  });
});
