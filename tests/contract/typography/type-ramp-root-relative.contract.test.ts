import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { locateGlobalCssLine, readGlobalCss } from '../../../scripts/lib/design/global-css.mjs';

/**
 * Every step of the type ramp must follow the root font size, because browser text-only zoom changes
 * only the root. A `px` ramp is immune to it. The unit leaves no value to see, so this reads the
 * declaration.
 */
const ROOT = process.cwd();
const CSS = readGlobalCss();

/** Every `.ts`/`.tsx` under `src/` and `app/` — the two directories the ramp lint covers. */
function sourceFiles(): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (entry === 'node_modules' || entry === 'data') continue;
        walk(full);
      } else if (/\.tsx?$/.test(entry)) {
        found.push(full);
      }
    }
  };
  for (const dir of ['src', 'app']) walk(path.join(ROOT, dir));
  return found;
}

/** Comments are blanked so a px value quoted in prose cannot read as a declaration. */
const blankComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '));
const CODE = blankComments(CSS);

interface Declaration {
  readonly name: string;
  readonly value: string;
  readonly line: number;
}

function declarations(prefix: 'text' | 'leading', css: string = CSS): Declaration[] {
  const code = blankComments(css);
  const found: Declaration[] = [];
  // ⚠️ `(?:^|[{;])` rather than `^`: a one-line scoped override — `[data-dense] { --text-body:
  // 12px; }` — puts the declaration after a brace on the same line, and an anchor that only
  // knows the line start walks straight past it. Nothing formats `app/globals.css` (no
  // prettier or stylelint in `package.json`), so that spelling is a live possibility rather
  // than a hypothetical. A self-probe below plants exactly that line.
  const pattern = new RegExp(`(?:^|[{;])[ \\t]*(--${prefix}-[a-z0-9-]+)\\s*:\\s*([^;{}]+);`, 'gm');
  for (const match of code.matchAll(pattern)) {
    // The `--text-<step>--line-height` companions are pointers at a `--leading-*` step, not
    // sizes of their own; the step they point at is checked on its own row.
    if (match[1].endsWith('--line-height')) continue;
    found.push({
      name: match[1],
      value: match[2].trim(),
      line: code.slice(0, match.index).split('\n').length,
    });
  }
  return found;
}

/**
 * The steps that are deliberately **not** root-relative, each with the reason written beside
 * the token in `app/globals.css`. A new name may only be added here with that reason and a
 * `docs/DECISIONS.md` record — the list is short on purpose.
 */
const NOT_ROOT_RELATIVE = new Map<string, string>([
  ['--text-site-claim', 'fluid between two rem bounds; browser text zoom moves both'],
  ['--text-site-heading', 'fluid between two rem bounds; browser text zoom moves both'],
  ['--leading-site-claim', 'a ratio, because its size is fluid'],
  ['--leading-site-heading', 'a ratio, because its size is fluid'],
  ['--leading-display-tight', 'a ratio — it already follows the size it is applied to'],
  ['--leading-prose', 'a ratio — it already follows the size it is applied to'],
]);

describe('the type ramp follows the root font size', () => {
  it('the detector really reads the ramp, so an empty scan is a defect rather than a pass', () => {
    // If the path or the pattern drifts, every assertion below goes green over an empty set.
    expect(declarations('text').length).toBeGreaterThanOrEqual(9);
    expect(declarations('leading').length).toBeGreaterThanOrEqual(10);
  });

  it.each(['text', 'leading'] as const)(
    'every step of --%s-* is rem, since browser text zoom does not reach px',
    (prefix) => {
      const offenders = declarations(prefix)
        .filter((entry) => !NOT_ROOT_RELATIVE.has(entry.name))
        .filter((entry) => !/^[0-9.]+rem$/.test(entry.value))
        .map((entry) => {
          const at = locateGlobalCssLine(entry.line);
          return `  ${at.file}:${at.line}  ${entry.name}: ${entry.value}`;
        });

      expect(
        offenders,
        'A ramp step is not relative to the root. Written in px, the browser setting that enlarges\n' +
          'text only never reaches this step (2026-09-11 U2 carry-forward: at 200% the\n' +
          'screen was identical pixel for pixel). Divide by the 16px root and write rem:\n' +
          '9.5px is 0.59375rem. If a step must stand outside the ramp, register it with the reason\n' +
          'in NOT_ROOT_RELATIVE in this file and record it in docs/DECISIONS.md.\n' +
          'Violations:\n' +
          offenders.join('\n'),
      ).toEqual([]);
    },
  );

  it('the exception list holds only tokens that exist, since a dead exception is misinformation rather than a spec', () => {
    const names = new Set([
      ...declarations('text').map((entry) => entry.name),
      ...declarations('leading').map((entry) => entry.name),
    ]);
    const dead = [...NOT_ROOT_RELATIVE.keys()].filter((name) => !names.has(name));
    expect(dead, 'the exception list still holds a token that no longer exists').toEqual([]);
  });

  it('an exception does not quietly turn into rem, and if it changes it is a step rather than an exception', () => {
    // The other direction: if a documented exception becomes a plain `rem` value, its reason no longer
    // describes it and the entry must leave this list.
    const all = [...declarations('text'), ...declarations('leading')];
    const stale = all
      .filter((entry) => NOT_ROOT_RELATIVE.has(entry.name))
      .filter((entry) => /^[0-9.]+rem$/.test(entry.value))
      .map((entry) => `  ${entry.name}: ${entry.value}`);
    expect(stale, 'a step registered as an exception became plain rem; take it off the list').toEqual([]);
  });

  it('a one-line scope override is caught too, since a declaration after a brace is a declaration', () => {
    // Reported as absent, a ramp step comes back to `px` in the quietest way there is.
    const found = declarations('text', '[data-dense] { --text-body: 12px; }');
    expect(found).toEqual([{ name: '--text-body', value: '12px', line: 1 }]);
  });

  it('type size tokens outside the prefix follow the root too, since the prefix must not become the spec', () => {
    // `--text-*` is a naming convention, not the quantity: a size token under any other name consumed
    // through `text-[length:var(...)]` is still type. The detector reads consumers, not names.
    const sources = sourceFiles();
    expect(sources.length, 'the scan is empty; found no consumer in src/app').toBeGreaterThan(50);
    const consumed = new Set<string>();
    for (const file of sources) {
      const body = readFileSync(file, 'utf8');
      for (const match of body.matchAll(/text-\[length:var\((--[a-z0-9-]+)\)\]/g)) {
        consumed.add(match[1]);
      }
    }
    expect(consumed.size, 'consumer scan is 0, so the regex has drifted').toBeGreaterThan(0);

    const offenders: string[] = [];
    for (const name of [...consumed].sort()) {
      // A token that points at a ramp step inherits the ramp's unit by construction.
      const declaration = CODE.match(
        new RegExp(`(?:^|[{;])[ \\t]*${name}\\s*:\\s*([^;{}]+);`, 'm'),
      );
      if (!declaration) continue;
      const value = declaration[1].trim();
      if (/var\(--text-/.test(value)) continue;
      if (/^[0-9.]+rem$/.test(value)) continue;
      if (/^calc\(.*var\(--text-/.test(value)) continue;
      offenders.push(`  ${name}: ${value}`);
    }
    expect(
      offenders,
      'A size token consumed through `text-[length:var(…)]` does not follow the root.\n' +
        'The quantity sets the rule, not the prefix: write it in rem or point it at\n' +
        'a var(--text-*). Violations:\n' +
        offenders.join('\n'),
    ).toEqual([]);
  });

  it('the value read is a declaration rather than a comment, so px written in prose does not fool it', () => {
    const css = '/* once\n  --text-label: 9.5px; */\n:root {\n  --text-label: 0.6875rem;\n}';
    expect(declarations('text', css)).toEqual([{ name: '--text-label', value: '0.6875rem', line: 4 }]);
  });
});
