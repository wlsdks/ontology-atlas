import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { expect, it, vi } from 'vitest';

import { useLineDrag } from './use-line-drag';

const KEYS = ['front', 'shop', 'blog'];
const ROW_PX = 40;

function Rows({ onArrange }: { onArrange: (keys: readonly string[], moved: string) => void }) {
  const nodes = useRef(new Map<string, HTMLElement>());
  const { handlersOf } = useLineDrag({ axis: 'y', keys: KEYS, nodes, gapPx: 0, onArrange });
  return KEYS.map((key, at) => (
    <div
      key={key}
      data-testid={key}
      ref={(node) => {
        if (!node) return;
        node.getBoundingClientRect = () => new DOMRect(0, at * ROW_PX, 100, ROW_PX);
        node.setPointerCapture = () => {};
        nodes.current.set(key, node);
      }}
      {...handlersOf(key)}
    />
  ));
}

const told = (type: string, clientY: number, buttons = 1) => new MouseEvent(type, { bubbles: true, clientY, buttons });

it('puts a row where a fast hand let it go, also when its moves were not drawn yet', () => {
  const onArrange = vi.fn();
  render(<Rows onArrange={onArrange} />);
  const blog = screen.getByTestId('blog');
  act(() => {
    blog.dispatchEvent(told('pointerdown', 100));
    blog.dispatchEvent(told('pointermove', 60));
    blog.dispatchEvent(told('pointermove', 10));
    blog.dispatchEvent(told('pointerup', 10, 0));
  });
  expect(onArrange).toHaveBeenCalledExactlyOnceWith(['blog', 'front', 'shop'], 'blog');
});
