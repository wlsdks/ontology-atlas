import { useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'use-intl';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { cn } from '@/shared/lib/cn';
import { Link } from '@/shared/ui/routing/link';
import { fetchStaged } from '../../lib/scene/fetch-scene';
import { watchPixelDensity } from '../../lib/scene/pixel-density';
import type { SceneText } from '../../lib/scene/scene';
import type { PlayState } from '../../lib/scene/scene-player';
import { playTiles, type TilePlayer } from '../../lib/scene/tile-play';
import { PlayControl } from '../opening/PlayControl';
import styles from './overview.module.css';
import { fetchTiles } from './scene-list';
import size from './scenes/shared/stage-size.module.css';
import { FOOT_CLASS, HEADING_CLASS, PLAY_CLASS, SENTENCE_LINK_CLASS, useSentenceGap } from './text-class';
import { TILE_NAMES, type TileName } from './tile-names';
import { useNear } from './use-near';

const TITLE_ID = 'overview-tiles-title';

/** What a person uses every day besides: nine small scenes, each named and told in one line, with one control for all. */
export function TilesSection() {
  const t = useTranslations('overview');
  const grid = useRef<HTMLUListElement>(null);
  const { state, failed, press } = useTiles(grid);
  const gap = useSentenceGap();
  return (
    <section id="every-day" aria-labelledby={TITLE_ID} data-testid="overview-tiles" data-failed={failed || undefined} className={styles.part}>
      <div className={styles.head}>
        <h2 id={TITLE_ID} className={HEADING_CLASS}>
          {t('sections.tiles.head')}
        </h2>
      </div>
      <ul ref={grid} className={styles.grid}>
        {TILE_NAMES.map((name) => (
          <li key={name} id={name === 'teach' ? 'teach' : undefined} data-testid={`overview-tile-${name}`} className={styles.tile}>
            <div data-tile={name} aria-hidden="true" className={cn(styles.picture, size.tile)} />
            <div className="px-7 pb-7">
              <h3 className="flex items-baseline justify-between gap-4 text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
                {t(`tiles.${name}.name`)}
                <OnlyOn name={name} />
              </h3>
              <p className="mt-0.5 break-keep text-title leading-title text-[color:var(--color-text-secondary)]">{t(`tiles.${name}.line`)}
                {name === 'teach' ? (
                  <>
                    {gap}
                    <Link to="/$locale/guide/$segment/" params={{ segment: 'organization-folder' }} data-testid="overview-teach-guide" className={SENTENCE_LINK_CLASS}>
                      {t('tiles.teach.link')}
                    </Link>
                  </>
                ) : null}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <div className={FOOT_CLASS}>
        {state ? <PlayControl state={state} onPress={press} again={t('play.all')} testId="overview-play-tiles" className={PLAY_CLASS} /> : null}
      </div>
    </section>
  );
}

/** The systems a tile works on, when it does not work on all three. */
function OnlyOn({ name }: { name: TileName }) {
  const t = useTranslations('overview.tiles');
  const key = `${name}.only` as Parameters<typeof t>[0];
  if (!t.has(key)) return null;
  return <span className="shrink-0 text-body-lg leading-body-lg font-normal text-[color:var(--color-text-tertiary)]">{t(key)}</span>;
}

/** Fetches the tiles together when the grid comes near the screen, stages them and plays them in turn. */
function useTiles(grid: RefObject<HTMLElement | null>) {
  const t = useTranslations('overview.tiles');
  const still = usePrefersReducedMotion();
  const near = useNear(grid);
  const player = useRef<TilePlayer | null>(null);
  const [state, setState] = useState<PlayState | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const host = grid.current;
    if (!host || !near) return;
    let left = false;
    const stages = new Map([...host.querySelectorAll<HTMLElement>('[data-tile]')].map((stage) => [stage.dataset.tile, stage]));
    const resized = new ResizeObserver(() => player.current?.redraw());
    const stopWatchingDensity = watchPixelDensity(() => player.current?.redraw());
    const load = async () => {
      const { tiles } = await fetchTiles();
      const staged = await Promise.all(
        tiles.map(({ name, mount }) => {
          const text: SceneText = (key, values) => t(`${name}.${key}` as Parameters<typeof t>[0], values);
          return fetchStaged(async () => ({ mount }), { text, letters: Object.values(t.raw(name as TileName) as Record<string, string>).join(''), textBottom: () => 0 });
        }),
      );
      if (left) return;
      const drawn = tiles.flatMap(({ name }, index) => {
        const view = stages.get(name);
        return view ? [{ view, scene: staged[index]!(view) }] : [];
      });
      player.current = playTiles(drawn, { still, onState: setState });
      resized.observe(host);
      setFailed(false);
    };
    // The names and lines say it without the pictures.
    load().catch(() => {
      if (left) return;
      for (const stage of stages.values()) stage.replaceChildren();
      setState(null);
      setFailed(true);
    });
    return () => {
      left = true;
      resized.disconnect();
      stopWatchingDensity();
      player.current?.destroy();
      player.current = null;
      for (const stage of stages.values()) stage.replaceChildren();
    };
  }, [grid, near, still, t]);

  return { state, failed, press: () => player.current?.press() };
}
