import { useEffect, useRef, type CSSProperties } from 'react';
import { useLocale } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { PHONE_SLOTS, PHONE_WIDTH, STAGE, type Beat, type ChapterId, type Scene } from '../../lib/play/chapters';
import { createFore, type Fore } from '../../lib/play/fore';
import { createGlass, type Glass } from '../../lib/play/glass';
import { COOLER_DARK } from '../../lib/play/lamp';
import { pictureOf } from '../../lib/play/pictures';
import type { Measured } from '../../lib/play/places';
import styles from './chapters.module.css';

const FADES_MS = 320;
const sizeOf = (id: ChapterId, isNarrow: boolean): readonly [number, number] => (isNarrow ? [PHONE_WIDTH, PHONE_SLOTS[id]] : STAGE);

/** What a scene shows: a window of the app and the part of it that comes forward, or on a phone the part alone. */
export function Stage({ id, scene, measured, isNarrow, isStill }: { id: ChapterId; scene: Scene; measured: Measured; isNarrow: boolean; isStill: boolean }) {
  const locale = useLocale();
  const pane = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLDivElement>(null);
  const drawn = useRef<{ glass: Glass; fore: Fore; isShown: boolean } | null>(null);

  useEffect(() => {
    const beats = measured.chapters[id];
    const pictureNamed = (name: string) => pictureOf(name, measured.wide, locale);
    const glass = createGlass(pane.current!, { dark: COOLER_DARK });
    const fore = createFore(front.current!, pictureNamed);
    glass.resize(sizeOf(id, isNarrow));
    glass.warm(beats.flatMap((beat) => (isNarrow ? [beat.phone.picture] : [beat.picture, ...(beat.part ? [beat.part.picture] : [])])).map(pictureNamed));
    drawn.current = { glass, fore, isShown: false };
    const watch = new ResizeObserver(([entry]) => fore.resize(entry!.contentRect.width, entry!.contentRect.height));
    watch.observe(front.current!);
    return () => {
      watch.disconnect();
      fore.remove();
      glass.remove();
      drawn.current = null;
    };
  }, [id, isNarrow, locale, measured]);

  useEffect(() => {
    const now = drawn.current;
    if (!now) return;
    const beat: Beat = measured.chapters[id][scene.beat ?? 0]!;
    const isAtOnce = isStill || scene.isAtOnce || !now.isShown;
    now.isShown = true;
    const hasBegun = scene.beat !== null;
    const { picture, lit } = isNarrow ? beat.phone : beat;
    void now.glass.show(pictureOf(picture, measured.wide, locale), { fadeMs: isAtOnce ? 0 : FADES_MS, isClear: isNarrow });
    now.glass.light(hasBegun ? lit.map((box) => ({ box })) : [], isAtOnce);
    void now.fore.show(hasBegun && !isNarrow ? beat.part : undefined, isAtOnce);
  }, [id, scene, measured, isNarrow, isStill, locale]);

  return (
    <>
      <div className={cn(styles.pane, isNarrow && styles.bare)}>
        <div ref={pane} className={styles.glass} style={{ '--across': sizeOf(id, isNarrow)[0] } as CSSProperties} />
      </div>
      <div ref={front} className={styles.front} />
    </>
  );
}
