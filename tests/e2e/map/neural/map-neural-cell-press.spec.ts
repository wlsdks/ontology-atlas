import { expect, test } from '@playwright/test';
import { installDesktopRailRuntime } from '../../desktop-rail-arrival-harness';
import { openMapOnApp } from '../open-map-on-app';
import { waitForDomeEntered, waitForMapStill } from '../../settle';
import { askedZoom, fromCanvasMiddle, wheelZoomProblems } from '../../gesture-kit/gesture-checks';
import { takeMapStage } from '../../gesture-kit/gesture-stage';
import { wheelTrace } from '../../gesture-kit/gesture-trace';
import { readAtlasMapPose } from '../../gesture-kit/map-pose';
import { changeOver } from '../../gesture-kit/run-relations';

const CANVAS = '[data-testid="ontology-map-canvas"]';
const NOTCHES = [-120, -120, -120];

type ProbeNode = { id: string; kind: string; x: number; y: number; radius: number; hidden: boolean };
type Probe = { __atlasMap: { nodes(): ProbeNode[]; selection(): { nodeId: string | null } } };

test.use({ viewport: { width: 1440, height: 900 }, contextOptions: { reducedMotion: 'reduce' } });

test('Neural: zoomed in, a press just inside the largest cell rim selects that cell', async ({ page }) => {
  await page.clock.install();
  await installDesktopRailRuntime(page);
  await page.addInitScript(() => {
    localStorage.setItem('atlas.appearance.view3d', 'on');
    localStorage.setItem('atlas.appearance.map-arrangement', 'coupling');
  });
  await openMapOnApp(page, '/en/topology/?synth=31&synthDeps=1&e2e=1&guides=off');
  await waitForDomeEntered(page);
  await waitForMapStill(page);
  const canvas = (await page.getByTestId('ontology-map-canvas').boundingBox())!;
  const nodes = () => page.evaluate(() => (window as unknown as Probe).__atlasMap.nodes());
  const before = (await nodes())
    .filter((node) => !node.hidden && node.kind === 'capability' && node.x > 360 && node.x < 1320 && node.y > 140 && node.y < 760)
    .sort((a, b) => b.radius - a.radius)[0];
  const stage = await takeMapStage(page, readAtlasMapPose);
  // A wheel event carries whole pixels, so the anchor is one.
  const at = { x: Math.round(canvas.x + before.x), y: Math.round(canvas.y + before.y) };
  const zoom = await stage.play(wheelTrace(at, NOTCHES));
  expect(wheelZoomProblems(zoom, await fromCanvasMiddle(page, CANVAS, at))).toEqual([]);
  expect(changeOver(zoom, 'scale'), 'the zoom the notches add up to').toBeCloseTo(askedZoom(NOTCHES), 3);
  await page.clock.resume();
  await waitForMapStill(page);
  const cell = (await nodes()).find((node) => node.id === before.id)!;
  expect(cell.radius, 'zooming in grows the painted cell').toBeGreaterThan(before.radius * 1.4);
  await page.mouse.click(canvas.x + cell.x + cell.radius - 1.5, canvas.y + cell.y);
  await expect.poll(() => page.evaluate(() => (window as unknown as Probe).__atlasMap.selection().nodeId)).toBe(cell.id);
});
