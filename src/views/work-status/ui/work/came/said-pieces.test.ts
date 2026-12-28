import { expect, it } from 'vitest';

import { blocksOfWords, listedPathOf, markedParts, paragraphsOf, piecesOf, piecesOfWords } from './said-pieces';

it('finds each name where the line has it, with the line behind it, and changes no other letter', () => {
  const text = 'See `./src/app.ts:12`, `pnpm test`, [[domains/cart|the cart]] and [a link](https://example.com).';
  expect(piecesOf(text, [{ kind: 'file', path: 'src/app.ts' }, { kind: 'concept', concept: 'domains/cart' }])).toEqual([
    { kind: 'text', text: 'See ' },
    { kind: 'file', path: 'src/app.ts', place: ':12' },
    { kind: 'text', text: ', `pnpm test`, ' },
    { kind: 'concept', concept: 'domains/cart' },
    { kind: 'text', text: ' and [a link](https://example.com).' },
  ]);
});

it('takes a shorter name for a listed file only where one path ends in it', () => {
  const listed = ['src/total.mjs', 'src/a/index.ts', 'src/b/index.ts'];
  expect(listedPathOf('src/total.mjs', listed)).toBe('src/total.mjs');
  expect(listedPathOf('total.mjs', listed)).toBe('src/total.mjs');
  expect(listedPathOf('index.ts', listed)).toBeNull();
  expect(listedPathOf('otal.mjs', listed)).toBeNull();
});

it('tells only a changed file apart in plain words', () => {
  expect(piecesOfWords('`total.mjs` has it, `history.tsx` not.', ['src/total.mjs'])).toEqual([{ kind: 'file', path: 'total.mjs', place: '' }, { kind: 'text', text: ' has it, `history.tsx` not.' }]);
});

it('parts plain words at their empty lines alone', () => {
  expect(paragraphsOf('one\ntwo\n\n \nthree\n')).toEqual(['one\ntwo', 'three\n']);
});

it('tells fenced code from the words around it, and a heading as a strong line', () => {
  expect(blocksOfWords('## Done\n\n- **What**: one\n\n```js\nconst a = 1;\n\nconst b = 2;\n```\n\nEnd.')).toEqual([
    { kind: 'words', text: '**Done**' },
    { kind: 'words', text: '- **What**: one' },
    { kind: 'code', text: 'const a = 1;\n\nconst b = 2;' },
    { kind: 'words', text: 'End.' },
  ]);
  expect(blocksOfWords('Cut:\n```\nhalf a line')).toEqual([{ kind: 'words', text: 'Cut:' }, { kind: 'code', text: 'half a line' }]);
});

it('takes the signs off strong words and code, and leaves the stars of a path and of a sum', () => {
  expect(markedParts('**무엇**은 `a.b` 이고')).toEqual([{ kind: 'strong', text: '무엇' }, { kind: 'plain', text: '은 ' }, { kind: 'code', text: 'a.b' }, { kind: 'plain', text: ' 이고' }]);
  for (const text of ['src/**/a and lib/**/b', '2 ** 3 ** 4', 'a **b']) expect(markedParts(text)).toEqual([{ kind: 'plain', text }]);
});
