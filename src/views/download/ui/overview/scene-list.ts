import type { MountScene } from '../../lib/scene/scene';

/** The scenes in the page's order; each is a file of its own, fetched when its part comes near the screen. */
export const SCENES = {
  start: () => import('./scenes/start'),
  wait: () => import('./scenes/wait'),
  again: () => import('./scenes/again'),
  overlap: () => import('./scenes/overlap'),
  map: () => import('./scenes/map'),
  review: () => import('./scenes/review'),
  teach: () => import('./scenes/teach'),
} satisfies Record<string, () => Promise<{ mount: MountScene }>>;

export type SceneName = keyof typeof SCENES;

export const fetchTiles = () => import('./tiles');
