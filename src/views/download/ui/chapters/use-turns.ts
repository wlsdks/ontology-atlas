import { useCallback, useEffect, useRef, useState } from 'react';
import { afterRest, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { CHAPTERS, happen, UNSEEN, whoseTurn, type ChapterId, type Scene, type SceneEvent, type Seen } from '../../lib/play/chapters';

type Scenes = Readonly<Record<ChapterId, Scene>>;
const ALL_UNSEEN = Object.fromEntries(CHAPTERS.map((id) => [id, UNSEEN])) as Scenes;
/** The page is still for so long before a scene begins. */
const STILL_MS = 160;

/** The site's page scrolls in a frame of its own, against which "near" is measured. */
function scrollerOf(element: Element): Element | null {
  for (let each = element.parentElement; each; each = each.parentElement) if (/auto|scroll/.test(getComputedStyle(each).overflowY)) return each;
  return null;
}

/** Which scenes are near enough to fetch, and whose turn it is to move: one at a time, the one in view. Only watches the scroll. */
export function useTurns(isStill: boolean) {
  const [scenes, setScenes] = useState(ALL_UNSEEN);
  const [near, setNear] = useState<ReadonlySet<ChapterId>>(() => new Set());
  const stages = useRef(new Map<ChapterId, HTMLElement>());
  const now = useRef<ChapterId | null>(null);
  const latest = useLatestRef({ scenes, isStill });

  const perform = useCallback((id: ChapterId, event: SceneEvent) => setScenes((all) => {
    const isPressed = event.kind === 'chosen' || event.kind === 'replay';
    if (isPressed) now.current = id;
    return Object.fromEntries(CHAPTERS.map((each) => [each, each === id ? happen(all[each], event) : isPressed ? happen(all[each], { kind: 'left' }) : all[each]])) as Scenes;
  }), []);

  useEffect(() => {
    const elements = [...stages.current];
    const idOf = (target: Element) => elements.find(([, element]) => element === target)![0];
    const shares = new Map<ChapterId, number>();
    const root = scrollerOf(elements[0]![1]);
    let cancel: CancelDelay = () => {};
    const choose = () => {
      const middle = innerHeight / 2;
      const seen = new Map<ChapterId, Seen>(elements.map(([id, element]) => {
        const { top, height } = element.getBoundingClientRect();
        return [id, { share: shares.get(id) ?? 0, fromMiddle: Math.abs(top + height / 2 - middle) }];
      }));
      const turn = whoseTurn(seen, now.current, now.current !== null && latest.current.scenes[now.current].is === 'plays');
      if (now.current && now.current !== turn) perform(now.current, { kind: 'left' });
      now.current = turn;
      if (turn && !latest.current.isStill) perform(turn, { kind: 'seen' });
    };
    const watchNear = (rootMargin: string) => {
      const watch = new IntersectionObserver((entries) => {
        const came = entries.filter(({ isIntersecting }) => isIntersecting).map(({ target }) => idOf(target));
        if (came.length) setNear((before) => new Set([...before, ...came]));
      }, { root, rootMargin });
      for (const [, element] of elements) watch.observe(element);
      return watch;
    };
    let close = watchNear('0px');
    // Who has not scrolled may never see a scene, so the first picture stays alone until then.
    const onFirstScroll = () => {
      close.disconnect();
      close = watchNear('70% 0px');
    };
    const scroller = root ?? document;
    scroller.addEventListener('scroll', onFirstScroll, { passive: true, once: true });
    const seen = new IntersectionObserver((entries) => {
      for (const { target, intersectionRatio } of entries) shares.set(idOf(target), intersectionRatio);
      cancel();
      cancel = afterRest(choose, STILL_MS);
    }, { root, threshold: [0, 0.2, 0.4, 0.6, 0.75, 0.9] });
    for (const [, element] of elements) seen.observe(element);
    return () => {
      cancel();
      scroller.removeEventListener('scroll', onFirstScroll);
      close.disconnect();
      seen.disconnect();
    };
  }, [latest, perform]);

  const stageOf = useCallback((id: ChapterId) => (element: HTMLElement | null) => {
    if (element) stages.current.set(id, element);
    else stages.current.delete(id);
  }, []);
  return { scenes, near, perform, stageOf };
}
