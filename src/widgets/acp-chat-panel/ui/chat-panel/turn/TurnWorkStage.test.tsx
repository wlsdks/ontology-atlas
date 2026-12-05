import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { CELEBRATION_MOTIONS, PLAY_ROW_FRAMES } from '@/shared/ui/marks/moru/moru-rows';

import type { TurnActivity, TurnActivityKind } from '../../turn-activity';
import { STAGE_ACTS, type FolderKind } from './moru-stage/moru-playlist';
import { TURN_DONE_HOLD_MS, TurnWorkStage, type TurnWork } from './TurnWorkStage';
import type { ChatT } from '../chat-panel-props';

let reduced = false;
const reveals: Array<(visible: boolean) => void> = [];
/** The band's width in the panel at 1440 by 900, in CSS pixels. */
const BAND_PX = 400;

beforeEach(() => {
  reduced = false;
  reveals.length = 0;
  vi.stubGlobal('matchMedia', () => ({ get matches() { return reduced; }, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) {
      reveals.push((visible) => callback([{ isIntersecting: visible } as IntersectionObserverEntry], this as unknown as IntersectionObserver));
    }
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(BAND_PX);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const t = ((key: string, values?: Record<string, unknown>) => (values ? `${key}:${JSON.stringify(values)}` : key)) as unknown as ChatT;
const work = (kind: TurnActivityKind, turnId = 'turn-1', activity: Partial<TurnActivity> = {}, phase: TurnWork['phase'] = 'working'): TurnWork => ({
  turnId,
  phase,
  activity: { kind, label: null, target: null, steps: 0, written: { concepts: 0, relations: 0 }, ...activity },
  plan: null,
});
const floor = () => screen.getByTestId('moru-floor');
const cell = () => screen.getByTestId('moru-floor-cell');
const offset = () => Number(screen.getByTestId('moru-floor-walker').dataset.moruOffset ?? 0);
function show(visible = true) {
  act(() => {
    for (const reveal of reveals) reveal(visible);
  });
}
/** Advances the floor's clock pose by pose, recording the row and where Moru stood after each. */
function watch(ms: number, stepMs = 40) {
  const seen: { row: string; offset: number }[] = [];
  for (let elapsed = 0; elapsed < ms; elapsed += stepMs) {
    act(() => vi.advanceTimersByTime(stepMs));
    seen.push({ row: cell().dataset.moruMotion!, offset: offset() });
  }
  return seen;
}
const stage = (kind: TurnActivityKind, folder: FolderKind = 'codebase', turnId = 'turn-1') => <TurnWorkStage t={t} work={work(kind, turnId)} folder={folder} />;

it('holds one still neutral pose in the centre under reduced motion, and ticks nothing', () => {
  reduced = true;
  render(stage('thinking'));
  expect(floor()).toHaveAttribute('data-waiting-motion', 'still');
  expect(cell()).toHaveAttribute('data-moru-motion', 'think');
  expect(screen.getByTestId('moru-floor-walker').style.left).toBe('50%');
  expect(vi.getTimerCount()).toBe(0);
});

it('ticks nothing while the floor is off screen, the window hidden or the panel closed, and walks once it shows', () => {
  const { unmount } = render(stage('thinking'));
  expect(vi.getTimerCount(), 'before the floor is seen').toBe(0);
  show();
  expect(floor()).toHaveAttribute('data-waiting-motion', 'running');
  expect(vi.getTimerCount()).toBe(1);
  show(false);
  expect(floor()).toHaveAttribute('data-waiting-motion', 'paused');
  expect(vi.getTimerCount()).toBe(0);
  show();
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(vi.getTimerCount()).toBe(0);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(vi.getTimerCount(), 'shown again').toBe(1);
  unmount();
  expect(vi.getTimerCount(), 'the panel closed').toBe(0);
});

it('acts the kind of work, walks the floor in small steps and never jumps when the work changes kind', () => {
  const { rerender } = render(stage('thinking'));
  show();
  const seen = watch(40_000);
  rerender(stage('reading'));
  seen.push(...watch(20_000));
  rerender(stage('searching'));
  seen.push(...watch(20_000));
  const rows = new Set(seen.map(({ row }) => row));
  const allowed = new Set([
    ...(['thinking', 'reading', 'searching'] as const).flatMap((kind) => Object.keys(STAGE_ACTS.codebase[kind])),
    ...Object.keys(PLAY_ROW_FRAMES),
    'settle-in',
    'galumph',
    'galumph-left',
  ]);
  expect([...rows].filter((row) => !allowed.has(row))).toEqual([]);
  expect(rows.has('galumph') || rows.has('galumph-left'), 'Moru walked').toBe(true);
  expect(new Set(seen.map((sample) => sample.offset)).size, 'Moru stood in more than one place').toBeGreaterThan(2);
  seen.slice(1).forEach((sample, index) => expect(Math.abs(sample.offset - seen[index]!.offset), `sample ${index}`).toBeLessThanOrEqual(8));
  for (const sample of seen) expect(Math.abs(sample.offset)).toBeLessThanOrEqual((BAND_PX - 128) / 2);
});

it("never shows an organization folder's answer as the codebase's laptop scene", () => {
  render(stage('answering', 'organization'));
  show();
  const rows = new Set(watch(60_000).map(({ row }) => row));
  expect(rows.has('code')).toBe(false);
  expect([...rows].every((row) => row in STAGE_ACTS.organization.answering)).toBe(true);
});

it('finishes where Moru stands, then folds the stage after the gesture', () => {
  const { rerender } = render(stage('thinking'));
  show();
  watch(30_000);
  const before = offset();
  rerender(<TurnWorkStage t={t} work={work('thinking', 'turn-1', {}, 'done')} folder="codebase" />);
  let finished = false;
  for (let elapsed = 0; elapsed < 10_000 && !finished; elapsed += 40) {
    act(() => vi.advanceTimersByTime(40));
    finished = (CELEBRATION_MOTIONS as readonly string[]).includes(cell().dataset.moruMotion!);
  }
  expect(finished, 'the finishing gesture began').toBe(true);
  const where = offset();
  expect(Math.abs(where - before), 'a walk under way ended at its next stride, not across the floor').toBeLessThanOrEqual(40);
  expect(screen.getByTestId('acp-turn-work')).toHaveAttribute('data-state', 'open');
  act(() => vi.advanceTimersByTime(TURN_DONE_HOLD_MS + 1_000));
  expect(screen.getByTestId('acp-turn-work')).toHaveAttribute('data-state', 'closed');
});

it('says what the turn has written once it has written something, and only then', () => {
  const { rerender } = render(<TurnWorkStage t={t} work={work('writing', 'turn-1', { steps: 3 })} folder="codebase" />);
  const count = () => screen.getByTestId('acp-turn-work-count');
  expect(count()).toHaveTextContent('work.steps:{"count":3}');
  expect(count()).not.toHaveTextContent('work.wrote');
  rerender(<TurnWorkStage t={t} work={work('writing', 'turn-1', { steps: 5, written: { concepts: 12, relations: 9 } })} folder="codebase" />);
  expect(count()).toHaveTextContent('work.wrote.both:{"concepts":12,"relations":9}');
  rerender(<TurnWorkStage t={t} work={work('writing', 'turn-1', { steps: 6, written: { concepts: 0, relations: 2 } })} folder="codebase" />);
  expect(count()).toHaveTextContent('work.wrote.relations:{"relations":2}');
});

it('lights the steps a first map has reached and names the one it is on', () => {
  const { rerender } = render(<TurnWorkStage t={t} work={work('writing', 'turn-9', { buildStep: 2 })} folder="codebase" />);
  expect(screen.getByTestId('acp-turn-work-build-step')).toHaveAttribute('data-build-step', '2');
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
  rerender(<TurnWorkStage t={t} work={work('writing', 'turn-9', { buildStep: 3 })} folder="codebase" />);
  expect(screen.getByRole('progressbar'), 'a new step left the bar where it was').toHaveAttribute('aria-valuenow', '50');
  rerender(<TurnWorkStage t={t} work={work('thinking', 'turn-10')} folder="codebase" />);
  expect(screen.queryByTestId('acp-turn-work-build-step')).toBeNull();
});
