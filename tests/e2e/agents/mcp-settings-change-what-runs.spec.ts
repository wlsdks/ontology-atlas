import { expect, test, type Page } from '@playwright/test';

import type { ConnectorsFile } from '../../../src/shared/contract/vault';
import { askServeProgram, recordAnswer } from '../../../scripts/design/look/source-text-program.mjs';
import { installDesktopRailRuntime, mountDesktopVault } from '../desktop-rail-arrival-harness';
import { fakeOperations } from '../fake-operations';
import { waitForAnimationsDone } from '../settle';

/** A server's settings change what runs, and this computer is asked again before it does. */

const ROW = {
  id: 'c1', name: 'docs', transport: 'stdio', command: 'npx', args: ['-y', 'docs-one'],
  env: [{ name: 'DOCS_TOKEN', secretRef: 'connector:c1:DOCS_TOKEN' }], headers: [], enabled: false,
};

/** The list of one folder over `file`, told and changed by the app's own Rust code; every token it names is in the keychain. */
async function openServers(page: Page, locale: string, file: { text: string; turn?: Promise<void> }) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page, {
    'project.md': '---\nslug: project\nkind: project\ntitle: One\n---\nOne.\n',
    '.ontology-atlas/connectors.json': file.text,
  }, undefined, { replaceFixture: true });
  await fakeOperations(page, { vault_connectors: async () => (await recordAnswer('vault_connectors', file.text)) as ConnectorsFile });
  await page.exposeFunction('__changeServers', async (asked: unknown) => {
    await file.turn;
    const { ok } = await askServeProgram({ command: 'vault_connectors_change', content: file.text, asked }) as { ok: { text: string | null; told: unknown } };
    file.text = ok.text ?? file.text;
    return ok.told;
  });
  await page.addInitScript(() => {
    const host = window as unknown as { __changeServers: (asked: unknown) => Promise<unknown>; __TAURI_INTERNALS__: { invoke: (command: string, args?: { asked?: unknown; secretRef?: string }, ...rest: unknown[]) => Promise<unknown> } };
    const { invoke } = host.__TAURI_INTERNALS__;
    host.__TAURI_INTERNALS__.invoke = (command, args, ...rest) => {
      if (command === 'vault_connectors_change') return host.__changeServers(args?.asked);
      if (command === 'connector_secret_status') return Promise.resolve({ secretRef: args?.secretRef, stored: true, last4: '1234' });
      return invoke(command, args, ...rest);
    };
  });
  await mountDesktopVault(page, locale);
  await page.goto(`/${locale}/agents?mcp=connectors`);
}

for (const locale of ['ko', 'en', 'ja', 'zh'] as const) {
  test(`the settings of a server take its full path, ${locale}`, async ({ page }) => {
    const file = { text: JSON.stringify({ version: 1, connectors: [ROW] }) };
    await openServers(page, locale, file);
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
    expect(JSON.parse(file.text).connectors[0]).toEqual({ ...ROW, command: '/opt/homebrew/bin/npx' });
  });

  test(`another address asks this computer again, whatever is saved with it, ${locale}`, async ({ page }) => {
    const remote = {
      id: 'c1', name: 'docs', transport: 'http', url: 'https://mcp.old.example/mcp', args: [], env: [], enabled: true,
      headers: [{ name: 'Authorization', secretRef: 'connector:c1:Authorization' }, { name: 'X-Region', value: 'eu' }],
    };
    const before = JSON.stringify({ version: 1, connectors: [remote] });
    const file: { text: string; turn?: Promise<void> } = { text: before };
    await openServers(page, locale, file);
    const row = page.getByTestId('connectors-item');
    await page.getByTestId('connectors-item-allow').click({ timeout: 60_000 });
    await expect(row).toHaveAttribute('data-connector-enabled', 'true');

    await page.getByTestId('connectors-item-menu').click();
    const [name, line, value] = ['connectors-item-name', 'connectors-item-line', 'connectors-item-variable-value'].map((field) => page.getByTestId(field));
    await line!.fill('https://mcp.new.example/mcp');
    await expect(page.getByTestId('connectors-item-line-hint')).toContainText('Authorization');
    await name!.fill('billing');
    await value!.fill('us');
    await waitForAnimationsDone(page.locator('body'));
    await page.screenshot({ path: test.info().outputPath(`server-settings-${locale}.png`) });

    let write!: () => void;
    file.turn = new Promise((resolve) => { write = resolve; });
    await line!.press('Enter');
    for (const other of ['connectors-item-name-save', 'connectors-item-variable-value-save']) await expect(page.getByTestId(other)).toBeDisabled();
    await name!.press('Enter');
    write();
    await page.getByTestId('connectors-item-name-save').click();
    await expect.poll(() => JSON.parse(file.text).connectors[0]).toMatchObject({ name: 'billing', url: 'https://mcp.new.example/mcp' });
    await page.getByTestId('connectors-item-variable-value-save').click();
    await expect.poll(() => JSON.parse(file.text).connectors[0].headers).toEqual([remote.headers[0], { name: 'X-Region', value: 'us' }]);
    await page.getByTestId('connectors-item-close').click();
    await expect(row).toHaveAttribute('data-connector-enabled', 'false');
    await expect(page.getByTestId('connectors-item-waiting')).toHaveAttribute('data-waiting-changed', 'true');

    file.text = before;
    await page.reload();
    await expect(row).toContainText('https://mcp.old.example/mcp');
    await expect(row, 'a pull that puts the old address back runs it no more').toHaveAttribute('data-connector-enabled', 'false');
    await expect(page.getByTestId('connectors-item-waiting')).toHaveAttribute('data-waiting-changed', 'true');
  });
}
