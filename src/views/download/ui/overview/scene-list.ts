import type { MountScene } from '../../lib/scene/scene';

/** The scenes in the page's order; each is a file of its own, fetched when its part comes near the screen. */
export const SCENES = {
  start: () => import('./scenes/start'),
  wait: () => import('./scenes/wait'),
  again: () => import('./scenes/again'),
  map: () => import('./scenes/map'),
  git: () => import('./scenes/git'),
  review: () => import('./scenes/review'),
} satisfies Record<string, () => Promise<{ mount: MountScene }>>;

export type SceneName = keyof typeof SCENES;

export const fetchTiles = () => import('./tiles');
