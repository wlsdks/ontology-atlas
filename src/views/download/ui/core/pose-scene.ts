import { MENU_BAR_RESTS, menuBarAt } from '../../lib/core/menu-bar';
import { poseOf, scoreOf, type Form, type MeasuredScenes, type SceneId } from '../../lib/core/scenes';
import { between, clamp, smooth } from '../../lib/scene/easing';

export interface ScenePoser {
  /** Draws the scene at `at` of its way, from 0 to 1. */
  pose(at: number): void;
  /** The moments at which nothing is half in and something is there to be seen. */
  rests(): readonly number[];
  /** Back to the whole picture the stylesheet draws. */
  clear(): void;
}

/** When a picture higher than its place moves up, in shares of the scene's way; the menu bar's stays, since its answer stands above. */
const PANS: Readonly<Partial<Record<SceneId, readonly [number, number] | null>>> = { tickets: [0.38, 0.56], computer: [0.56, 0.72], menuBar: null, constellation: [0.5, 0.72] };
const PAN = [0.3, 0.72] as const;

/** Writes a scene's styles by hand, so that a moving finger renders nothing. */
export function scenePoser(root: HTMLElement, scene: SceneId, form: Form, measured: MeasuredScenes): ScenePoser {
  const part = (name: string) => root.querySelector<HTMLElement>(`[data-part="${name}"]`)!;
  const pieces = new Map([...root.querySelectorAll<HTMLElement>('[data-piece]')].map((each) => [each.dataset.piece!, each]));
  const camera = part('camera');
  const [above, below] = [root.querySelector<HTMLElement>('[data-part="above"]'), part('below')];
  const touched = new Set<HTMLElement>([camera, below, ...(above ? [above] : [])]);
  let overhang = 0;
  const watch = new ResizeObserver(() => { overhang = Math.max(0, camera.offsetHeight - camera.parentElement!.clientHeight); });
  watch.observe(camera);
  watch.observe(camera.parentElement!);
  const put = (name: string, { clipPath, opacity, transform }: ReturnType<typeof poseOf>) => {
    const piece = pieces.get(name)!;
    touched.add(piece);
    piece.style.clipPath = clipPath;
    piece.style.opacity = String(opacity);
    piece.style.transform = transform;
  };
  const pans = PANS[scene];
  const [pansFrom, pansTo] = pans ?? PAN;
  const pan = (at: number) => {
    const share = pans === null ? 0 : smooth(between(at, pansFrom, pansTo));
    camera.style.transform = overhang > 0 ? `translateY(${-overhang * share}px)` : '';
    if (above) above.style.opacity = String(overhang > 0 ? clamp(share * 4) : 0);
    below.style.opacity = String(overhang > 0 ? clamp((1 - share) * 4) : 0);
  };
  const isPanning = (at: number) => overhang > 0 && at > pansFrom && at < pansTo;
  const clear = () => {
    watch.disconnect();
    for (const each of touched) for (const property of ['clip-path', 'opacity', 'transform']) each.style.removeProperty(property);
  };

  if (scene !== 'menuBar') {
    const score = scoreOf(scene, measured[scene][form]);
    const isHalfIn = (at: number) => score.some(({ from, to }) => at > from && at < to);
    const stops = [...new Set([...score.flatMap(({ from, to }) => [from, to]), pansFrom, pansTo, 1])].filter((at) => at > 0 && !isHalfIn(at)).sort((one, other) => one - other);
    return {
      pose(at) {
        for (const beat of score) put(beat.piece, poseOf(beat, at));
        pan(at);
      },
      rests: () => stops.filter((at) => !isPanning(at)),
      clear,
    };
  }

  const [works, asks, panel, pressed, pointer] = ['mark-works', 'mark-asks', 'panel', 'pressed', 'pointer'].map(part) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const appWindow = part('app-window');
  for (const each of [works, asks, panel, pressed, pointer, appWindow]) touched.add(each);
  return {
    pose(at) {
      const now = menuBarAt(at, form);
      appWindow.style.opacity = String(now.window);
      appWindow.style.transform = `translateY(${(1 - now.window) * 4}%) scale(${0.86 + 0.14 * now.window})`;
      works.style.opacity = String(1 - now.asks);
      asks.style.opacity = String(now.asks);
      asks.style.transform = `scale(${now.markScale})`;
      panel.style.opacity = String(now.opened);
      panel.style.transform = now.opened < 1 ? `translateY(${(1 - now.opened) * -18}px) scale(${0.95 + 0.05 * now.opened})` : 'none';
      pressed.style.opacity = String(now.pressed);
      for (const { piece, pose } of now.pieces) put(piece, pose);
      pointer.style.opacity = String(now.pointer.opacity);
      pointer.style.transform = `translate(${now.pointer.x * 100}%, ${now.pointer.y * 100}%) scale(${now.pointer.scale})`;
      pan(at);
    },
    rests: () => MENU_BAR_RESTS,
    clear,
  };
}
