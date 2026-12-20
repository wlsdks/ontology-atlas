import { expect, test, type Page } from "@playwright/test";

import { waitForAnimationsDone } from "./settle";
import { CLAUDE, CLAUDE_LATER, NOW_S, bridgeCalls, lock, main, openWorkStatus, room, row, setRows, setSessions, showWorktreesWithoutAgent, working, type Activity } from "./work-status-bridge";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

/**
 * Work status in the app, with the native reads stubbed: the rooms a person sees for a
 * repository's worktrees, the shelf's list, a merge reaching the shelf, and the empty building.
 */

const SIX = [
  main,
  working("feat/library-stage", CLAUDE),
  working("feat/work-status-rooms", CLAUDE_LATER),
  row("feat/map-light", { agentProcesses: [{ pid: 301, tool: "codex", startedAt: NOW_S - 3600 }] }),
  row("feat/harness-tab", { lock: { ...lock(CLAUDE), state: "stale", pid: 999 } }),
  row("fix/old-topic", { lastCommitAt: NOW_S - 9 * 86400 }),
  row("fix/rail-tooltip", { standing: "merged", ahead: 0 }),
];

/** One checkout where several Claude Code sessions work at once, each one program. */
const LIVE = "feat/live-lines";
const LIVE_ID = "feat-live-lines";
const pidOf = (index: number) => 501 + index;
const checkout = (count: number) => row(LIVE, {
  lock: lock({ pid: pidOf(0), start: NOW_S - 3600 }),
  agentProcesses: Array.from({ length: count }, (_, index) => ({ pid: pidOf(index), tool: "claudeCode", startedAt: NOW_S - 3600 + index * 60 })),
});
/** Forty characters of Hangul with spaces, as Claude Code's desktop app names a session. */
const HANGUL_NAME = "작업 상태 화면에서 세션 이름을 한 줄로 보여 주는 일을 하는 긴 이름의 세션".slice(0, 40);
const PLANTED = "ATLAS_PLANTED_7f3c";
/** Longer than any line, with a line break and a direction override that must never reach the screen. */
const PLANTED_NAME = `${PLANTED}${"x".repeat(500)}\n‮tail`;
/** What the session list says of each session: the second has no name, the third a Hangul one. */
const said = (count: number, states: string[], firstName = "live-lines-a1") => Array.from({ length: count }, (_, index) => ({
  worktreeId: LIVE_ID,
  pid: pidOf(index),
  state: states[index],
  ...(index === 1 ? {} : { name: index === 0 ? firstName : index === 2 ? HANGUL_NAME : `live-lines-${index}x` }),
}));

/**
 * Session words that wrap onto a second line, or whose visible box reaches past their room or panel:
 * text an ancestor cuts with an ellipsis is measured by that ancestor's box.
 */
function spills(page: Page) {
  return page.evaluate(() => {
    const parts = [...document.querySelectorAll<HTMLElement>("[data-testid=work-session-line], [data-testid=work-room-who], [data-testid=work-room-status], [data-testid=work-room-sessions-more]")];
    return parts.filter((part) => !part.closest("[data-face-leaving]")).flatMap((part) => {
      const frame = part.closest("[data-testid=work-room], [data-testid=work-room-panel]");
      if (!frame) return [];
      let clip: HTMLElement = part;
      for (let node: HTMLElement | null = part; node && node !== frame; node = node.parentElement) {
        if (getComputedStyle(node).overflowX !== "visible") {
          clip = node;
          break;
        }
      }
      const box = clip.getBoundingClientRect();
      const bounds = frame.getBoundingClientRect();
      const style = getComputedStyle(part);
      const lineHeight = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.4;
      const wraps = part.getBoundingClientRect().height > Math.max(lineHeight, Number.parseFloat(style.minHeight) || 0) * 1.5;
      const past = box.left < bounds.left - 0.5 || box.right > bounds.right + 0.5;
      return wraps || past ? [`${part.dataset.testid}: ${part.textContent?.slice(0, 40)} (${Math.round(box.width)}x${Math.round(box.height)})`] : [];
    });
  });
}

/** Commit subjects are anyone's text: one past the monitor's width, Korean, and an emoji. */
const LONG_SUBJECT = `feat(work-status): ${"show what each worktree is doing, in words a person reads at a glance, ".repeat(3)}`.slice(0, 200);
const ACTIVITY: Activity = {
  "feat-library-stage": {
    commits: [
      { hash: "a1b2c3d", subject: LONG_SUBJECT, at: NOW_S - 120 },
      { hash: "b2c3d4e", subject: "fix(library): 첫 화면 문구를 짧게 🚀", at: NOW_S - 900 },
      { hash: "f6a7b8c", subject: "test(library): the first screen's copy", at: NOW_S - 3600 },
    ],
    uncommitted: 3,
    latestFile: "src/views/library/LibraryPage.tsx",
    onBase: false,
    files: [
      // A minute and a half back, so the bezel reads in minutes however long ago this file was loaded.
      { path: "src/views/library/LibraryPage.tsx", changedAt: NOW_S - 90 },
      { path: "src/features/library/model/use-library-model.ts", changedAt: NOW_S - 600 },
      { path: "messages/ko/library.json", changedAt: NOW_S - 7200 },
    ],
  },
  "feat-work-status-rooms": { commits: [], uncommitted: 12, latestFile: "src\\widgets\\work-tracks\\ui\\LargeRoom.tsx", onBase: false, files: [{ path: "src/widgets/work-tracks/ui/LargeRoom.tsx", changedAt: NOW_S - 30 }] },
  "feat-map-light": { commits: [{ hash: "c3d4e5f", subject: "design(map): 빛 레이어를 부드럽게 ✨", at: NOW_S - 300 }], uncommitted: 0, latestFile: null, onBase: false, files: [] },
  "fix-rail-copy": { commits: [{ hash: "d4e5f60", subject: "fix: 레일 툴팁 문구 🧭", at: NOW_S - 600 }], uncommitted: 0, latestFile: null, onBase: false, files: [] },
};

/** Three running rooms fill one stage row; four worktrees no session holds wait as mini rooms. */
const SWAP = [
  main,
  working("feat/library-stage", CLAUDE),
  working("feat/work-status-rooms", CLAUDE_LATER),
  row("feat/map-light", { agentProcesses: [{ pid: 301, tool: "codex", startedAt: NOW_S - 3600 }] }),
  ...["feat/idle-one", "feat/idle-two", "fix/idle-three", "fix/idle-four"].map((branch) => row(branch)),
];

interface PaintFrame {
  /** The most visible copies any one room had: its faces, and a copy on its way out. */
  copies: number;
  /** Pairs of rooms showing content whose boxes overlap. */
  overlaps: number;
  /** For each stage room drawn before the change: whether its box's centre is covered by some room. */
  covered: boolean[];
  litGhost: boolean;
  /** The frame's own time, the clock its animations run on, in milliseconds. */
  time: number;
  /** Room names showing on the stage, so it never reads as empty: a name tag, or the branch plaque a room carries while it travels as its wall. */
  tags: number;
  /** How much of each room's content shows: its faces and each of their fading parts, by room. */
  content: Record<string, number>;
  /** Per room: how much of its name tag shows inside its plate. */
  held: Record<string, number>;
  /** Parts drawn past their room's plate while they show. */
  spills: string[];
  /** The thickest and thinnest hue edge any room draws: it stays 3 px however its wall scales. */
  edges: [number, number];
  /** Where each room's plate is drawn: x, y, width and height. */
  boxes: Record<string, [number, number, number, number]>;
}

/**
 * Samples every frame from now on. A room is drawn by its plate; its content is any face with
 * opacity. Before the change it notes the stage boxes, so a slot one room hands to another can be
 * checked for a frame of bare background.
 */
async function startPaintSampler(page: Page) {
  await page.evaluate(() => {
    const rooms = () => [...document.querySelectorAll<HTMLElement>("[data-testid=work-building] [data-room-key], [data-testid=work-building] [data-ghost-key]")];
    const keyOf = (element: HTMLElement) => element.dataset.roomKey ?? element.dataset.ghostKey ?? "";
    const plateOf = (element: HTMLElement) => element.querySelector(":scope > [data-room-plate]")!.getBoundingClientRect();
    const shown = (element: HTMLElement) => Number(getComputedStyle(element).opacity);
    const content = (element: HTMLElement) =>
      [...element.querySelectorAll<HTMLElement>(":scope > [data-room-face]")].map((face) => Number(getComputedStyle(face).opacity) * shown(element));
    const slots = rooms().filter((element) => element.dataset.roomSize === "large").map((element) => {
      const box = plateOf(element);
      return { key: keyOf(element), x: box.x + box.width / 2, y: box.y + box.height / 2, box: [box.x, box.y, box.width, box.height] };
    });
    const SAMPLED_MS = 15_000;
    const frames: PaintFrame[] = [];
    Object.assign(window, { __paint: { frames, slots } });
    let lastTime = Number.NaN;
    let firstTime = Number.NaN;
    const sample = () => {
      // The clock the rooms' animations read, so a frame is timed by what it shows. A callback that
      // comes before that clock moves on shows the last frame again, and is not a frame.
      const frameTime = Number(document.timeline.currentTime);
      if (frameTime === lastTime) {
        requestAnimationFrame(sample);
        return;
      }
      lastTime = frameTime;
      if (Number.isNaN(firstTime)) firstTime = frameTime;
      const all = rooms();
      const copies = new Map<string, number>();
      for (const element of all) copies.set(keyOf(element), (copies.get(keyOf(element)) ?? 0) + content(element).filter((value) => value > 0.05).length);
      const showing = all.filter((element) => content(element).some((value) => value > 0.05)).map(plateOf);
      let overlaps = 0;
      for (let i = 0; i < showing.length; i += 1) {
        for (let j = i + 1; j < showing.length; j += 1) {
          const a = showing[i], b = showing[j];
          const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (w > 2 && h > 2) overlaps += 1;
        }
      }
      const covered = slots.map((slot) => all.some((element) => {
        if (shown(element) < 0.5) return false;
        const box = plateOf(element);
        return slot.x >= box.left && slot.x <= box.right && slot.y >= box.top && slot.y <= box.bottom;
      }));
      const litGhost = all.some((element) => element.dataset.ghostKey !== undefined && element.querySelector("[data-dark]")?.getAttribute("data-dark") === "false");
      const building = document.querySelector("[data-testid=work-building]");
      const seen = (element: Element) => {
        let value = 1;
        for (let node: Element | null = element; node && node !== building; node = node.parentElement) value *= Number(getComputedStyle(node).opacity);
        return value;
      };
      const tags = [...document.querySelectorAll("[data-testid=work-building] :is([data-room-tag], [data-room-plaque])")].filter((tag) => seen(tag) > 0.5).length;
      const visible: Record<string, number> = {};
      for (const element of all) {
        const faces = [...element.querySelectorAll(":scope > [data-room-face]")];
        visible[`${keyOf(element)}:face`] = Math.max(visible[`${keyOf(element)}:face`] ?? 0, ...faces.map(seen));
        for (const face of faces) {
          face.querySelectorAll("[data-room-part]").forEach((part, index) => {
            const name = `${keyOf(element)}:part${index}`;
            visible[name] = Math.max(visible[name] ?? 0, seen(part));
          });
        }
      }
      const held: Record<string, number> = {};
      const spills: string[] = [];
      for (const element of all) {
        const plate = plateOf(element);
        const inside = (rect: DOMRect) => {
          const w = Math.min(rect.right, plate.right) - Math.max(rect.left, plate.left);
          const h = Math.min(rect.bottom, plate.bottom) - Math.max(rect.top, plate.top);
          return rect.width * rect.height > 0 ? (Math.max(0, w) * Math.max(0, h)) / (rect.width * rect.height) : 0;
        };
        held[keyOf(element)] = Math.max(0, ...[...element.querySelectorAll<HTMLElement>(":scope > [data-room-face] [data-room-tag]")].map((figure) => seen(figure) * inside(figure.getBoundingClientRect())));
        element.querySelectorAll<HTMLElement>(":scope > [data-room-face] [data-room-part]").forEach((part) => {
          const rect = part.getBoundingClientRect();
          if (seen(part) > 0.05 && rect.width > 0 && (rect.right > plate.right + 2 || rect.bottom > plate.bottom + 2 || rect.left < plate.left - 2 || rect.top < plate.top - 2)) spills.push(keyOf(element));
        });
      }
      const thickness = all.flatMap((element) => [...element.querySelectorAll(":scope > [data-room-edge]")].map((edge) => edge.getBoundingClientRect().height));
      const edges: [number, number] = [Math.max(3, ...thickness), Math.min(3, ...thickness)];
      const boxes: Record<string, [number, number, number, number]> = {};
      for (const element of all) {
        if (element.dataset.roomKey === undefined) continue;
        const plate = plateOf(element);
        boxes[keyOf(element)] = [plate.x, plate.y, plate.width, plate.height];
        // The cart is drawn as a box too, so its crates riding into the hatch are held to the same glide.
        const face = [...element.querySelectorAll(":scope > [data-room-face]")].sort((a, b) => seen(b) - seen(a))[0];
        const cart = face?.querySelector("[data-testid=work-room-cart]");
        if (cart && seen(cart) > 0.5) {
          const box = cart.getBoundingClientRect();
          boxes[`cart:${keyOf(element)}`] = [box.x, box.y, box.width, box.height];
        }
      }
      frames.push({ copies: Math.max(0, ...copies.values()), overlaps, covered, litGhost, time: frameTime, tags, content: visible, held, spills, edges, boxes });
      // By time, not by frames: a fixed frame count ends a 120 Hz display's sampling in half the time of a 60 Hz one.
      if (frameTime - firstTime < SAMPLED_MS) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
}

/** Every frame since the sampler started: one copy per room, no overlapping content, no bare handed-over slot. */
async function expectCleanPaint(page: Page, { slots: handed = 0 } = {}) {
  const { frames, handedOver } = await page.evaluate(() => {
    const paint = (window as unknown as { __paint: { frames: PaintFrame[]; slots: { key: string; box: number[] }[] } }).__paint;
    const now = [...document.querySelectorAll<HTMLElement>("[data-testid=work-building] [data-room-key][data-room-size=large]")].map((element) => {
      const box = element.querySelector(":scope > [data-room-plate]")!.getBoundingClientRect();
      return { key: element.dataset.roomKey!, box: [box.x, box.y, box.width, box.height] };
    });
    const present = new Set([...document.querySelectorAll<HTMLElement>("[data-room-key]")].map((element) => element.dataset.roomKey));
    // A slot is handed over when another room stands in the same box now and its old room is still here.
    const handedOver = paint.slots.flatMap((slot, index) =>
      present.has(slot.key) && now.some((other) => other.key !== slot.key && other.box.every((value, axis) => Math.abs(value - slot.box[axis]) < 2)) ? [index] : []);
    return { frames: paint.frames, handedOver };
  });
  expect(frames.length).toBeGreaterThan(60);
  expect(handedOver).toHaveLength(handed);
  expect.soft(frames.filter((frame) => frame.copies > 1).length, "frames with two copies of one room").toBe(0);
  expect.soft(frames.filter((frame) => frame.overlaps > 0).length, "frames where rooms overlap").toBe(0);
  expect.soft(frames.filter((frame) => handedOver.some((index) => !frame.covered[index])).length, "frames with a bare slot").toBe(0);
  expect.soft(frames.filter((frame) => frame.litGhost).length, "frames where a leaving room is lit").toBe(0);
  expect.soft(frames.filter((frame) => frame.tags === 0).length, "frames with no room name on the stage").toBe(0);
  // A room's name tag leaves by fading, never from one frame to the next.
  const pops = frames.slice(1).flatMap((frame, index) => Object.entries(frames[index].held)
    .filter(([key, before]) => frame.time - frames[index].time <= 40 && before > 0.5 && key in frame.held && frame.held[key] < 0.1)
    .map(([key]) => `${key} at ${Math.round(frame.time - frames[0].time)}ms`));
  expect.soft(pops.slice(0, 4), "rooms whose content vanished in one frame").toEqual([]);
  expect.soft([...new Set(frames.flatMap((frame) => frame.spills))], "rooms drawing parts past their plate").toEqual([]);
  // Content fades, never cuts: within any 40 ms, one frame of a 25 fps recording, it loses at most 0.35.
  const cuts: string[] = [];
  frames.forEach((frame, index) => {
    for (let later = index + 1; later < frames.length && frames[later].time - frame.time <= 40; later += 1) {
      for (const [name, value] of Object.entries(frame.content)) {
        const drop = value - (frames[later].content[name] ?? 0);
        if (drop > 0.35) cuts.push(`${name} ${value.toFixed(2)}→${(frames[later].content[name] ?? 0).toFixed(2)} at ${Math.round(frame.time - frames[0].time)}ms`);
      }
    }
  });
  expect.soft([...new Set(cuts)].slice(0, 6), "content that cut instead of fading").toEqual([]);
  expect.soft(frames.filter((frame) => frame.edges[0] > 3.5 || frame.edges[1] < 2.5).length, "frames where a hue edge scaled with its wall").toBe(0);
}

/**
 * Every room glides: no frame moves a room far more than the frames before it did (a jump, or a
 * restart from where it began), and no room turns back on its path while it moves.
 */
async function expectSmoothMotion(page: Page) {
  const frames = await page.evaluate(() => (window as unknown as { __paint: { frames: PaintFrame[] } }).__paint.frames);
  const jumps: string[] = [];
  const reversals: string[] = [];
  const keys = new Set(frames.flatMap((frame) => Object.keys(frame.boxes)));
  for (const key of keys) {
    // Speeds, in px per ms, so a dropped frame is a longer step at the same speed, not a jump.
    const steps: { dx: number; dy: number; size: number; at: number; dt: number }[] = [];
    for (let index = 1; index < frames.length; index += 1) {
      const [a, b] = [frames[index - 1].boxes[key], frames[index].boxes[key]];
      if (!a || !b) continue;
      const dt = Math.max(1, frames[index].time - frames[index - 1].time);
      steps.push({ dx: b[0] - a[0], dy: b[1] - a[1], size: Math.max(Math.abs(b[2] - a[2]), Math.abs(b[3] - a[3])), at: Math.round(frames[index].time - frames[0].time), dt });
    }
    const speed = (step: (typeof steps)[number]) => Math.max(Math.hypot(step.dx, step.dy), step.size) / step.dt;
    steps.forEach((step, index) => {
      const before = Math.max(0, ...steps.slice(Math.max(0, index - 3), index).map(speed));
      const after = steps[index + 1] ? speed(steps[index + 1]) : 0;
      // A jump is a one-step spike: over 3 px/ms (50 px a frame) and 2.5 times both the steps before and the
      // step after. An ease that keeps its speed into the next frame is acceleration, not a cut.
      if (speed(step) > Math.max(3, 2.5 * before, 2.5 * after)) jumps.push(`${key} ${speed(step).toFixed(1)}px/ms at ${step.at}ms after ${before.toFixed(1)}px/ms`);
      const previous = steps[index - 1];
      if (previous && Math.hypot(previous.dx, previous.dy) > 2 && Math.hypot(step.dx, step.dy) > 2 && previous.dx * step.dx + previous.dy * step.dy < -0.5 * Math.hypot(previous.dx, previous.dy) * Math.hypot(step.dx, step.dy)) {
        reversals.push(`${key} at ${step.at}ms`);
      }
    });
  }
  expect.soft(jumps.slice(0, 6), "rooms that jumped").toEqual([]);
  expect.soft(reversals.slice(0, 6), "rooms that turned back").toEqual([]);
  expect.soft(movesOf(frames).flatMap(spikesIn).slice(0, 6), "steps far faster than the rest of their move").toEqual([]);
  expect.soft(stopsBetween(movesOf(frames)).slice(0, 6), "moves that stopped and set off again").toEqual([]);
  expect.soft(movesOf(frames).flatMap(dipsIn).slice(0, 6), "moves that all but stopped midway").toEqual([]);
}

interface Step { speed: number; at: number; px: number }
interface Move { key: string; steps: Step[] }

/**
 * Each room's and cart's moves: runs of frames in which it travels, in px per ms, so a dropped frame
 * is no spike. One still frame inside a run is a late frame that repeated the last one, not a stop:
 * its time goes to the next step. Two still frames end the run.
 */
function movesOf(frames: PaintFrame[]): Move[] {
  const moves: Move[] = [];
  for (const key of new Set(frames.flatMap((frame) => Object.keys(frame.boxes)))) {
    let run: Step[] = [];
    let still = 0;
    let carried = 0;
    for (let index = 1; index <= frames.length; index += 1) {
      const [a, b] = [frames[index - 1]?.boxes[key], frames[index]?.boxes[key]];
      const px = a && b ? Math.max(...a.map((value, side) => Math.abs((b[side] ?? value) - value)), Math.hypot(b[0] - a[0], b[1] - a[1])) : 0;
      const dt = index < frames.length ? Math.max(1, frames[index].time - frames[index - 1].time) : 1;
      if (px / dt > 0.02) {
        if (still > 1 && run.length > 0) {
          moves.push({ key, steps: run });
          run = [];
        }
        run.push({ speed: px / (dt + (still === 1 ? carried : 0)), at: Math.round(frames[index].time - frames[0].time), px });
        still = 0;
        carried = 0;
      } else {
        still += 1;
        carried += dt;
      }
    }
    if (run.length > 0) moves.push({ key, steps: run });
  }
  return moves;
}

/**
 * A step more than three times the median step of its own move and twice the mean of the steps either
 * side of it: a jump inside a glide. A smooth peak, like the middle of a long ease, stands level with
 * its neighbours and is no jump; a late frame is timed by its own interval, so it is none either.
 */
function spikesIn({ key, steps }: Move): string[] {
  if (steps.length < 5) return [];
  const median = [...steps].map((step) => step.speed).sort((a, b) => a - b)[Math.floor(steps.length / 2)];
  return steps.flatMap((step, index) => {
    const near = [steps[index - 1], steps[index + 1]].filter((other): other is Step => other !== undefined);
    const around = near.reduce((sum, other) => sum + other.speed, 0) / near.length;
    return step.speed > 3 * median && step.speed > 2 * around && step.speed > 0.5 ? [`${key} ${step.speed.toFixed(2)}px/ms at ${step.at}ms, median ${median.toFixed(2)}`] : [];
  });
}

/**
 * A step slower than 15% of its move's peak between the first and the last step that reach half of
 * it: a move that all but stops midway, which reads as two moves. Paces are read over neighbours,
 * as for spikes, so one uneven frame is no dip.
 */
function dipsIn(move: Move): string[] {
  if (move.steps.length < 5) return [];
  const paces = pacesOf(move.steps);
  const peak = Math.max(...paces);
  const [first, last] = [paces.findIndex((pace) => pace >= peak / 2), paces.findLastIndex((pace) => pace >= peak / 2)];
  return move.steps.flatMap((step, index) => index > first && index < last && paces[index] < 0.15 * peak ? [`${move.key} ${paces[index].toFixed(2)}px/ms at ${step.at}ms, peak ${peak.toFixed(2)}`] : []);
}

/** Each step's pace over it and its neighbours. */
function pacesOf(steps: Step[]): number[] {
  const dt = (step: Step) => step.px / step.speed;
  return steps.map((_, index) => {
    const near = steps.slice(Math.max(0, index - 1), index + 2);
    return near.reduce((sum, step) => sum + step.px, 0) / near.reduce((sum, step) => sum + dt(step), 0);
  });
}

/** A move that comes to rest and sets off again within 400 ms: two motions where one curve was meant. */
function stopsBetween(moves: Move[]): string[] {
  const travelled = (move: Move) => move.steps.reduce((sum, step) => sum + step.px, 0);
  const stops: string[] = [];
  for (const move of moves) {
    for (const next of moves) {
      if (next === move || next.key !== move.key) continue;
      const gap = next.steps[0].at - move.steps.at(-1)!.at;
      if (gap > 0 && gap <= 400 && travelled(move) > 8 && travelled(next) > 8) stops.push(`${move.key} stopped at ${move.steps.at(-1)!.at}ms and set off at ${next.steps[0].at}ms`);
    }
  }
  return stops;
}

test.describe("work status rooms", () => {
  // The rooms run clean: no console error or warning in any test.
  const noise: string[] = [];
  test.beforeEach(({ page }) => {
    noise.length = 0;
    page.on("console", (message) => { if (message.type() === "error" || message.type() === "warning") noise.push(`${message.type()}: ${message.text()}`); });
    page.on("pageerror", (error) => noise.push(`pageerror: ${error.message}`));
  });
  test.afterEach(() => {
    expect(noise.filter((text) => !/was preloaded using link preload but not used|You have Reduced Motion enabled/.test(text)), "console errors and warnings").toEqual([]);
  });

  test("puts work on the stage, keeps a left lock small, rings the room an alert points to and lists the rest on the shelf", async ({ page }) => {
    await openWorkStatus(page, SIX);
    await showWorktreesWithoutAgent(page);

    await expect(page.getByTestId("work-room")).toHaveCount(4);
    // What a person sees: the three rooms at work drawn large, the left lock a fraction of their size.
    const height = async (branch: string) => (await room(page, branch).boundingBox())?.height ?? 0;
    const mini = await height("feat/harness-tab");
    expect(mini, "the left lock is not drawn").toBeGreaterThan(0);
    for (const branch of ["feat/library-stage", "feat/work-status-rooms", "feat/map-light"]) {
      expect(await height(branch), `${branch} is not drawn larger than the left lock`).toBeGreaterThan(mini * 1.5);
    }
    await expect(room(page, "feat/library-stage")).toContainText("Claude Code 1");
    await expect(room(page, "feat/work-status-rooms")).toContainText("Claude Code 2");

    // The cleanup alert draws a ring round the room it names, and round no other.
    const ring = (branch: string) => room(page, branch).evaluate((element) => getComputedStyle(element, "::after").borderTopWidth);
    await page.getByTestId("work-status-alert-cleanup").click();
    await expect.poll(() => ring("feat/harness-tab"), { message: "no ring round the room the alert names" }).toBe("3px");
    expect(await ring("feat/library-stage"), "a ring round a room the alert does not name").not.toBe("3px");

    await page.getByTestId("work-shelf-untouched").click();
    const list = page.getByTestId("work-shelf-list");
    await expect(list).toContainText("fix/old-topic");
    await page.keyboard.press("Escape");
    await expect(list).toBeHidden();
  });

  test("keeps one painted copy of each room, apart from the others, while a merge and a rise move them", async ({ page }) => {
    // A full cart, so the crates riding into the hatch are a row long enough to show a jump.
    await openWorkStatus(page, SIX.map((entry) => entry.branch === "feat/library-stage" ? { ...entry, ahead: 7 } : entry));
    await showWorktreesWithoutAgent(page);
    await expect(room(page, "feat/library-stage")).toHaveAttribute("data-room-size", "large");
    await startPaintSampler(page);
    await setRows(page, [
      ...SIX.filter((entry) => entry.branch !== "feat/library-stage" && entry.branch !== "feat/harness-tab"),
      row("feat/library-stage", { standing: "merged", ahead: 0 }),
      working("feat/harness-tab", CLAUDE),
    ]);
    await expect(room(page, "feat/library-stage")).toHaveCount(0, { timeout: 10_000 });
    await expect(room(page, "feat/harness-tab")).toHaveAttribute("data-room-size", "large");
    await waitForAnimationsDone(page.getByTestId("work-building"));
    await expectCleanPaint(page);
    await expectSmoothMotion(page);
  });

  test("lights a merged room once in success, and runs nothing once it has gone", async ({ page }) => {
    await openWorkStatus(page, SIX);
    await showWorktreesWithoutAgent(page);
    const merging = room(page, "feat/library-stage");
    await expect(merging).toHaveAttribute("data-room-size", "large");
    await waitForAnimationsDone(page.getByTestId("work-building"));
    await expect(page.getByTestId("work-room-complete")).toHaveCount(0);

    await setRows(page, SIX.map((entry) => entry.branch === "feat/library-stage" ? row("feat/library-stage", { standing: "merged", ahead: 0 }) : entry));
    await expect(merging.getByTestId("work-room-complete")).toHaveCount(1);
    await expect(page.getByTestId("work-room-complete"), "completions on the page").toHaveCount(1);
    expect(await merging.getByTestId("work-room-complete").evaluate((rim) => rim.getAnimations().map((animation) => (animation as CSSAnimation).animationName)), "the completion's flare").toEqual([expect.stringContaining("roomCompleteFlare")]);

    await expect(merging).toHaveCount(0, { timeout: 10_000 });
    await waitForAnimationsDone(page.getByTestId("work-building"));
    expect(await page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === "running").length), "animations running once the merge has played").toBe(0);
  });

  test("under reduced motion moves a merged room to the shelf at once, with no light running", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openWorkStatus(page, SIX);
    await showWorktreesWithoutAgent(page);
    const merging = room(page, "feat/library-stage");
    await expect(merging).toHaveAttribute("data-room-size", "large");
    await setRows(page, SIX.map((entry) => entry.branch === "feat/library-stage" ? row("feat/library-stage", { standing: "merged", ahead: 0 }) : entry));
    await expect(merging).toHaveCount(0);
    await expect(page.getByTestId("work-shelf-merged")).toContainText("2");
    await expect(page.getByTestId("work-room-complete")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === "running").length), { message: "animations running under reduced motion" }).toBe(0);
  });

  test("hands a stage slot from a room that stops to one that starts without a bare frame", async ({ page }) => {
    await openWorkStatus(page, SWAP);
    await showWorktreesWithoutAgent(page);
    await expect(room(page, "feat/library-stage")).toHaveAttribute("data-room-size", "large");
    await expect(room(page, "feat/idle-one")).toHaveAttribute("data-room-size", "mini");
    await startPaintSampler(page);
    await setRows(page, SWAP.map((entry) =>
      entry.branch === "feat/library-stage" ? row("feat/library-stage")
        : entry.branch === "feat/idle-one" ? working("feat/idle-one", CLAUDE) : entry));
    await expect(room(page, "feat/idle-one")).toHaveAttribute("data-room-size", "large", { timeout: 10_000 });
    await expect(room(page, "feat/library-stage")).toHaveAttribute("data-room-size", "mini");
    await waitForAnimationsDone(page.getByTestId("work-building"));
    await expectCleanPaint(page, { slots: 1 });
    await expectSmoothMotion(page);
  });

  test("retargets mid-sequence when the next update lands before the last one finished", async ({ page }) => {
    await openWorkStatus(page, SWAP);
    await showWorktreesWithoutAgent(page);
    await expect(room(page, "feat/library-stage")).toHaveAttribute("data-room-size", "large");
    await startPaintSampler(page);
    const first = SWAP.map((entry) =>
      entry.branch === "feat/library-stage" ? row("feat/library-stage")
        : entry.branch === "feat/idle-one" ? working("feat/idle-one", CLAUDE) : entry);
    await setRows(page, first);
    // The first update is read and drawn: its sequence starts.
    await expect(room(page, "feat/idle-one")).toHaveAttribute("data-room-size", "large", { timeout: 10_000 });
    // Git says something new 150 ms into the sequence; the page reads it on its next tick, mid-sequence.
    // measurement window: the next update must land 150 ms into the running sequence, the gap the owner set.
    await page.waitForTimeout(150);
    const second = first.map((entry) => entry.branch === "feat/idle-two" ? working("feat/idle-two", CLAUDE_LATER) : entry);
    await page.evaluate((rows) => {
      const target = window as unknown as { __workStatusRowsWhen: (rows: unknown, when: () => boolean) => void; __readMidSequence?: boolean };
      // Whether a room's own sequence still plays when the page reads it: a finite animation on a room.
      target.__workStatusRowsWhen(rows, () => {
        target.__readMidSequence = document.querySelector("[data-testid=work-building]")!.getAnimations({ subtree: true }).some((animation) =>
          animation.playState === "running" && Number.isFinite(Number(animation.effect?.getComputedTiming().endTime))
          && (animation.effect as KeyframeEffect | null)?.target?.closest("[data-room-key]") !== null);
        return true;
      });
    }, second);
    await expect(room(page, "feat/idle-two")).toHaveAttribute("data-room-size", "large", { timeout: 10_000 });
    expect(await page.evaluate(() => (window as unknown as { __readMidSequence?: boolean }).__readMidSequence), "the next update was read while the first sequence played").toBe(true);
    await waitForAnimationsDone(page.getByTestId("work-building"));
    // A second rise reflows the stage, so no stage box ends up handed over whole.
    await expectCleanPaint(page);
    await expectSmoothMotion(page);
  });

  test("lists the files a worktree is changing beside its commits, and opens the room panel on a press", async ({ page }) => {
    await page.setViewportSize({ width: 2000, height: 1245 });
    const base = { ...main, agentProcesses: [{ pid: 77, tool: "claudeCode", startedAt: NOW_S - 3600 }] };
    const onBase = { commits: [{ hash: "0a1b2c3", subject: "chore: the base branch's own newest commit", at: NOW_S - 60 }], uncommitted: 0, latestFile: null, onBase: true, files: [] };
    await openWorkStatus(page, [base, ...SIX.slice(1)], { ...ACTIVITY, main: onBase });

    // A screen wide enough names each uncommitted file with its folder, newest first.
    const files = room(page, "feat/library-stage").getByTestId("work-room-files").locator("li");
    await expect(files).toHaveCount(3);
    const newest = files.and(page.locator("[data-place='0']"));
    await expect(newest).toContainText("LibraryPage.tsx");
    await expect(newest).toContainText("src/views/library");
    await expect(newest).toContainText(/\d+ minutes? ago/);
    // The room standing on the base branch lists that branch's own commits, and says so.
    const baseRoom = page.locator("[data-room-key='main']");
    await expect(baseRoom.getByTestId("work-room-monitor")).toContainText("Recent commits");
    await expect(baseRoom.getByTestId("work-room-monitor")).toContainText("the base branch's own newest commit");

    const press = room(page, "feat/library-stage").locator("[data-room-press]");
    await press.click();
    const panel = page.getByTestId("work-room-panel");
    await expect(panel).toBeVisible();
    await expect(press).toHaveAttribute("aria-expanded", "true");
    await expect(panel.getByTestId("work-room-panel-now")).toContainText("Claude Code 1");
    await expect(panel.getByTestId("work-room-panel-files")).toContainText("use-library-model.ts");
    await expect(panel.getByTestId("work-room-panel-path")).toContainText("feat-library-stage");
    // Another room's press hands the panel over; Escape, pressed at once, closes it and returns focus to that room.
    const other = room(page, "feat/map-light").locator("[data-room-press]");
    await other.click();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(other).toBeFocused();
    await expect(other).toHaveAttribute("aria-expanded", "false");
  });

  test("lines up one, three and seven sessions of one checkout, waiting first, each on one line", async ({ page }) => {
    await openWorkStatus(page, [main, checkout(1)], {}, { width: 1512, height: 945 });
    const lines = room(page, LIVE);
    await setSessions(page, said(1, ["working"]));
    // One session: its own name on the bezel, its tool and number beside it.
    const who = lines.getByTestId("work-room-who");
    await expect(who).toContainText("live-lines-a1");
    await expect(who).toContainText("Claude Code 1");
    await expect(lines.getByTestId("work-room-sessions")).toHaveCount(0);

    await setRows(page, [main, checkout(3)]);
    await setSessions(page, said(3, ["replied", "working", "waitingApproval"]));
    const shown = lines.getByTestId("work-room-sessions").getByTestId("work-session-line");
    await expect(shown).toHaveCount(3);
    await expect(shown.first()).toContainText("Waiting for your approval");
    await expect(shown.first()).toContainText(HANGUL_NAME);
    await expect(who).toHaveText("3 sessions");
    // The session the list gives no name reads by its tool and number.
    await expect(shown.getByTestId("work-session-line-name").filter({ hasText: /^Claude Code \d$/ })).toHaveCount(1);
    expect(await spills(page), "session lines that wrap or overflow at 1512 px").toEqual([]);

    await setRows(page, [main, checkout(7)]);
    await setSessions(page, said(7, ["working", "working", "replied", "waitingAnswer", "working", "replied", "working"]));
    await expect(lines.getByTestId("work-room-sessions-more")).toHaveText("and 4 more sessions");
    await expect(shown).toHaveCount(3);
    await expect(shown.first()).toContainText("Waiting for your answer");
    await lines.locator("[data-room-press]").click();
    await expect(page.getByTestId("work-room-panel-sessions").getByTestId("work-session-line")).toHaveCount(7);
    expect(await spills(page), "session lines that wrap or overflow in the panel").toEqual([]);
  });

  test("opens Needs input from a waiting room's state words, and its panel from the rest of the room", async ({ page }) => {
    await openWorkStatus(page, [main, checkout(1)], {}, { width: 1440, height: 900 });
    await setSessions(page, said(1, ["waitingApproval"]));
    const waiting = room(page, LIVE);
    await expect(waiting.getByTestId("work-room-wait")).toHaveText("Waiting for your approval");
    // The room's own button covers the face; a press elsewhere on it still opens the room's panel.
    await waiting.locator("[data-room-press]").click({ position: { x: 40, y: 40 } });
    await expect(page.getByTestId("work-room-panel-sessions")).toBeVisible();
    // Pressed where a person sees them, the words reach the link rather than the button under them:
    // the page leaves Agents (this harness opens no folder, so Needs input sends it on to the start).
    await expect(waiting.getByTestId("work-room-wait")).toHaveAttribute("href", "/en/for-you/");
    await waiting.getByTestId("work-room-wait").click();
    await expect(page).not.toHaveURL(/\/work-status\//);
  });

  test("keeps a session's name to one short line on the screen alone, and drops it at the names switch", async ({ page }) => {
    const logged: string[] = [];
    page.on("console", (message) => logged.push(message.text()));
    await openWorkStatus(page, [main, checkout(1)]);
    await setSessions(page, said(1, ["working"], PLANTED_NAME));
    const name = room(page, LIVE).getByTestId("work-room-who");
    await expect(name).toContainText(PLANTED);
    const shown = await name.locator(":scope > span").first().textContent() ?? "";
    expect([...shown].length, "characters of the shown name").toBeLessThanOrEqual(60);
    expect(shown, "a line break or direction override in the shown name").not.toMatch(/[\n\r‪-‮⁦-⁩]/);

    // The name is on the screen and nowhere else: not in storage, the URL, any argument sent to the bridge, or the console.
    const kept = await page.evaluate(() => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), location.href]));
    expect(kept.includes(PLANTED), "the name in storage or the URL").toBe(false);
    expect((await bridgeCalls(page)).sent.filter((sent) => sent.includes(PLANTED)), "arguments that carry the name").toEqual([]);

    await page.getByTestId("work-status-reads-open").click();
    const names = page.getByTestId("work-status-read-names");
    await expect(page.getByTestId("work-status-names-now")).toHaveText("Shows the name each session has.");
    await names.getByRole("radio", { name: "Off" }).click();
    await expect(page.getByTestId("work-status-names-now")).toHaveText("Atlas does not read session names. Rooms call a session by its tool and number, such as Claude Code 1.");
    await expect(name).toHaveText("Claude Code 1");
    await expect(page.locator("body")).not.toContainText(PLANTED);
    await expect.poll(async () => (await bridgeCalls(page)).namesOn).toBe(false);

    await names.getByRole("radio", { name: "On" }).click();
    await expect(name).toContainText(PLANTED);
    expect(logged.filter((text) => text.includes(PLANTED)), "console lines that carry the name").toEqual([]);
  });

  test("shows one room for the base branch when no worktree exists", async ({ page }) => {
    await openWorkStatus(page, [main]);
    await expect(page.getByTestId("work-empty-room")).toContainText("Only main for now");
    await expect(page.getByTestId("work-room")).toHaveCount(0);
  });
});

test("says today's merge count in the header, opens Changes on it, and keeps the page from scrolling", async ({ page }) => {
  await openWorkStatus(page, [main, working("design/workshop", CLAUDE), working("feat/other", CLAUDE_LATER)], {}, { width: 1512, height: 860 });
  const merged = page.getByTestId("work-status-merged-today");
  await expect(merged).toHaveText("11 merged today");
  const overflow = (selector: string) => page.locator(selector).evaluate(element => element.scrollHeight - element.clientHeight);
  await expect.poll(() => overflow("[data-testid=work-building-viewport]")).toBe(0);
  expect(await overflow("main#main")).toBe(0);
  await merged.click();
  await expect(page).toHaveURL(/\/en\/changes\/?$/);
});
