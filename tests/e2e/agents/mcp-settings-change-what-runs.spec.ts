import { expect, test } from '@playwright/test';

import { askServeProgram } from '../../../scripts/design/look/source-text-program.mjs';
import { installDesktopRailRuntime, mountDesktopVault } from '../desktop-rail-arrival-harness';

/** The sentence that asks for a full path leads to the field that takes it, and this computer is asked again. */

const ROW = {
  id: 'c1', name: 'docs', transport: 'stdio', command: 'npx', args: ['-y', 'docs-one'],
  env: [{ name: 'DOCS_TOKEN', secretRef: 'connector:c1:DOCS_TOKEN' }], headers: [], enabled: false,
};

for (const locale of ['ko', 'en', 'ja', 'zh'] as const) {
  test(`the settings of a server take its full path, ${locale}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    let held = JSON.stringify({ version: 1, connectors: [ROW] });
    await installDesktopRailRuntime(page, {
      'project.md': '---\nslug: project\nkind: project\ntitle: One\n---\nOne.\n',
      '.ontology-atlas/connectors.json': held,
    }, undefined, { replaceFixture: true });
    // The app's own Rust code changes the file.
    await page.exposeFunction('__changeServers', async (asked: unknown) => {
      const { ok } = await askServeProgram({ command: 'vault_connectors_change', content: held, asked }) as { ok: { text: string | null; told: unknown } };
      held = ok.text ?? held;
      return ok.told;
    });
    await page.addInitScript(() => {
      const host = window as unknown as { __changeServers: (asked: unknown) => Promise<unknown>; __TAURI_INTERNALS__: { invoke: (command: string, args?: { asked?: unknown }, ...rest: unknown[]) => Promise<unknown> } };
      const { invoke } = host.__TAURI_INTERNALS__;
      host.__TAURI_INTERNALS__.invoke = (command, args, ...rest) => (command === 'vault_connectors_change' ? host.__changeServers(args?.asked) : invoke(command, args, ...rest));
    });
    await mountDesktopVault(page, locale);
    await page.goto(`/${locale}/agents?mcp=connectors`);
    await page.getByTestId('connectors-item-change-line').click({ timeout: 60_000 });
    const command = page.getByTestId('connectors-item-line');
    await expect(command).toBeFocused();
    await expect(page.getByTestId('connectors-item-line-problem')).toBeVisible();

    const saves = [page.getByTestId('connectors-item-name-save'), page.getByTestId('connectors-item-line-save'), page.getByTestId('connectors-item-secret-save')];
    const boxes = await Promise.all(saves.map(async (save) => (await save.boundingBox())!));
    expect(new Set(boxes.map((box) => Math.round(box.height))), 'every Save keeps its word on one line').toEqual(new Set([32]));

    await command.fill('/opt/homebrew/bin/npx');
    await command.press('Enter');
    await expect(page.getByTestId('connectors-item-line-problem')).toHaveCount(0);
    await expect(page.getByTestId('connectors-item-dialog')).toContainText('/opt/homebrew/bin/npx -y docs-one');
    await page.getByTestId('connectors-item-close').click();
    await expect(page.getByTestId('connectors-item-change-line')).toHaveCount(0);
    expect(JSON.parse(held).connectors[0]).toEqual({ ...ROW, command: '/opt/homebrew/bin/npx' });
  });
}
