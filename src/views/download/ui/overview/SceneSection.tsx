import { useRef, type MouseEvent, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { PlayControl } from '../opening/PlayControl';
import styles from './overview.module.css';
import type { SceneName } from './scene-list';
import size from './scenes/shared/stage-size.module.css';
import { FOOT_CLASS, PLAY_CLASS, useSentenceGap } from './text-class';
import { useOverviewScene } from './use-overview-scene';

interface SceneSectionProps {
  name: SceneName;
  titleId: string;
  /** The headline and what stands under it. */
  head: ReactNode;
  /** What the example is and what it does not show. */
  caption?: ReactNode;
  /** How to try the scene, said only while there is one to try. */
  tip?: string;
  className?: string;
  id?: string;
  /** What stands between the scene and its foot. */
  children?: ReactNode;
}

/**
 * One part of the story on the page's middle: its headline, its window, and under that what the
 * visitor should know of the example and the one control that stops or replays it.
 */
export function SceneSection({ name, titleId, head, caption, tip, className, id, children }: SceneSectionProps) {
  const words = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const control = useRef<HTMLButtonElement>(null);
  const gap = useSentenceGap();
  const { state, waiting, failed: missing, press } = useOverviewScene(name, stage, words);
  const failed = missing && !waiting;
  /** An answered question takes its buttons away, so the focus goes to what can be pressed next. */
  const followPress = ({ target }: MouseEvent) => {
    if (target instanceof Element && target.closest('[data-act]')) control.current?.focus({ preventScroll: true });
  };
  return (
    <section id={id} aria-labelledby={titleId} data-testid={`overview-${name}`} data-failed={failed || undefined} className={cn(styles.part, className)}>
      <div ref={words} className={styles.head}>
        {head}
      </div>
      <div ref={stage} data-testid={`overview-stage-${name}`} className={cn(styles.stage, size.stage, size[name])} onClick={followPress} />
      {children}
      <div className={FOOT_CLASS}>
        {!failed && (caption || (tip && state)) ? (
          <p className="max-w-[44rem] break-keep [text-wrap:balance]">
            {caption}
            {tip && state ? `${gap}${tip}` : null}
          </p>
        ) : null}
        {state ? <PlayControl ref={control} state={state} disabled={waiting} onPress={press} testId={`overview-play-${name}`} className={PLAY_CLASS} /> : null}
      </div>
    </section>
  );
}
