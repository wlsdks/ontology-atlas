import { useLayoutEffect, useState, type CSSProperties } from 'react';

export type ScrollEdges = 'top' | 'bottom' | 'both' | null;

/** Scrollers paint no bar on macOS, so a fade, `fade` tall, says which edge hides more. */
export function scrollEdgeMask(edges: ScrollEdges, fade: string = 'var(--tabbar-edge-fade)'): CSSProperties | undefined {
  const mask =
    edges === 'both' ? `linear-gradient(to bottom, transparent 0, black ${fade}, black calc(100% - ${fade}), transparent 100%)`
    : edges === 'bottom' ? `linear-gradient(to bottom, black calc(100% - ${fade}), transparent 100%)`
    : edges === 'top' ? `linear-gradient(to bottom, transparent 0, black ${fade})`
    : null;
  return mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined;
}

/**
 * Which edges of `ref` hide content, rechecked on scroll and when it or a child resizes. `capped` is a list in
 * it that is never drawn taller than it, so its entries tell of a change and its own box does not.
 */
export function useScrollEdges(ref: { current: HTMLElement | null }, capped?: { current: HTMLElement | null }): ScrollEdges {
  const [edges, setEdges] = useState<ScrollEdges>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const check = () => {
      const top = element.scrollTop > 1;
      const bottom = element.scrollTop + element.clientHeight < element.scrollHeight - 1;
      setEdges(top && bottom ? 'both' : top ? 'top' : bottom ? 'bottom' : null);
    };
    const resize = new ResizeObserver(check);
    const observeChildrenOf = (parent: Element) => {
      mutation.observe(parent, { childList: true });
      for (const child of parent.children) {
        // `display: contents` has no box of its own: what it holds are the boxes here.
        if (child.classList.contains('contents')) observeChildrenOf(child);
        else resize.observe(child);
      }
    };
    const observeChildren = () => {
      resize.disconnect();
      resize.observe(element);
      observeChildrenOf(element);
      if (capped?.current) observeChildrenOf(capped.current);
      check();
    };
    const mutation = new MutationObserver(observeChildren);
    element.addEventListener('scroll', check, { passive: true });
    observeChildren();
    return () => {
      element.removeEventListener('scroll', check);
      resize.disconnect();
      mutation.disconnect();
    };
  }, [ref, capped]);
  return edges;
}
