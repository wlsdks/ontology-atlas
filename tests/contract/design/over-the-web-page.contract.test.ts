import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

/**
 * A web page in Work is a native view over Atlas's own, so what Atlas draws there is seen only through a hole, and
 * `seat-cover.ts` cuts one for each surface with a mark. A surface over the window has a mark, or a reason here.
 */
const SRC = path.resolve(import.meta.dirname, '../../../src');
const MARK = /transientSurface\(|data-transient-surface|aria-modal|role="(?:alert|alertdialog|tooltip)"|app-update-card|data-over-page/;
/** A panel beside the camera of the map stands on the map alone. */
const ON_THE_MAP = /data-topology-camera-obstacle="side-panel"/;
const FIXED = /["'`\s]fixed\s(?=[^\n]*\b(?:z-|inset-))/;
const NEVER_OVER_IT: Readonly<Record<string, string>> = {
  'app/providers/ColdStartCover.tsx': 'leaves before a page can be opened',
  'app/providers/MapNavigationOverlay.tsx': 'stands on the map',
  'features/moru/ui/MoruFadesOut.tsx': 'the last 120 ms of Moru',
  'features/moru/ui/MoruFlightLayer.tsx': 'is as large as the window and draws one small flight',
  'features/moru/ui/MoruSeated.tsx': 'stands in the head of the panel beside the page',
  'shared/ui/layout/title-bar-drag-strip.tsx': 'is the title bar',
  'views/docs-vault/ui/DocsVaultPage.tsx': 'stands on Documents',
  'views/docs-vault/ui/DocsVaultSidebar.tsx': 'stands on Documents',
  'widgets/git-repository/ui/acts/merge/MergeDrag.tsx': 'stands on Git',
};

const code = (file: string) => readFileSync(path.join(SRC, file), 'utf8').replace(/\/\*[^]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const unmarked = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.tsx') && !file.includes('.test.'))
  .map((file) => file.split(path.sep).join('/'))
  .filter((file) => FIXED.test(code(file)) && !MARK.test(code(file)) && !ON_THE_MAP.test(code(file)));

it('cuts what stands over the window out of a web page, or says why it never meets one', () => {
  expect(unmarked.filter((file) => !(file in NEVER_OVER_IT)), 'give it data-over-page, or a reason').toEqual([]);
  expect(Object.keys(NEVER_OVER_IT).filter((file) => !unmarked.includes(file)), 'a reason that nothing needs').toEqual([]);
});
