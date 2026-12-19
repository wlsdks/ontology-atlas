import type { ClusterChip } from "../../model/layout/density-gate";
import { stepEmphasis } from "../../model/visibility/focus-state";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { type TopologyWorld } from "../world/topology-world";

type SourceRef<T> = { current: T; };

export interface RevealFrameStageSources {
  chipRevealRef: SourceRef<Map<string, number>>;
  batchAppearRef: SourceRef<Map<string, number>>;
  batchAppearStartRef: SourceRef<Map<string, number>>;
  expandRevealRef: SourceRef<Map<string, number>>;
  reducedMotionRef: SourceRef<boolean>;
}

export function createRevealFrameStage(sources: RevealFrameStageSources) {
  const {
    chipRevealRef,
    batchAppearRef,
    batchAppearStartRef,
    expandRevealRef,
    reducedMotionRef,
  } = sources;

  return function runRevealFrameStage(
    now: number,
    dt: number,
    tokens: OntologyMapTokens,
    world: TopologyWorld,
    effectiveExpanded: ReadonlySet<string>,
    frameClusteredIds: ReadonlySet<string>,
    frameChips: readonly ClusterChip[],
    batchAppearVisible: ReadonlySet<string>,
  ): void {
    {
      const revealMap = chipRevealRef.current;
      const expandedNow = new Set<string>();
      for (const ch of frameChips) {
        if (ch.expanded && !ch.ego) expandedNow.add(ch.parentId);
      }
      // Tracked = parents expanded now, plus parents whose ramp is still
      // fading out.
      const tracked = new Set<string>([...expandedNow, ...revealMap.keys()]);
      for (const pid of tracked) {
        const target = expandedNow.has(pid);
        const previous = revealMap.get(pid) ?? 0;
        const nextVal = reducedMotionRef.current
          ? (target ? 1 : 0)
          : stepEmphasis(previous, target, true, dt, tokens.clusterRevealTau, tokens.clusterRevealTau);
        if (!target && nextVal <= 0.02) revealMap.delete(pid);
        else revealMap.set(pid, nextVal);
      }
    }

    // Batched children use `clusterRevealTau`. Chip-click children register on this path and `revealMul`
    // consults `batchAppear` first, so the tau must be set here.
    {
      const appearMap = batchAppearRef.current;
      const startMap = batchAppearStartRef.current;
      for (const id of [...appearMap.keys()]) {
        if (!batchAppearVisible.has(id)) {
          appearMap.delete(id);
          startMap.delete(id);
          continue;
        }
        if (reducedMotionRef.current) {
          appearMap.set(id, 1);
          startMap.delete(id);
          continue;
        }
        if (now < (startMap.get(id) ?? 0)) continue; // Before its stagger start — hold 0.
        const next = stepEmphasis(appearMap.get(id) ?? 0, true, true, dt, tokens.clusterRevealTau, tokens.clusterRevealTau);
        appearMap.set(id, next);
        if (next >= 0.999) startMap.delete(id);
      }
    }

    // Fifth-channel ramp step: children revealed by an expand (i.e. outside
    // the collapsed set) converge to 1, re-collapsed ones to 0. Nodes the
    // tier already revealed do not need this channel and are excluded, so no
    // ramp is applied twice.
    {
      const revealMap = expandRevealRef.current;
      const target = new Set<string>();
      for (const [parentId, childIds] of world.childrenByParent) {
        if (!effectiveExpanded.has(parentId)) continue;
        for (const id of childIds) if (!frameClusteredIds.has(id)) target.add(id);
      }
      const tracked = new Set<string>([...target, ...revealMap.keys()]);
      for (const id of tracked) {
        const previous = revealMap.get(id) ?? 0;
        const next = reducedMotionRef.current
          ? (target.has(id) ? 1 : 0)
          : stepEmphasis(previous, target.has(id), true, dt, tokens.clusterRevealTau, tokens.clusterRevealTau);
        if (!target.has(id) && next <= 0.02) revealMap.delete(id);
        else revealMap.set(id, next);
      }
    }

    // In 3D **every node is part of the shape**, so the density gate's
    // collapsed set and chips are emptied for this frame's consumers (draw,
    // hit-testing, instrumentation). The underlying computation
    // (`frameClusteredIds`) is left intact, so the collapsed state returns as
    // it was on the frame 2D resumes, and the relax/reveal bookkeeping cannot
    // misfire on a dome toggle.

  };
}

