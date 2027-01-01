import { act, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DocsVaultTabStrip } from './DocsVaultTabStrip';

afterEach(() => vi.unstubAllGlobals());

it('shows the whole open tab once the strip has its last width, not only as the tab opens', () => {
  const watched: { resized: () => void; elements: Element[] }[] = [];
  vi.stubGlobal('ResizeObserver', class {
    private readonly entry: (typeof watched)[number];
    constructor(resized: () => void) { watched.push(this.entry = { resized, elements: [] }); }
    observe(element: Element) { this.entry.elements.push(element); }
    disconnect() { this.entry.elements = []; }
  });
  const scrollTo = vi.fn();
  let width = 400;
  const t = ((key: string) => key) as never;
  const strip = (tabs: string[]) => (
    <DocsVaultTabStrip tabs={tabs.map((slug) => ({ slug, title: slug }) as never)} kindOf={() => null} activeSlug={tabs.at(-1)!} onActivate={() => {}} onClose={() => {}} t={t} />
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return (this.tagName === 'NAV' ? { left: 0, width } : { left: 270, width: 125 }) as DOMRect;
  });
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  Element.prototype.scrollTo = scrollTo as never;
  const { container } = render(strip(['a', 'b']));
  expect(scrollTo).not.toHaveBeenCalled();
  width = 300;
  const nav = container.querySelector('nav')!;
  act(() => watched.filter(({ elements }) => elements.includes(nav)).forEach(({ resized }) => resized()));
  expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ left: 95 }));
});
