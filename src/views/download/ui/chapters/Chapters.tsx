import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { useMediaQuery } from '@/shared/lib/use-media-query';
import { BEAT_STARTS, BEATS, CHAPTERS, ENDS_ON, PHONE_SLOTS, PHONE_WIDTH, RESTS_AT_MS, STILL, type ChapterId, type Scene, type SceneEvent } from '../../lib/play/chapters';
import { pictureFile } from '../../lib/play/pictures';
import { loadPlaces, type Measured } from '../../lib/play/places';
import look from '../look.module.css';
import { FoldTitle, useFold } from '../phone/Fold';
import { NARROW } from '../play/use-form';
import { Stage } from './Stage';
import { useTurns } from './use-turns';
import styles from './chapters.module.css';

/** Six subjects, one to a view: words, and a scene that plays once by itself when it comes into view, then rests on its last frame. */
export function Chapters() {
  const t = useTranslations('overview.chapters');
  const locale = useLocale();
  const isStill = usePrefersReducedMotion();
  const isNarrow = useMediaQuery(NARROW);
  const { scenes, near, perform, stageOf } = useTurns(isStill);
  const [measured, setMeasured] = useState<Measured | null>(null);
  const isAnyNear = near.size > 0;

  useEffect(() => {
    if (!isAnyNear) return;
    let isLeft = false;
    void loadPlaces(locale).then((all) => { if (!isLeft) setMeasured(all); });
    return () => { isLeft = true; };
  }, [isAnyNear, locale]);

  return (
    <div role="group" aria-label={t('label')} data-testid="overview-chapters" className={styles.chapters}>
      <p aria-hidden className={styles.more}>
        {t('label')}
      </p>
      {CHAPTERS.map((id) => {
        const scene = isStill && scenes[id].is === 'waits' ? STILL : scenes[id];
        return (
          <Chapter key={id} id={id} scene={scene} isStill={isStill} onEvent={(event) => perform(id, event)}>
            <div ref={stageOf(id)} aria-hidden data-testid="chapter-stage" className={styles.stage} style={{ '--slot': PHONE_SLOTS[id] } as CSSProperties}>
              <noscript>
                <img src={pictureFile(ENDS_ON[id], locale)} width={PHONE_WIDTH} height={PHONE_SLOTS[id]} alt="" />
              </noscript>
              {measured && near.has(id) ? <Stage id={id} scene={scene} measured={measured} isNarrow={isNarrow} isStill={isStill} /> : null}
            </div>
          </Chapter>
        );
      })}
    </div>
  );
}

interface ChapterProps { id: ChapterId; scene: Scene; isStill: boolean; onEvent: (event: SceneEvent) => void; children: ReactNode }
function Chapter({ id, scene, isStill, onEvent, children }: ChapterProps) {
  const t = useTranslations('overview.chapters');
  const titleId = `overview-${id}-title`;
  const replayId = `overview-${id}-replay`;
  const bodyId = `overview-${id}-body`;
  /** Japanese and Chinese set no space between the two halves, but a line may end there. */
  const gap = ['ja', 'zh'].includes(useLocale()) ? '\u200b' : ' ';
  const fold = useRef<HTMLDivElement>(null);
  const { isOpen, toggle } = useFold(fold);
  useSceneClock(scene, onEvent);
  return (
    <section id={id} aria-labelledby={titleId} data-testid="overview-chapter" data-scene={scene.is} data-beat={scene.beat ?? undefined} className={styles.chapter}>
      <div ref={fold} data-open={isOpen || undefined}>
        <div className={styles.words}>
          <FoldTitle id={titleId} name={`${t(`${id}.head1`)}${gap}${t(`${id}.head2`)}`} heading={look.heading} isOpen={isOpen} opens={bodyId} onPress={toggle}>
            <b>{t(`${id}.head1`)}</b> <b>{t(`${id}.head2`)}</b>
          </FoldTitle>
          <div id={bodyId} className={styles.body}>
            <p className={styles.lead}>{t(`${id}.lead`)}</p>
            <ol>
              {BEATS.map((beat) => (
                <li key={beat}>
                  <button type="button" aria-current={scene.beat === beat ? 'step' : undefined} onClick={() => onEvent({ kind: 'chosen', beat })}>
                    {t(`${id}.${(['step1', 'step2', 'step3'] as const)[beat]}`)}
                  </button>
                </li>
              ))}
            </ol>
            <p className={styles.note}>{t(`${id}.note`)}</p>
            {isStill ? null : (
              <button id={replayId} type="button" aria-labelledby={`${replayId} ${titleId}`} className={cn(styles.replay, scene.is !== 'rests' && styles.off)} onClick={() => onEvent({ kind: 'replay' })}>
                {t('replay')}
              </button>
            )}
          </div>
        </div>
        {children}
      </div>
    </section>
  );
}

/** Goes from beat to beat while a scene plays by itself. */
function useSceneClock({ is, run }: Scene, onEvent: ChapterProps['onEvent']) {
  const send = useLatestRef(onEvent);
  useEffect(() => {
    if (is !== 'plays') return;
    const waits = [
      ...BEATS.map((beat) => holdFor(() => send.current({ kind: 'beat', beat }), BEAT_STARTS[beat]!)),
      holdFor(() => send.current({ kind: 'over' }), RESTS_AT_MS),
    ];
    return () => waits.forEach((cancel) => cancel());
  }, [is, run, send]);
}
