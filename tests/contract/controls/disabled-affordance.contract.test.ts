import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { repositoryFiles } from '../../helpers/repository-files';

import {
  CONTROL_DISABLED_CLASS,
  PRIMARY_DISABLED_CLASS,
  controlClass,
} from '@/shared/ui/control-class';
import { buttonVariants } from '@/shared/ui/controls/button';
import { cn } from '@/shared/lib/cn';

/**
 * If it cannot be pressed, it must not look pressable: a tooltip needs hovering, so a disabled chip
 * without `disabled:` handling leaves silence for someone pressing it. Lint cannot catch it, since
 * the question is whether handling exists at all.
 */

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

/** Every place a filled primary is drawn: a `Button` whose variant is or may be primary, or a class built as one. */
function primarySites(file: string): Array<{ at: string; code: string }> {
  const source = read(file);
  if (!/<Button\b|onAccent|buttonVariants\(/.test(source)) return [];
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const sites: Array<{ at: string; code: string }> = [];
  const visit = (node: ts.Node) => {
    const opening = ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node) ? node : null;
    const variant = opening?.attributes.properties.find(
      (one): one is ts.JsxAttribute => ts.isJsxAttribute(one) && one.name.getText(tree) === 'variant',
    );
    const code = opening || ts.isCallExpression(node) ? node.getText(tree) : '';
    const primary = opening?.tagName.getText(tree) === 'Button'
      ? variant === undefined || variant.getText(tree).includes('primary')
      : ts.isCallExpression(node) && (
        (node.expression.getText(tree) === 'controlClass' && code.includes('onAccent')) ||
        (node.expression.getText(tree) === 'buttonVariants' && (code.includes('primary') || !code.includes('variant'))));
    if (primary) sites.push({ at: `${file}:${tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1}`, code });
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return sites;
}

/**
 * The value authority is `CONTROL_DISABLED_CLASS` in `control-class.ts`. This asks where a file gets
 * its disabled handling (the constant or its own literal) and whether every path yields one value,
 * so moving to the constant does not break the gate.
 */
const DISABLED_STEP = (() => {
  const m = CONTROL_DISABLED_CLASS.match(/disabled:opacity-(\d+)/);
  if (!m) throw new Error('CONTROL_DISABLED_CLASS has no disabled dimming value');
  return m[1];
})();

/**
 * Pressable shared primitives. **Adding one means adding a row here** — this list is
 * the gate's range, and a missing primitive is the same as no gate.
 * `Chip`, `IconButton`, and `RowButton` receive theirs from the value layer
 * (`control-class.ts`), so what is registered is the file that emits the value.
 */
const PRESSABLE_PRIMITIVES = [
  'src/shared/ui/controls/button.tsx',
  'src/shared/ui/controls/chrome-chip.tsx',
  'src/shared/ui/controls/chrome-tile.tsx',
  'src/shared/ui/fields/select.tsx',
  'src/shared/ui/control-class.ts',
] as const;

/** The file that declares the constant names it too, so it is read for the literal it declares. */
const VALUE_LAYER = 'src/shared/ui/control-class.ts';

/** Composing the constant brings its three treatments at once: dimming, cursor and shadow. */
const composesConstant = (path: string, source: string) =>
  path !== VALUE_LAYER && source.includes('CONTROL_DISABLED_CLASS');

describe('disabled affordance — value layer', () => {

  it.each(PRESSABLE_PRIMITIVES)('%s — takes the disabled treatment from the value layer or its own literal', (path) => {
    const source = read(path);
    if (composesConstant(path, source)) return; // Receives the whole value-layer set
    expect(source, `${path}: no disabled dimming treatment`).toMatch(/disabled:opacity-/);
    expect(source, `${path}: no disabled cursor treatment`).toContain('disabled:cursor-not-allowed');
  });

  it('hover suppression has one home, the stylesheet, and no primitive resets it again', () => {
    // A reset has to name the resting fill, which a primitive cannot know once its caller gave one.
    // `tests/e2e/design-audits/disabled-hover.spec.ts` reads the rule as a browser draws it.
    expect(read('app/globals.css')).toMatch(/@custom-variant hover \{\s*@media \(hover: hover\) \{\s*&:hover:where\(:not\(:disabled\)\)/);
    expect(PRESSABLE_PRIMITIVES.filter((path) => read(path).includes('disabled:hover:'))).toEqual([]);
  });

  it('the disabled dimming value does not diverge per path', () => {
    // Drawing one state with two values is coincidence, not a system. The primary's own set is the
    // one exception and has its own block below.
    const values = new Set(
      PRESSABLE_PRIMITIVES.flatMap((p) =>
        [...read(p).replace(PRIMARY_DISABLED_CLASS, '').matchAll(/disabled:opacity-(\d+)/g)].map((m) => m[1])),
    );
    values.add(DISABLED_STEP);
    expect([...values], `the disabled opacity has several values: ${[...values].join(', ')}`).toEqual([DISABLED_STEP]);
  });

  it('the value the lint gate allows equals the value of the value layer', () => {
    // eslint's disabledAffordanceSelectors take the form "forbid anything but 55", so
    // the number 55 is written in the lint config too. When the value layer moves, this
    // turns red and forces both to move together. (This comparison was chosen over a
    // file exemption block: this config has three times suffered a block forgetting to
    // re-spread the selector array.)
    const eslintConfig = read('eslint.config.mjs');
    const gates = [...eslintConfig.matchAll(/disabled\):opacity-\(\?!(\d+)/g)].map((m) => m[1]);
    expect(gates.length, 'disabledAffordanceSelectors is missing from eslint.config.mjs').toBeGreaterThanOrEqual(2);
    expect(new Set(gates), 'the disabled dimming value lint allows differs from the value layer').toEqual(new Set([DISABLED_STEP]));
  });
});

/**
 * Ivory means "press me", so a primary that cannot be pressed gives up the ivory: dimmed to 55 it
 * was still the brightest shape on the screen, and the eye went to the one thing that does nothing.
 */
describe('disabled affordance: the filled primary', () => {
  const DIMMED = `disabled:opacity-${DISABLED_STEP}`;

  it('Button primary and the onAccent tone take the quiet plane, every other look keeps the dimming', () => {
    const quiet = PRIMARY_DISABLED_CLASS.split(' ');
    const primaries = [
      cn(buttonVariants({ variant: 'primary' })),
      ...(['chip', 'segment', 'icon', 'pill'] as const).map((shape) => controlClass({ shape, tone: 'onAccent' })),
    ];
    for (const classes of primaries) {
      expect(classes.split(' ')).toEqual(expect.arrayContaining(quiet));
      expect(classes.split(' ')).not.toContain(DIMMED);
    }
    const others = [
      ...(['outline', 'ghost', 'danger'] as const).map((variant) => cn(buttonVariants({ variant }))),
      controlClass({ tone: 'default' }),
    ];
    for (const classes of others) expect(classes.split(' ')).toContain(DIMMED);
  });

  it('no primary in the app is dimmed at its own call site', () => {
    const primaries = repositoryFiles('src').filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.')).flatMap(primarySites);
    expect(primaries.length, 'the scan found no primary button').toBeGreaterThan(50);
    const dimmed = primaries.filter(({ code }) => /disabled:opacity-/.test(code)).map(({ at }) => at);
    expect(dimmed, 'compose PRIMARY_DISABLED_CLASS (control-class.ts) instead of an opacity').toEqual([]);
  });
});
