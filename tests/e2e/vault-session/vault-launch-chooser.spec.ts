import { expect, test, type Page } from '@playwright/test';

import {
  chooseDesktopFolder,
  installDesktopRailRuntime,
  seedKnownDesktopFolders,
} from '../desktop-rail-arrival-harness';

/**
 * Relaunching with more than one folder asks which one, and the folder chip names the current folder.
 * The launch rule spans cold restore, source landing, welcome gate and folder chip; only a real
 * reload proves they agree.
 */

const VAULT_SEED = {
  'project.md': [
    '---',
    'kind: project',
    'title: Launch Choice',
    '---',
    '',
    'A folder used to prove the launch chooser.',
  ].join('\n'),
  'domains/reading.md': ['---', 'kind: domain', 'title: Reading', '---', '', 'A domain.'].join(
    '\n',
  ),
  'notes.md': ['---', 'title: Loose note', '---', '', 'Not a concept.'].join('\n'),
};

/**
 * Waits for an entering `Surface` to finish its entrance before it is photographed.
 *
 * `toBeVisible` is true the instant the element has a box, and a `Surface` enters from
 * `opacity: 0` over about 150ms - so a screenshot taken on visibility alone catches the
 * popover at opacity 0 and reads as a rendering defect (it did: the first capture looked
 * like the map's INDEX panel was painting over it). Measured samples: 0, 0.70, 0.98, 1.
 */
async function settled(page: import('@playwright/test').Page, testId: string) {
  await expect
    .poll(
      () =>
        page.evaluate((id) => {
          const el = document.querySelector(`[data-testid="${id}"]`);
          return el ? Number(getComputedStyle(el).opacity) : 0;
        }, testId),
      { timeout: 10_000 },
    )
    .toBe(1);
}

/**
 * Strongest chroma (saturation x value, alpha composited over the canvas) in a subtree, across
 * border, background and glyph colour. Computed in the page: pixel arrays over CDP cost seconds,
 * computed styles milliseconds.
 */
async function strongestChroma(page: import('@playwright/test').Page, selector: string) {
  return page.evaluate((sel) => {
    const parse = (value: string | null) => {
      const match = /rgba?\(([^)]+)\)/.exec(value ?? '');
      if (!match) return null;
      const parts = match[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    };
    const canvas = parse(
      getComputedStyle(document.documentElement).getPropertyValue('--color-canvas'),
    ) ?? { r: 8, g: 9, b: 11, a: 1 };
    const score = (colour: { r: number; g: number; b: number; a: number }) => {
      const r = (colour.r * colour.a + canvas.r * (1 - colour.a)) / 255;
      const g = (colour.g * colour.a + canvas.g * (1 - colour.a)) / 255;
      const b = (colour.b * colour.a + canvas.b * (1 - colour.a)) / 255;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      return max === 0 ? 0 : ((max - min) / max) * max;
    };
    let best = 0;
    const roots = Array.from(document.querySelectorAll(sel));
    for (const root of roots) {
      for (const el of [root, ...Array.from(root.querySelectorAll('*'))]) {
        const rect = el.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) continue;
        const style = getComputedStyle(el);
        const candidates = [
          parseFloat(style.borderTopWidth) > 0 ? parse(style.borderTopColor) : null,
          parse(style.backgroundColor),
          el.tagName.toLowerCase() === 'svg' ? parse(style.color) : null,
        ];
        for (const colour of candidates) {
          if (!colour || colour.a <= 0.02) continue;
          best = Math.max(best, score(colour));
        }
      }
    }
    // The subject count travels with the score: a selector that matches nothing scores 0,
    // and 0 passes every "quieter than the list" comparison without measuring anything.
    return { score: Number(best.toFixed(3)), subjects: roots.length };
  }, selector);
}

const FIRST_FOLDER = '/Users/probe/launch-choice-a';
const SECOND_FOLDER = '/Users/probe/launch-choice-b';

/** Opens one folder through the native picker, from the first-run screen. */
async function pickFolderFromFirstRun(page: Page) {
  await page.goto('/en/?e2e=1&guides=off', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('first-run-open').click();
  await switchSettled(page);
}

/**
 * The folder chip stays visible while the next folder opens (disabled, `data-busy`), so wait for the
 * busy state to come and go.
 */
async function switchSettled(page: Page) {
  const tile = page.getByTestId('vault-switch-chip');
  await expect(tile).toHaveAttribute('data-busy', 'true', { timeout: 5_000 }).catch(() => undefined);
  await expect(tile).toBeVisible({ timeout: 60_000 });
  await expect(tile).not.toHaveAttribute('data-busy', 'true', { timeout: 60_000 });
}

test.describe('the launch asks which folder when it knows more than one', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 945 });
    await installDesktopRailRuntime(page, {}, undefined, {
      replaceFixture: true,
      folders: { [FIRST_FOLDER]: VAULT_SEED, [SECOND_FOLDER]: VAULT_SEED },
      vaultPick: FIRST_FOLDER,
    });
  });

  test('one folder resumes, two folders stop at a chooser whose rows carry facts', async ({
    page,
  }) => {
    test.setTimeout(240_000);

    // ── First folder. The folder chip appearing is itself the proof that the open folder's
    // identity is now on screen, because the chip renders only while a vault is loaded.
    await pickFolderFromFirstRun(page);
    const firstName = await page.getByTestId('vault-switch-chip').innerText();
    expect(firstName.trim().length).toBeGreaterThan(0);

    // ── With one folder known, a reload must NOT ask. A chooser here would be a toll on
    // every launch for a screen with one button.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('vault-switch-chip')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('recent-vault-list')).toHaveCount(0);

    // ── Second folder, opened through the folder switcher — the way out that did not exist.
    await page.getByTestId('vault-switch-chip').click();
    await expect(page.getByTestId('vault-switch-popover')).toBeVisible();
    await settled(page, 'vault-switch-popover');
    await chooseDesktopFolder(page, SECOND_FOLDER);
    await page.getByTestId('vault-switch-pick-other').click();
    await switchSettled(page);
    await expect
      .poll(async () => (await page.getByTestId('vault-switch-chip').innerText()).trim(), {
        timeout: 60_000,
      })
      .not.toBe(firstName.trim());

    // Two folders are known, so the launch must ask: `RootEntryPage` renders `FirstRunPage` while no vault is loaded.
    await page.goto('/en/?e2e=1&guides=off', { waitUntil: 'domcontentloaded' });
    const list = page.getByTestId('recent-vault-list');
    await expect(list).toBeVisible({ timeout: 60_000 });
    const rows = page.getByTestId('recent-vault-row');
    await expect(rows).toHaveCount(2, { timeout: 30_000 });
    // Nothing was loaded behind the chooser: no chrome has a folder to name yet.
    await expect(page.getByTestId('vault-switch-chip')).toHaveCount(0);

    // ── Rows state facts, not bare names. Two of three documents are concepts
    // (`project.md`, `domains/reading.md`); `notes.md` carries no kind.
    const listText = await list.innerText();
    expect(listText).toMatch(/just now/);
    // The concept count stands in its column with its unit; the row's name for a screen reader says both counts.
    expect(await rows.getByTestId('recent-vault-count').allTextContents()).toContain('2concepts');
    const labels = await page.getByTestId('recent-vault-open').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label') ?? ''));
    expect(labels.join('\n')).toMatch(/3 documents · 2 concepts/);
    // Exactly one row is marked as where the last session was.
    await expect(page.locator('[data-testid="recent-vault-row"][data-current="true"]')).toHaveCount(
      1,
    );

    // ── The list is what the screen points at: no command beside it out-colours it. Chrome is
    // achromatic (2026-11-14), so the list needs no hue of its own. See `strongestChroma` for why
    // this is measured across every colour channel instead of read off a class name.
    const appList = await strongestChroma(page, '[data-testid="recent-vault-list"]');
    const appDoors = await strongestChroma(
      page,
      '[data-testid="first-run-open"], [data-testid="first-run-create"], [data-testid="first-run-just-start"]',
    );
    expect(appDoors.subjects, 'no door card was measured on the launch chooser').toBeGreaterThan(0);
    expect(
      appDoors.score,
      `a door card out-coloured the folder list on the app's launch screen (door ${appDoors.score} > list ${appList.score})`,
    ).toBeLessThanOrEqual(appList.score);

    // ── The map's Documents view, reached with no folder open, offers the same chooser:
    // the folder facts must not depend on how you arrived.
    await page.goto('/en/docs/?source=local&e2e=1&guides=off', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('recent-vault-list')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('recent-vault-row')).toHaveCount(2, { timeout: 30_000 });

    // ── Choosing the folder that was not current opens it, and the folder chip names it.
    const otherRow = page
      .locator('[data-testid="recent-vault-row"][data-current="false"]')
      .first();
    const otherLabel = (await otherRow.getByTestId('recent-vault-name').innerText()).trim();
    await otherRow.getByTestId('recent-vault-open').click();
    // The opening pane's chip sits in a title bar and leaves with the pane; the map draws its own in its command bar.
    const mapChip = page.locator('[data-testid="vault-switch-chip"][data-place="segment"]');
    await expect(mapChip).toBeVisible({ timeout: 60_000 });
    /*
     * The chip label keeps both ends of the name around an ellipsis: the head names the folder
     * and the tail is where two folders that share a prefix differ.
     */
    const tileLabel = (await mapChip.innerText()).trim();
    const [head, tail = ''] = tileLabel.split('\u2026');
    expect(otherLabel.startsWith(head) && otherLabel.endsWith(tail)).toBe(true);
    // And the full name is still available to anyone who cannot read the truncation.
    expect(await mapChip.getAttribute('aria-label')).toContain(otherLabel);
    /*
     * **CSS must not truncate on top of the JS truncation.** At an earlier budget the label
     * overflowed its box and `truncate` added a second ellipsis at the other end, so
     * the screen showed `…9302420…` and the preserved tail was cut off again. Measuring
     * overflow keeps the character budget honest rather than guessed.
     */
    const labelFits = await mapChip
      .locator('[data-chip-label]')
      .evaluate((label) => ({ scrollWidth: label.scrollWidth, clientWidth: label.clientWidth }));
    expect(
      labelFits.scrollWidth,
      `folder chip label overflows its box (${labelFits.scrollWidth} > ${labelFits.clientWidth}), so CSS adds a second ellipsis`,
    ).toBeLessThanOrEqual(labelFits.clientWidth);
  });

  test('the question of a removal covers no folder, and its button stays under the pointer', async ({ page }) => {
    test.setTimeout(240_000);
    await installDesktopRailRuntime(page, {}, undefined, {
      replaceFixture: true,
      folders: { [FIRST_FOLDER]: VAULT_SEED, [SECOND_FOLDER]: VAULT_SEED },
      removalTakes: { [SECOND_FOLDER]: { maps: ['/work/shop/docs/ontology'], codeFolders: ['/work/shop-code'] } },
    });
    await seedKnownDesktopFolders(page, [
      { path: FIRST_FOLDER, hoursAgo: 1 },
      { path: SECOND_FOLDER, hoursAgo: 2 },
    ]);
    await page.goto('/en/?e2e=1&guides=off', { waitUntil: 'domcontentloaded' });
    const row = page.getByTestId('recent-vault-row').filter({ hasText: SECOND_FOLDER.split('/').pop() });
    await expect(row).toBeVisible({ timeout: 60_000 });
    await row.hover();
    const forget = row.getByTestId('recent-vault-forget');
    const before = await forget.boundingBox();
    await forget.click();
    const question = row.getByTestId('recent-vault-forget-question');
    await expect(question).toContainText('shop/docs/ontology stays on the list');
    expect(await forget.boundingBox()).toEqual(before);

    const asked = (await question.boundingBox())!;
    for (const covered of await page.locator('[data-testid="recent-vault-open"], [data-testid="recent-vault-actions"]').all()) {
      const box = (await covered.boundingBox())!;
      expect(box.y + box.height <= asked.y || asked.y + asked.height <= box.y).toBe(true);
    }
  });

  test('a folder the system refuses to read says so before it is pressed', async ({ page }) => {
    test.setTimeout(240_000);
    await installDesktopRailRuntime(page, {}, undefined, {
      replaceFixture: true,
      folders: { [FIRST_FOLDER]: VAULT_SEED, [SECOND_FOLDER]: VAULT_SEED },
      ungrantedFolders: [SECOND_FOLDER],
    });
    await seedKnownDesktopFolders(page, [
      { path: FIRST_FOLDER, hoursAgo: 1 },
      { path: SECOND_FOLDER, hoursAgo: 2 },
    ]);

    /*
     * The folder is still on disk but the system will not read it, so `vault_path_exists` rejects with
     * a permission error rather than a missing-folder one: the row is drawn, not hidden as gone, and
     * it carries a notice instead of a promise that it will open.
     */
    await page.goto('/en/?e2e=1&guides=off', { waitUntil: 'domcontentloaded' });
    const list = page.getByTestId('recent-vault-list');
    await expect(list).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('recent-vault-row')).toHaveCount(2);

    // Only the refused folder's own row carries the notice. The app keeps that row openable (`canOpenReachability`
    // admits `unknown`, so a press can ask for the grant again), unlike a browser's `blocked` row, which was not.
    const refused = page.getByTestId('recent-vault-row').filter({ hasText: SECOND_FOLDER.split('/').pop() });
    await expect(refused).toHaveCount(1);
    await expect(refused.getByTestId('recent-vault-state-mark')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('recent-vault-state-mark')).toHaveCount(1);
    await expect(refused.getByTestId('recent-vault-count')).toHaveText('—');
    await expect(refused.getByTestId('recent-vault-open')).toHaveCount(1);
    await expect(page.getByTestId('recent-vault-row').filter({ hasText: FIRST_FOLDER.split('/').pop() }).getByTestId('recent-vault-state-mark')).toHaveCount(0);
    // The mark is the row's only sign: no warning line, so the row keeps a ready row's height.
    const heights = await page.getByTestId('recent-vault-open').evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
    expect(new Set(heights).size).toBe(1);
    // Pointed at, the stage says why in place of a map.
    await refused.getByTestId('recent-vault-open').hover();
    await expect(page.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'unreached');
    await expect(page.getByTestId('recent-vault-missing-group')).toHaveCount(0);
    // The action that is actually available on a folder that will not open.
    await expect(refused.getByTestId('recent-vault-forget')).toBeVisible();
  });
});
