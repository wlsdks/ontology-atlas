import { describe, expect, it } from 'vitest';

import { changeWithoutLines, patchLines, previewLines, shownCount } from './patch-lines';

const PATCH = `diff --git a/x.sql b/x.sql
--- a/x.sql
+++ b/x.sql
@@ -1,2 +1,2 @@
 keep
--- a comment that was removed
+++ added
@@ -9 +9,0 @@ context
-last
\\ No newline at end of file
`;

it('tells the lines of a patch without its headers, a change that looks like a header among them', () => {
  expect(patchLines(PATCH)).toEqual([
    { kind: 'same', text: 'keep', number: 1 },
    { kind: 'removed', text: '-- a comment that was removed', number: 2 },
    { kind: 'added', text: '++ added', number: 2 },
    { kind: 'gap', text: 'context' },
    { kind: 'removed', text: 'last', number: 9 },
  ]);
});

const part = (above: string, ...lines: string[]) => [`@@ -1,9 +1,9 @@ ${above}`, ...lines].join('\n');
const FILL = Array.from({ length: 20 }, (_, at) => ` filler ${at}`);
const firstShown = (patch: string) => previewLines(patch, 6).map(({ kind, text }) => (kind === 'gap' ? '···' : text)).slice(0, 4);

describe('what a closed file shows of its change', () => {
  it('starts two lines above the first change outside the imports, and says lines were left out', () => {
    const patch = [part('', " import { a } from 'a';", "-import { b } from 'b';", "+import { b, c } from 'b';", ' ', ' const x = 1;'), part('function run() {', '   one();', '   two();', '   three();', '-  four();', '+  five();', ...FILL)].join('\n');
    expect(firstShown(patch)).toEqual(['···', '  two();', '  three();', '  four();']);
    expect(shownCount(previewLines(patch, 6))).toBe(6);
  });

  it.each([
    ['a list of names over several lines', '', [' import {', '   a,', '+  b,', " } from 'x';"]],
    ['a list that opened above the part', 'import {', ['   a,', '+  b,', " } from 'x';"]],
    ['a Rust list that opened above the part', 'use super::{', ['     Budget, Count,', '+    Halt,', ' };']],
    ['a Python list', '', ['+from shop import (', '+    pay,', '+)']],
    ['a Go list', 'import (', [' \t"fmt"', '+\t"os"', ' )']],
    ['a C include', '', ['+#include <stdio.h>']],
    ['a package line', '', ['-package v1', '+package api']],
  ])('passes over %s', (_, above, imports) => {
    expect(firstShown([part(above, ...imports, ' ', '+changed();', ...FILL)].join('\n'))).toContain('changed();');
    expect(previewLines(part(above, ...imports, ' ', ' kept();', '+changed();', ...FILL), 6).filter(({ kind }) => kind === 'added' || kind === 'removed').map(({ text }) => text)).toEqual(['changed();']);
  });

  it('takes what a file offers, and a call that loads a module, for more than an import', () => {
    for (const line of ["+export { pay } from './pay';", '+pub use pay::Pay;', "+import('./pay').then(run);"]) {
      const patch = part('', "+import { a } from 'a';", ' ', ' ', line, ...FILL);
      expect(firstShown(patch)).toContain(line.slice(1));
      expect(firstShown(patch)).not.toContain("import { a } from 'a';");
    }
  });

  it('shows the imports from their start when nothing else changed, and a short change whole', () => {
    expect(firstShown(part('', "+import { a } from 'a';", ...FILL))[0]).toBe("import { a } from 'a';");
    const short = part('', "+import { a } from 'a';", '+run(a);');
    expect(previewLines(short, 6)).toEqual(patchLines(short));
  });
});

it('ends a preview before a change it would show only the removed half of', () => {
  const texts = (patch: string, most: number) => previewLines(patch, most).map(({ kind, text }) => `${kind} ${text}`);
  const patch = part('', '-old();', '+new();', ' kept();', '-first();', '-second();', '+both();', ' end();');
  expect(texts(patch, 4)).toEqual(['removed old();', 'added new();']);
  expect(texts(patch, 5)).toEqual(['removed old();', 'added new();']);
  expect(texts(patch, 6)).toHaveLength(6);
  // So little stood before it that cutting there would leave a preview of almost nothing.
  const long = part('', '-one();', '+two();', ...Array.from({ length: 12 }, (_, at) => `-gone${at}();`), '+new();');
  expect(texts(long, 9)).toHaveLength(9);
  expect(texts(part('', '-a();', '-b();', '-c();', '+d();'), 2)).toEqual(['removed a();', 'removed b();']);
});

it('tells a new empty file from one that was only renamed or given other permissions', () => {
  expect(changeWithoutLines('diff --git a/a.ts b/a.ts\nnew file mode 100644\nindex 0000000..e69de29\n')).toBe('added');
  expect(changeWithoutLines('diff --git a/a.ts b/a.ts\ndeleted file mode 100644\n')).toBe('removed');
  expect(changeWithoutLines('diff --git a/a.ts b/a.ts\nold mode 100644\nnew mode 100755\n')).toBe('other');
});
