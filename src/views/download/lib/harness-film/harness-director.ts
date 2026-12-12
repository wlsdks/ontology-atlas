import type { HarnessScanProgress } from '@/entities/agent-files';
import { MOTION_EASE } from '@/shared/motion/tokens';

import {
  ARRIVE,
  LIFTS,
  LIFT_DOWN_MS,
  LIFT_PAD,
  LIFT_UP_MS,
  POINTER_IN,
  POINTER_OUT,
  PRESSES,
  PRESS_LEAD,
  SCAN_MS,
  SCAN_OUT,
  SCRIM_ALPHA,
  SCRIM_MS,
  WINDOW,
  cosine,
  liftRest,
  liftScale,
  travelWindow,
  type Box,
  type PressTarget,
} from './harness-scene';

/**
 * Plays the harness film on the real Harness page. Every change is caused by a press on the screen's
 * own control (`element.click()`); the director only reads rects around the press and animates what
 * moved, with Web Animations on transform and opacity. The tool chip is the one exception: its list
 * is portalled to the page, so the film draws that list in its own layer and a press on a tool
 * hands the pick to `pickTool`, as the list's own press would. Every animation is paused and placed
 * by film time on each frame, so a seek, a pause or a capture sees exactly the frame the clock names.
 */

export interface DirectorHost {
  root: HTMLElement;
  layer: HTMLElement;
  pointer: HTMLElement;
  ring: HTMLElement;
  scrim: HTMLElement;
  progress: readonly HarnessScanProgress[];
  setProgress(progress: HarnessScanProgress | null): void;
  remount(): void;
  commit(update: () => void): void;
  /** The scan has read the repository: the tabs take their counts, the chip and Read again show. */
  finishScan(): void;
  /** The chip's choices as its list shows them. */
  toolOptions(): readonly { value: string; label: string; selected: boolean }[];
  pickTool(value: string): void;
  scale(): number;
}

export interface Director {
  at(T: number): void;
  seek(T: number): void;
  dispose(): void;
}

const EASE = `cubic-bezier(${MOTION_EASE.join(',')})`;
/** A fade of 140ms on the entry curve would change by more than 0.2 in one 60fps frame. */
const FADE_OUT_EASE = 'linear';
const CROSS_OUT = 140;
const CROSS_IN = 200;
const CROSS_RISE = 6;
const MOVE = 320;
const RING_MS = 320;
const DIP_MS = 90;
const POINTER_FADE = 120;
/** No element on screen moves more than this between two 60fps frames. */
const FRAME_STEP_MAX = 22;
/* Before the pointer sets off: the swapped-in column (CROSS_IN) has risen by then. */
const BODY_SCROLL_LEAD = 100;
/** Where a row the pointer goes for comes to rest in the body: this far down its height. */
const BODY_REST = 0.45;
const MENU_GAP = 6;
const MENU_IN = 160;
const MENU_RISE = 4;
const MENU_ROW =
  'flex items-start gap-2 rounded-chip px-2.5 py-2 text-body';
const MENU_ROW_ACTIVE = 'bg-[color:var(--color-indigo-a16)] text-[color:var(--color-text-primary)]';
const MENU_ROW_IDLE = 'text-[color:var(--color-text-secondary)]';
const EASE_PEAK = 2.3;

interface Track {
  start: number;
  dur: number;
  anim?: Animation;
  step?: (k: number) => void;
  end?: () => void;
}

interface Segment {
  t0: number;
  t1: number;
  from: Point;
  to: Point;
}

type Point = { x: number; y: number };

const pick = <T extends Element>(root: ParentNode, selector: string) => root.querySelector<T>(selector);

/** Clones a node for the film's layer: no ids or test ids, so the page's queries never find it twice. */
function filmClone(source: HTMLElement): HTMLElement {
  const copy = source.cloneNode(true) as HTMLElement;
  for (const htmlElement of [copy, ...copy.querySelectorAll<HTMLElement>('[id],[data-testid]')]) {
    htmlElement.removeAttribute('id');
    htmlElement.removeAttribute('data-testid');
  }
  copy.dataset.filmNode = 'clone';
  return copy;
}

/** The parts of the page a press can change; the work column and the detail swap, the header's dissolve. */
type Region = 'tabs' | 'chip' | 'work' | 'aside';
const REGIONS: readonly Region[] = ['tabs', 'chip', 'work', 'aside'];
const SWAPS: ReadonlySet<Region> = new Set(['work', 'aside']);

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The Select list's check mark, drawn as its icon draws it. */
function checkMark(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'size-3.5 text-[color:var(--color-indigo-accent)]');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M20 6 9 17l-5-5');
  svg.append(path);
  return svg;
}

export function createHarnessDirector(host: DirectorHost): Director {
  const { root, layer, pointer, ring, scrim } = host;
  let tracks: Track[] = [];
  let segments: Segment[] = [];
  let presses: number[] = [];
  let pointerHome: Point | null = null;
  let last = -1;
  let next = 0;

  const frameOf = () => {
    const box = root.getBoundingClientRect();
    return { box, k: box.width / WINDOW.w || 1 };
  };
  const local = (domElement: Element): Box => {
    const { box, k } = frameOf();
    const r = domElement.getBoundingClientRect();
    return { x: (r.left - box.left) / k, y: (r.top - box.top) / k, w: r.width / k, h: r.height / k };
  };
  const sceneElements = {
    scan: () => pick<HTMLElement>(root, '[data-film-scan]'),
    body: () => pick<HTMLElement>(root, '[data-film-body]'),
    menu: () => pick<HTMLElement>(layer, '[data-film-menu]'),
    indicator: () => pick<HTMLElement>(root, '[role="tablist"] [data-selection-indicator]'),
  };
  const region = (name: Region): HTMLElement | null => {
    switch (name) {
      case 'tabs':
        return pick<HTMLElement>(root, '[role="tablist"]');
      case 'chip':
        return pick<HTMLElement>(root, '[data-film-chip]');
      case 'work':
        return (pick<HTMLElement>(root, '[data-testid="harness-section"]')?.firstElementChild as HTMLElement | null) ?? null;
      case 'aside':
        return pick<HTMLElement>(root, '[data-testid="harness-detail-pane"]');
    }
  };

  function target(name: PressTarget): HTMLElement | null {
    switch (name) {
      case 'chip':
        return pick<HTMLElement>(root, '[data-film-chip] [role="combobox"]');
      case 'codex':
        return pick<HTMLElement>(layer, '[data-film-menu] [data-film-option="codex"]');
      case 'guardrails':
      case 'context':
        return pick<HTMLElement>(root, `[role="tab"][id="harness-film-tab-${name}"]`);
      case 'showAll':
        return pick<HTMLElement>(root, '[data-testid="harness-none-for-tool"] button');
      case 'problem':
        return pick<HTMLElement>(root, '[data-testid="harness-problem-show"]');
      case 'reviewer':
        return pick<HTMLElement>(root, '[data-testid="harness-items"] [data-harness-item$="claude/agents/reviewer.md"]');
    }
  }

  function aim(node: HTMLElement): Point {
    const r = local(node);
    return { x: r.x + Math.min(r.w / 2, 72), y: r.y + r.h / 2 };
  }

  function animate(node: Element, keyframes: Keyframe[], start: number, dur: number, easing: string, end?: () => void): Track {
    const anim = node.animate(keyframes, { duration: dur, easing, fill: 'both' });
    anim.pause();
    anim.currentTime = 0;
    const track: Track = { start, dur, anim, end: end ?? (() => anim.cancel()) };
    tracks.push(track);
    return track;
  }

  function stepper(start: number, dur: number, step: (k: number) => void, end?: () => void): void {
    tracks.push({ start, dur, step, end });
  }

  function place(T: number) {
    const live: Track[] = [];
    for (const track of tracks) {
      const t = Math.min(Math.max(T - track.start, 0), track.dur);
      if (track.anim) track.anim.currentTime = t;
      track.step?.(track.dur > 0 ? t / track.dur : 1);
      if (T >= track.start + track.dur) track.end?.();
      else live.push(track);
    }
    tracks = live;
  }

  function settle() {
    const ends = tracks.map((track) => track.start + track.dur);
    if (ends.length) place(Math.max(...ends));
  }

  function pointerAt(T: number): { p: Point; alpha: number; scale: number } {
    let p = pointerHome ?? { x: WINDOW.w / 2, y: WINDOW.h / 2 };
    for (const segment of segments) {
      if (T < segment.t0) break;
      const k = cosine((T - segment.t0) / Math.max(1, segment.t1 - segment.t0));
      p = { x: segment.from.x + (segment.to.x - segment.from.x) * k, y: segment.from.y + (segment.to.y - segment.from.y) * k };
    }
    const fadeIn = Math.min(1, Math.max(0, (T - POINTER_IN[0]) / POINTER_FADE));
    const fadeOut = 1 - Math.min(1, Math.max(0, (T - POINTER_OUT[0]) / (POINTER_OUT[1] - POINTER_OUT[0])));
    let scale = 1;
    for (const at of presses) {
      if (T >= at && T < at + DIP_MS) scale = 1 - 0.1 * Math.sin((Math.PI * (T - at)) / DIP_MS);
    }
    return { p, alpha: pointerHome ? fadeIn * fadeOut : 0, scale };
  }

  function drawPointer(T: number) {
    const { p, alpha, scale } = pointerAt(T);
    pointer.style.opacity = String(alpha);
    /* The arrow's tip sits 1.5px into its 18px box. */
    pointer.style.transform = `translate(${p.x - 1.5}px, ${p.y - 1.5}px) scale(${scale})`;
  }

  /**
   * Scrolls the page body so a row below its fold comes to rest a little above the middle by the
   * time the pointer arrives; returns how far the row rises.
   */
  function revealInBody(node: HTMLElement, start: number, end: number): number {
    const body = sceneElements.body();
    if (!body || !body.contains(node)) return 0;
    const from = body.scrollTop;
    const bodyBox = local(body);
    const rowBox = local(node);
    if (rowBox.y + rowBox.h <= bodyBox.y + bodyBox.h - 16) return 0;
    const to = Math.min(body.scrollHeight - body.clientHeight, Math.max(0, from + rowBox.y - (bodyBox.y + bodyBox.h * BODY_REST)));
    if (to <= from) return 0;
    stepper(start, Math.max(0, end - start), (k) => {
      body.scrollTop = from + (to - from) * cosine(k);
    });
    return to - from;
  }

  function aimAt(i: number, from: Point, earliest: number) {
    const node = target(PRESSES[i]!.target);
    if (!node) return;
    const to = aim(node);
    /* The scroll starts once the press before has swapped the column in, and ends as the pointer lands. */
    to.y -= revealInBody(node, earliest - BODY_SCROLL_LEAD, PRESSES[i]!.at - PRESS_LEAD);
    const px = Math.hypot(to.x - from.x, to.y - from.y);
    const [t0, t1] = travelWindow(i, px, earliest);
    /* Cosine travel peaks at pi/2 of its mean speed; keep that under the frame step on screen. */
    const floor = (Math.PI / 2) * ((px * host.scale()) / FRAME_STEP_MAX) * (1000 / 60);
    segments.push({ t0: Math.min(t0, t1 - floor), t1, from, to });
  }

  /**
   * `swap` is a part whose subject changed: the old copy fades out over the new, which rises in.
   * Otherwise only counts or the selection changed, so the new part stands at once and the old copy
   * dissolves off it: no text dims and comes back.
   */
  function crossFade(old: HTMLElement, fresh: HTMLElement, box: Box, scrollTop: number, T: number, swap: boolean) {
    Object.assign(old.style, {
      position: 'absolute',
      left: `${box.x}px`,
      top: `${box.y}px`,
      width: `${box.w}px`,
      height: `${box.h}px`,
      margin: '0',
      zIndex: '1',
      background: swap ? 'var(--color-canvas)' : 'transparent',
    });
    layer.append(old);
    old.scrollTop = scrollTop;
    animate(old, [{ opacity: 1 }, { opacity: 0 }], T, CROSS_OUT, FADE_OUT_EASE, () => old.remove());
    if (!swap) return;
    for (const child of fresh.children) {
      animate(child, [{ opacity: 0, transform: `translateY(${CROSS_RISE}px)` }, { opacity: 1, transform: 'none' }], T, CROSS_IN, EASE);
    }
  }

  /** The chip's list, as the Select draws it, under the chip and inside the window. */
  function openMenu(trigger: HTMLElement, T: number) {
    const box = local(trigger);
    const menu = document.createElement('ul');
    menu.dataset.filmNode = 'card';
    menu.dataset.filmMenu = '';
    menu.className =
      'absolute z-[1] rounded-panel border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] p-1 shadow-[var(--shadow-elevation-1)]';
    for (const option of host.toolOptions()) {
      const row = document.createElement('li');
      row.dataset.filmOption = option.value;
      row.className = `${MENU_ROW} ${option.selected ? MENU_ROW_ACTIVE : MENU_ROW_IDLE}`;
      const mark = document.createElement('span');
      mark.className = 'flex-none pt-0.5';
      if (option.selected) mark.append(checkMark());
      else {
        const space = document.createElement('span');
        space.className = 'inline-block size-3.5';
        mark.append(space);
      }
      const label = document.createElement('span');
      label.className = 'block whitespace-nowrap';
      label.textContent = option.label;
      row.append(mark, label);
      menu.append(row);
    }
    layer.append(menu);
    const width = Math.max(menu.offsetWidth, box.w);
    Object.assign(menu.style, {
      minWidth: `${box.w}px`,
      left: `${Math.min(box.x, WINDOW.w - LIFT_PAD - width)}px`,
      top: `${box.y + box.h + MENU_GAP}px`,
    });
    animate(menu, [{ opacity: 0, transform: `translateY(-${MENU_RISE}px)` }, { opacity: 1, transform: 'none' }], T, MENU_IN, EASE, () => {
      menu.getAnimations().forEach((a) => a.cancel());
    });
  }

  /** Lights one row of the film's list, as the Select lights the row under the pointer. */
  function lightRow(row: HTMLElement) {
    for (const other of row.parentElement?.querySelectorAll<HTMLElement>('[data-film-option]') ?? []) {
      other.className = `${MENU_ROW} ${other === row ? MENU_ROW_ACTIVE : MENU_ROW_IDLE}`;
    }
  }

  /** A pick in the film's list: the row lights, the list leaves, and the page takes the pick. */
  function pickInMenu(row: HTMLElement, T: number) {
    const menu = sceneElements.menu();
    if (!menu) return;
    lightRow(row);
    host.commit(() => host.pickTool(row.dataset.filmOption ?? ''));
    animate(menu, [{ opacity: 1 }, { opacity: 0 }], T + CROSS_OUT, CROSS_OUT, FADE_OUT_EASE, () => menu.remove());
  }

  function press(name: PressTarget, T: number) {
    settle();
    const node = target(name);
    if (!node) return;
    const ringBox = local(node);
    const radius = getComputedStyle(node).borderRadius;

    if (name === 'chip') {
      openMenu(node, T);
      /* The pick's row lights as the pointer comes to rest on it. */
      const choice = PRESSES.find((entry) => entry.at > T);
      if (choice) {
        stepper(choice.at - PRESS_LEAD, 0, () => {}, () => {
          const row = target(choice.target);
          if (row) lightRow(row);
        });
      }
    } else {
      const before = REGIONS.map((part) => {
        const element = region(part);
        return element
          ? {
              part,
              box: local(element),
              text: element.textContent,
              subject: element.querySelector('[data-harness-item]')?.getAttribute('data-harness-item') ?? '',
              scroll: element.scrollTop,
              copy: filmClone(element),
            }
          : null;
      });
      const indicator = sceneElements.indicator();
      const slideFrom = indicator ? { transform: indicator.style.transform, width: indicator.style.width, height: indicator.style.height } : null;

      if (name === 'codex') pickInMenu(node, T);
      else host.commit(() => node.click());

      for (const was of before) {
        if (!was) continue;
        const fresh = region(was.part);
        if (!fresh) continue;
        const subject = fresh.querySelector('[data-harness-item]')?.getAttribute('data-harness-item') ?? '';
        if (fresh.textContent === was.text && subject === was.subject) continue;
        crossFade(was.copy, fresh, was.box, was.scroll, T, SWAPS.has(was.part));
      }
      const slideTo = sceneElements.indicator();
      if (slideFrom && slideTo && slideTo.style.transform !== slideFrom.transform) {
        const to = { transform: slideTo.style.transform, width: slideTo.style.width, height: slideTo.style.height };
        animate(slideTo, [slideFrom, to], T, MOVE, EASE);
      }
    }
    presses.push(T);

    Object.assign(ring.style, {
      left: `${ringBox.x - 3}px`,
      top: `${ringBox.y - 3}px`,
      width: `${ringBox.w + 6}px`,
      height: `${ringBox.h + 6}px`,
      borderRadius: radius ? `calc(${radius} + 3px)` : '8px',
    });
    stepper(T, RING_MS, (k) => {
      ring.style.opacity = String(Math.sin(Math.PI * k));
    }, () => {
      ring.style.opacity = '0';
    });
  }

  function paced(ms: number, travel: number): number {
    return Math.max(ms, Math.ceil((EASE_PEAK * travel * host.scale() * (1000 / 60)) / FRAME_STEP_MAX));
  }

  function lift(sources: HTMLElement[], container: HTMLElement, tone: 'amber' | 'indigo', up: number, down: number, latest: number) {
    const boxes = sources.map(local);
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    const box: Box = {
      x,
      y,
      w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
      h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
    };
    const z = liftScale(host.scale(), box.w, box.h);
    const rest = liftRest(box, z);
    const card = document.createElement('div');
    card.dataset.filmNode = 'card';
    Object.assign(card.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      width: `${box.w + 2 * LIFT_PAD}px`,
      height: `${box.h + 2 * LIFT_PAD}px`,
      transformOrigin: '0 0',
      zIndex: '5',
    });
    const chrome = document.createElement('div');
    Object.assign(chrome.style, {
      position: 'absolute',
      inset: '0',
      background: 'var(--color-panel)',
      border: `${1 / z}px solid var(${tone === 'amber' ? '--color-amber-source-a35' : '--color-indigo-pale-a28'})`,
      borderRadius: `${12 / z}px`,
    });
    chrome.className = 'shadow-[var(--shadow-elevation-2)]';
    const content = document.createElement('div');
    content.className = container.className;
    Object.assign(content.style, { position: 'absolute', left: `${LIFT_PAD}px`, top: `${LIFT_PAD}px`, width: `${box.w}px`, padding: '0', border: '0' });
    for (const source of sources) {
      const copy = filmClone(source);
      delete copy.dataset.filmNode;
      content.append(copy);
    }
    card.append(chrome, content);
    layer.append(card);
    for (const source of sources) source.style.visibility = 'hidden';

    const from = `translate(${box.x - LIFT_PAD}px, ${box.y - LIFT_PAD}px) scale(1)`;
    const to = `translate(${rest.x}px, ${rest.y}px) scale(${z})`;
    const travel = Math.max(
      Math.abs(rest.x - (box.x - LIFT_PAD)),
      Math.abs(rest.y - (box.y - LIFT_PAD)),
      Math.abs(rest.x + rest.w - (box.x + box.w + LIFT_PAD)),
      Math.abs(rest.y + rest.h - (box.y + box.h + LIFT_PAD)),
    );
    const upMs = paced(LIFT_UP_MS, travel);
    const downMs = paced(LIFT_DOWN_MS, travel);
    card.style.transform = from;
    animate(card, [{ transform: from }, { transform: to }], up, upMs, EASE, () => {
      card.getAnimations().forEach((a) => a.cancel());
      card.style.transform = to;
    });
    animate(chrome, [{ opacity: 0 }, { opacity: 1 }], up, SCRIM_MS, EASE, () => {
      chrome.getAnimations().forEach((a) => a.cancel());
    });
    animate(scrim, [{ opacity: 0 }, { opacity: SCRIM_ALPHA }], up, SCRIM_MS, EASE, () => {
      scrim.getAnimations().forEach((a) => a.cancel());
      scrim.style.opacity = String(SCRIM_ALPHA);
    });

    cues.push({
      at: Math.max(up + upMs, Math.min(down, latest - downMs)),
      run: (T) => {
        settle();
        animate(card, [{ transform: to }, { transform: from }], T, downMs, EASE, () => {
          card.remove();
          for (const source of sources) source.style.visibility = '';
        });
        animate(chrome, [{ opacity: 1 }, { opacity: 0 }], T, downMs, FADE_OUT_EASE);
        animate(scrim, [{ opacity: SCRIM_ALPHA }, { opacity: 0 }], T + downMs - SCRIM_MS, SCRIM_MS, FADE_OUT_EASE, () => {
          scrim.getAnimations().forEach((a) => a.cancel());
          scrim.style.opacity = '0';
        });
      },
    });
    cues.sort((a, b) => a.at - b.at);
  }

  interface Cue {
    at: number;
    run: (T: number) => void;
  }
  let cues: Cue[] = [];

  function buildCues(): Cue[] {
    const list: Cue[] = [];
    const events = host.progress;
    events.forEach((event, i) => {
      list.push({ at: (i * SCAN_MS) / Math.max(1, events.length), run: () => host.setProgress(event) });
    });
    list.push({
      at: 0,
      run: () => {
        /* Linear and a little longer than a column's own rise, so the two fades together stay gentle. */
        const section = pick<HTMLElement>(root, '[data-testid="harness-section"]');
        if (section) animate(section, [{ opacity: 0 }, { opacity: 1 }], ARRIVE.lead, ARRIVE.rise, 'linear');
        [region('work'), region('aside')].forEach((column, i) => {
          if (column) {
            animate(column, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], ARRIVE.columns[i]!, ARRIVE.rise, EASE);
          }
        });
      },
    });
    list.push({
      at: ARRIVE.lead,
      run: (T) => {
        const tabs = region('tabs');
        const was = tabs ? { box: local(tabs), copy: filmClone(tabs) } : null;
        host.commit(() => host.finishScan());
        if (tabs && was) crossFade(was.copy, tabs, was.box, 0, T, false);
        for (const shown of [region('chip'), pick<HTMLElement>(root, '[data-film-reread]')]) {
          if (shown) animate(shown, [{ opacity: 0 }, { opacity: 1 }], T, ARRIVE.fade, EASE);
        }
      },
    });
    list.push({
      at: SCAN_OUT[0],
      run: (T) => {
        const scan = sceneElements.scan();
        if (!scan) return;
        animate(scan, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-8px)' }], T, SCAN_OUT[1] - SCAN_OUT[0], FADE_OUT_EASE, () => {
          scan.style.visibility = 'hidden';
        });
      },
    });
    list.push({
      at: POINTER_IN[0],
      run: () => {
        const node = target(PRESSES[0]!.target);
        if (!node) return;
        const to = aim(node);
        pointerHome = { x: to.x + 72, y: to.y + 96 };
        aimAt(0, pointerHome, POINTER_IN[0]);
      },
    });
    PRESSES.forEach(({ at, target: name }, i) => {
      list.push({
        at,
        run: (T) => {
          press(name, T);
          const node = target(name);
          if (i + 1 < PRESSES.length && node) aimAt(i + 1, segments.at(-1)?.to ?? aim(node), T + 300);
        },
      });
    });
    LIFTS.forEach(({ at, drop, tone }, n) => {
      /* A lift is down before the next press, and the last one before the loop's rest. */
      const latest = n === 0 ? PRESSES.find((entry) => entry.at > drop)!.at - 50 : POINTER_OUT[1];
      list.push({
        at,
        run: (T) => {
          settle();
          if (tone === 'amber') {
            /* The hook's name, what its absence means and the chain that calls it: one card, spaced as the detail spaces them. */
            const detail = pick<HTMLElement>(root, '[data-testid="harness-item-detail"]');
            const between = detail?.querySelector<HTMLElement>(':scope > [data-harness-consequence]');
            const head = detail?.firstElementChild as HTMLElement | null;
            const chain = between?.nextElementSibling as HTMLElement | null;
            const sources = [head, between, chain].filter((node): node is HTMLElement => Boolean(node));
            if (detail && head && between) lift(sources, detail, tone, T, drop, latest);
          } else {
            const diff = pick<HTMLElement>(root, '[data-testid="harness-drift-diff"]');
            const container = diff?.parentElement;
            if (diff && container) lift([diff], container, tone, T, drop, latest);
          }
        },
      });
    });
    return list.sort((a, b) => a.at - b.at);
  }

  function reset() {
    for (const track of tracks) track.anim?.cancel();
    tracks = [];
    segments = [];
    presses = [];
    pointerHome = null;
    for (const node of [...layer.querySelectorAll('[data-film-node="clone"], [data-film-node="card"]')]) node.remove();
    scrim.style.opacity = '0';
    ring.style.opacity = '0';
    host.remount();
    cues = buildCues();
    next = 0;
    last = -1;
  }

  function run(T: number) {
    while (next < cues.length && cues[next]!.at <= T) {
      const cue = cues[next]!;
      next += 1;
      place(cue.at);
      cue.run(cue.at);
    }
    place(T);
    drawPointer(T);
    last = T;
  }

  let started = false;

  return {
    at(T) {
      if (!started || T < last - 1) reset();
      started = true;
      run(T);
    },
    seek(T) {
      started = true;
      reset();
      run(T);
    },
    dispose() {
      for (const track of tracks) track.anim?.cancel();
      tracks = [];
    },
  };
}
