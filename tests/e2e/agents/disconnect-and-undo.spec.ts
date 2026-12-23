import { expect, test } from '@playwright/test';
import { installDesktopRailRuntime, mountDesktopVault, readDesktopFile } from '../desktop-rail-arrival-harness';
import { storefrontSampleFiles } from '../map/storefront-sample-files';

/** Another tool's server beside this folder's entry, which somebody edited by hand. */
const BY_HAND = `{ "mcpServers": {
  "other": { "command": "x" },
  "ontology-atlas": { "command": "/opt/tools/ontology-atlas-mcp", "args": [], "timeout": 30000, "env": { "OATLAS_VAULT": ".", "TOKEN": "s3cret" } }
} }
`;
const WITHOUT = `{ "mcpServers": {
  "other": { "command": "x" }
} }
`;

test('Disconnect shows the entry on disk, takes out only it at once, and Undo puts every byte back', async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await installDesktopRailRuntime(page, { ...storefrontSampleFiles(), '.mcp.json': BY_HAND }, undefined, { replaceFixture: true, writable: true });
  await mountDesktopVault(page);
  await page.goto('/en/agents/?tab=mcp&guides=off');
  await page.getByTestId('agents-row-claude-code').click();

  const entry = page.getByTestId('agents-mcp-entry');
  await expect(entry).toContainText('/opt/tools/ontology-atlas-mcp');
  await expect(entry).toContainText('TOKEN');
  await expect(entry, 'no value of env is shown').not.toContainText('s3cret');
  await expect(page.getByTestId('agents-mcp-entry-note')).toContainText('edited by hand');

  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).waitFor({ timeout: 1_400 });
  expect(await readDesktopFile(page, '.mcp.json')).toBe(WITHOUT);
  await expect(entry, 'the one member to add among the other servers').not.toContainText('mcpServers');

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => readDesktopFile(page, '.mcp.json')).toBe(BY_HAND);
  await expect(page.getByRole('button', { name: 'Disconnect', exact: true })).toBeVisible();
});
