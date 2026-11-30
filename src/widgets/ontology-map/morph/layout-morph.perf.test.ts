import { describe, expect, it } from "vitest";

import type { MapLayoutMark } from "@/shared/lib/map-canvas/map-layout-morph-store";
import type { Glide } from "./glide";
import { planLayoutMorph, sampleLayoutMorph, type LayoutMorphPlan } from "./layout-morph";

const FRAMES = 30;

/** Reads of a mark's fields and of the parent map, the work a plan repeats if it rescans either. */
const reads = { count: 0 };

function counted(mark: MapLayoutMark): MapLayoutMark {
  return new Proxy(mark, {
    get(target, key, receiver) {
      reads.count += 1;
      return Reflect.get(target, key, receiver);
    },
  });
}

class CountedMap<K, V> extends Map<K, V> {
  override get(key: K): V | undefined {
    reads.count += 1;
    return super.get(key);
  }
}

function views(n: number) {
  const parents = new CountedMap<string, string>();
  const source: MapLayoutMark[] = [];
  const target: MapLayoutMark[] = [];
  const domains = Math.max(1, Math.round(Math.sqrt(n) / 3));
  for (let i = 0; i < n; i += 1) {
    const id = i < domains ? `domain:${i}` : `concept:${i}`;
    if (i >= domains) parents.set(id, `domain:${i % domains}`);
    const style = { size: 5, shape: "disc" as const, fill: "#445566", stroke: "#778899", alpha: 1 };
    if (i < domains || i % 3 !== 0) source.push(counted({ id, x: (i * 37) % 1400, y: (i * 53) % 860, ...style }));
    if (i < domains || i % 5 !== 0) target.push(counted({ id, x: (i * 71) % 1400, y: (i * 29) % 860, ...style, shape: "hex" }));
  }
  return { parents, source, target };
}

function readsToPlanAndSample(n: number): number {
  const { parents, source, target } = views(n);
  reads.count = 0;
  const plan = planLayoutMorph(source, target, parents);
  for (let frame = 1; frame <= FRAMES; frame += 1) sampleLayoutMorph(plan, (frame * 950) / FRAMES);
  return reads.count;
}

/** Element reads of the plan's arrays, the work a frame repeats if it rescans the tracks per track. */
const elementReads = { count: 0 };

function countedElements<T extends object>(array: T): T {
  return new Proxy(array, {
    // No receiver: a typed array's `length` getter refuses a proxy as `this`.
    get(target, key) {
      if (typeof key === "string" && /^\d+$/.test(key)) elementReads.count += 1;
      return Reflect.get(target, key);
    },
  });
}

/** `plan` with every array a frame reads counting its element reads. */
function countedPlan(plan: LayoutMorphPlan): LayoutMorphPlan {
  const arrays = <T extends object>(record: T): T => Object.fromEntries(Object.entries(record).map(([key, value]) => [
    key, ArrayBuffer.isView(value) || Array.isArray(value) ? countedElements(value as object) : value,
  ])) as T;
  return {
    ...arrays(plan),
    groups: plan.groups.map((group) => ({ ...group, members: countedElements(group.members) })),
    glide: arrays<Glide>(plan.glide),
  };
}

describe("the layout morph plan scales linearly with the concepts it carries", () => {
  it("reads each mark and parent a bounded number of times, so ten times the concepts cost at most eleven times the reads", () => {
    const small = readsToPlanAndSample(200);
    const large = readsToPlanAndSample(2000);
    // Measured 2026-11-23: 4,877 reads at 200 concepts, 48,592 at 2,000; rescanning the kept marks per mark read 4.4 million.
    expect(large, `200: ${small} reads, 2000: ${large} reads`).toBeLessThanOrEqual(11 * small);
  });

  it("samples a frame reading each track's plan a bounded number of times", () => {
    const { parents, source, target } = views(2000);
    const plan = countedPlan(planLayoutMorph(source, target, parents));
    const tracks = plan.ids.length;
    elementReads.count = 0;
    for (let frame = 1; frame <= FRAMES; frame += 1) sampleLayoutMorph(plan, (frame * 950) / FRAMES);
    const perFrame = elementReads.count / FRAMES;
    // Measured 2026-11-30: 58,563 reads a frame for 1,867 tracks, 31 a track; a frame that rescans the tracks for each track reads millions.
    expect(perFrame, `${perFrame} reads a frame for ${tracks} tracks`).toBeLessThanOrEqual(50 * tracks);
  });
});
