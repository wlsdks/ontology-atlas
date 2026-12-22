import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { ChangedWords, type ChangedWordsSegment } from './changed-words';

const labels = { removed: '빠진 말', added: '들어온 말', kept: '그대로인 말' };
const segments: ChangedWordsSegment[] = [
  { kind: 'kept', text: '이 화면은 ' },
  { kind: 'removed', text: '목록' },
  { kind: 'added', text: '`strip.ts`' },
  { kind: 'kept', text: '를 읽는다' },
];

describe('ChangedWords', () => {
  it('marks what left with del and what came with ins', () => {
    const { container } = render(<ChangedWords segments={segments} labels={labels} />);
    expect(container.querySelector('del')).toHaveTextContent('빠진 말 목록');
    expect(container.querySelector('ins')).toHaveTextContent('들어온 말 strip.ts');
    expect(container.querySelector('ins code')).toHaveTextContent('strip.ts');
  });

  it('says where the change ends, but not before a passage that opens unchanged', () => {
    const { container } = render(<ChangedWords segments={segments} labels={labels} />);
    expect(container.textContent).toBe('이 화면은  빠진 말 목록  들어온 말 strip.ts 그대로인 말 를 읽는다');
  });

  it('says nothing before a lone full stop', () => {
    const { container } = render(
      <ChangedWords labels={labels} segments={[{ kind: 'kept', text: '카드에서 ' }, { kind: 'removed', text: '답한다' }, { kind: 'kept', text: '.' }]} />,
    );
    expect(container.textContent).toBe('카드에서  빠진 말 답한다.');
  });

  it('keeps the spoken words out of sight and out of a copy', () => {
    const { container } = render(<ChangedWords segments={segments} labels={labels} />);
    const heard = [...container.querySelectorAll('.sr-only')];
    expect(heard).toHaveLength(3);
    for (const word of heard) expect(word.className).toContain('select-none');
  });

  it('tells the two apart without colour', () => {
    const { container } = render(<ChangedWords segments={segments} labels={labels} />);
    expect(container.querySelector('del')!.className).toContain('line-through');
    expect(container.querySelector('del')!.className).not.toMatch(/(^|\s)bg-/);
    expect(container.querySelector('ins')!.className).toContain('box-decoration-clone');
    expect(container.querySelector('ins')!.className).toContain('no-underline');
  });

  it('puts a replaced passage on two lines', () => {
    const { container } = render(
      <ChangedWords labels={labels} segments={[{ kind: 'removed', text: '앞 문장.' }, { kind: 'added', text: '뒤 문장.' }]} />,
    );
    expect(container.querySelector('del + br + ins')).not.toBeNull();
  });
});
