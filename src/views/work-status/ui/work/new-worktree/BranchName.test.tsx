import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { BranchName } from './BranchName';

afterEach(cleanup);

const draw = (name: string, found?: string) => {
  const { container } = render(<BranchName name={name} found={found} />);
  const parts = [...container.querySelector('[title]')!.children].map(({ textContent }) => textContent);
  return { parts, marked: [...container.querySelectorAll('mark')].map(({ textContent }) => textContent).join('') };
};

it('keeps the end of a long name, whether or not something in it is marked', () => {
  const name = 'feat/keep-the-branches-beside-the-changes-again';
  expect(draw(name).parts).toEqual(['feat/keep-the-branches-beside-the', '-changes-again']);
  expect(draw(name, 'branch')).toEqual({ parts: ['feat/keep-the-branches-beside-the', '-changes-again'], marked: 'branch' });
  expect(draw(name, 'THE-CHANGES').marked, 'also where the found text lies over the cut').toBe('the-changes');
});

it('writes a short name whole, and cuts a word that is too long to keep', () => {
  expect(draw('docs/readme').parts).toEqual(['docs/readme']);
  expect(draw('fix/averyveryverylongwordwithoutend').parts).toEqual(['fix/averyveryverylongwordwi', 'thoutend']);
});
