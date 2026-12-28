import { clamp } from '../../../../lib/scene/easing';
import type { Place } from '../shared/pieces';

/** The first picture is one shot of the whole window, taken so near that the box for a new task fills it. */

const NEAREST = 2.8;
const LEAST_NEAR = 1.45;
/** The box at the start: how much of the page it leaves at its sides, and how wide it ever gets. */
const PAGE_LEFT_FREE = 48;
const WIDEST_BOX = 1480;

export interface Shot {
  scale: number;
  /** The point of the window that keeps its place while the camera draws back. */
  x: number;
  y: number;
}

/** Where the camera starts: the box as large as the page allows, in the upper part of what is still on the screen. */
export function firstShot(stage: HTMLElement, sceneWidth: number, box: Place): Shot {
  const drawn = stage.offsetWidth / sceneWidth;
  const pageWidth = document.documentElement.clientWidth;
  const scale = clamp(Math.min(pageWidth - PAGE_LEFT_FREE, WIDEST_BOX) / drawn / box.width, LEAST_NEAR, NEAREST);
  const section = stage.closest('section') ?? stage;
  const above = stage.getBoundingClientRect().top - section.getBoundingClientRect().top;
  const middle = clamp((window.innerHeight - above) * 0.5, 150, 330) / drawn;
  return {
    scale,
    x: (stage.offsetWidth / 2 / drawn - scale * (box.x + box.width / 2)) / (1 - scale),
    y: (Math.max(middle, (scale * box.height) / 2 + 30) - scale * (box.y + box.height / 2)) / (1 - scale),
  };
}
