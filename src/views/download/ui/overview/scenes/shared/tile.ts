import type { MountScene } from '../../../../lib/scene/scene';

/**
 * One of the small scenes under "every day". `name` is its key under `overview.tiles`, whose `name`,
 * `line` and, on some systems only, `only` the page writes below it. Its stage is the `.tile` of
 * `stage-size.module.css`, hidden from a screen reader: the name and the line say what it shows.
 */
export interface Tile {
  name: string;
  mount: MountScene;
}
