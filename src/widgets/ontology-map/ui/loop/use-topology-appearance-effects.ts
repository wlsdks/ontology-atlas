import type { CanvasBackground } from "@/shared/lib/preferences/canvas-appearance-preferences";
import { NAVIGATION_INTENT_EVENT, NAVIGATION_YIELD_MS } from "@/shared/lib/navigation/navigation-intent";
import {
  useEffect,
  type RefObject
} from "react";
import { type TierRevealConfig } from "../../model/visibility/tier-visibility";
import { createAnimatedBackground, type AnimatedBackground } from "../../render/animated-background";
import type { UseTopologyLoopArgs } from "./topology-loop-contract";
import { requestOntologyMapFrame } from "../frame-loop/use-topology-frame-loop";

interface Dependencies {
  canvasBackgroundRef: RefObject<CanvasBackground>;
  canvasBackground: CanvasBackground;
  animatedBgRef: RefObject<AnimatedBackground | null>;
  footprintStepColorRef: RefObject<string>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  bgPointerRef: RefObject<{ x: number; y: number; } | null>;
  navYieldUntilRef: RefObject<number>;
  hoveredNodeIdRef: RefObject<string | null>;
  lastActiveMsRef: RefObject<number>;
  ambientSleepDelayRef: RefObject<number | undefined>;
  ambientSleepDelayMs: number | undefined;
  tierRevealRef: RefObject<TierRevealConfig>;
  tierReveal: TierRevealConfig;
  selectedEdgeRef: RefObject<{ sourceId: string; targetId: string; relationType?: string; } | null>;
  selectedEdge: { sourceId: string; targetId: string; relationType?: string; } | null;
  annotationRef: RefObject<{ captions: ReadonlyMap<string, string> | null | undefined; }>;
  relationCaptions: UseTopologyLoopArgs["relationCaptions"];
}

export function useTopologyAppearanceEffects({
  canvasBackgroundRef,
  canvasBackground,
  animatedBgRef,
  footprintStepColorRef,
  canvasRef,
  bgPointerRef,
  navYieldUntilRef,
  hoveredNodeIdRef,
  lastActiveMsRef,
  ambientSleepDelayRef,
  ambientSleepDelayMs,
  tierRevealRef,
  tierReveal,
  selectedEdgeRef,
  selectedEdge,
  annotationRef,
  relationCaptions,
}: Dependencies) {

  useEffect(() => {
    canvasBackgroundRef.current = canvasBackground;
    animatedBgRef.current?.dispose();
    if (canvasBackground !== "web") {
      animatedBgRef.current = null;
      return;
    }
    const rootStyle = getComputedStyle(document.documentElement);
    const read = (name: string, fallback: string): string => {
      const raw = rootStyle.getPropertyValue(name).trim();
      return raw === "" ? fallback : raw;
    };
    const inkMax = Number(read("--canvas-bg-ink-max", "0.08"));
    animatedBgRef.current = createAnimatedBackground("web", {
      inkMax: Number.isFinite(inkMax) ? inkMax : 0.08,
      particleRgb: read("--canvas-bg-particle-rgb", "150, 165, 220"),
    });
    return () => {
      animatedBgRef.current?.dispose();
      animatedBgRef.current = null;
    };
  }, [animatedBgRef, canvasBackground, canvasBackgroundRef]);

  useEffect(() => {
    const ink = getComputedStyle(document.documentElement).getPropertyValue("--color-footprint-trail-star").trim();
    if (/^#[0-9a-f]{6}$/i.test(ink)) footprintStepColorRef.current = ink;
  }, [footprintStepColorRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      bgPointerRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      navYieldUntilRef.current = 0;
    };
    const onLeave = () => {
      bgPointerRef.current = null;
      requestOntologyMapFrame();
      if (hoveredNodeIdRef.current !== null) {
        hoveredNodeIdRef.current = null;
        lastActiveMsRef.current = performance.now();
      }
    };
    canvas.addEventListener("pointermove", onMove, { passive: true });
    canvas.addEventListener("pointerleave", onLeave, { passive: true });
    return () => {
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
    };
  }, [bgPointerRef, canvasRef, hoveredNodeIdRef, lastActiveMsRef, navYieldUntilRef]);

  useEffect(() => {
    const onIntent = () => {
      navYieldUntilRef.current = performance.now() + NAVIGATION_YIELD_MS;
    };
    window.addEventListener(NAVIGATION_INTENT_EVENT, onIntent);
    return () => window.removeEventListener(NAVIGATION_INTENT_EVENT, onIntent);
  }, [navYieldUntilRef]);

  useEffect(() => {
    ambientSleepDelayRef.current = ambientSleepDelayMs;
  }, [ambientSleepDelayMs, ambientSleepDelayRef]);

  useEffect(() => {
    tierRevealRef.current = tierReveal;
  }, [tierReveal, tierRevealRef]);

  useEffect(() => {
    selectedEdgeRef.current = selectedEdge;
    lastActiveMsRef.current = performance.now();
  }, [lastActiveMsRef, selectedEdge, selectedEdgeRef]);

  useEffect(() => {
    annotationRef.current = { captions: relationCaptions };
    lastActiveMsRef.current = performance.now();
  }, [annotationRef, relationCaptions, lastActiveMsRef]);

}
