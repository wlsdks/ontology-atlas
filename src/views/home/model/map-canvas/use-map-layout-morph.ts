import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { disarmMapLayoutMorph, isMapLayoutMorphArmed, type MapLayoutView } from "@/shared/lib/map-canvas/map-layout-morph-store";
import { chooseLayoutSwitch, installMapLayoutMorphProbe, type MapLayoutMorphJob } from "@/widgets/ontology-map";

type MapSurfaceView = "map" | "hex" | "tree";

const surfaceOf = (view: MapLayoutView): MapSurfaceView => (view === "hex" ? view : view === "3d" ? "tree" : "map");

/** Every canvas the frame shows, composed at its CSS size; null when it shows none. */
function copyFrame(frame: HTMLElement | null): HTMLCanvasElement | null {
  if (!frame) return null;
  const box = frame.getBoundingClientRect();
  const canvases = [...frame.querySelectorAll("canvas")].filter((canvas) => canvas.width > 0 && canvas.height > 0);
  if (canvases.length === 0 || box.width < 1 || box.height < 1) return null;
  const copy = frame.ownerDocument.createElement("canvas");
  copy.width = Math.round(box.width);
  copy.height = Math.round(box.height);
  const ctx = copy.getContext("2d");
  if (!ctx) return null;
  for (const canvas of canvases) {
    const at = canvas.getBoundingClientRect();
    ctx.drawImage(canvas, at.x - box.x, at.y - box.y, at.width, at.height);
  }
  return copy;
}

interface MorphTransition {
  id: number;
  job: MapLayoutMorphJob;
  phase: "travel" | "handoff";
  /** What the incoming view came to: nothing yet, its first frame, or no layout to draw. */
  incoming: "awaited" | "drawn" | "failed";
}

export interface MapLayoutMorph {
  surface: MapSurfaceView | null;
  arrivedByMorph: boolean;
  overlay: {
    id: number;
    job: MapLayoutMorphJob;
    holding: boolean;
    arrangeFailed: boolean;
    onTravelEnd: () => void;
    onDone: () => void;
  } | null;
  onIncomingDrawn: () => void;
  /** The incoming view's layout gave no picture: the outgoing frame stays until one does. */
  onIncomingFailed: () => void;
  /** The incoming view has its layout: a cut lets it draw from here, its own arrival included. */
  onIncomingLaidOut: () => void;
}

export function useMapLayoutMorph({
  view,
  reducedMotion,
  conceptCount,
  vaultKey,
  parentOf,
  anchorId,
  degreeOf,
  targetFor,
  frameRef,
}: {
  view: MapLayoutView;
  reducedMotion: boolean;
  conceptCount: number;
  vaultKey: string;
  parentOf: () => ReadonlyMap<string, string>;
  anchorId: string | null;
  degreeOf: () => ReadonlyMap<string, number>;
  targetFor: (view: MapLayoutView) => MapLayoutMorphJob["target"];
  frameRef: RefObject<HTMLElement | null>;
}): MapLayoutMorph {
  const [shown, setShown] = useState(view);
  const [shownVault, setShownVault] = useState(vaultKey);
  const [transition, setTransition] = useState<MorphTransition | null>(null);

  useLayoutEffect(() => {
    if (shownVault !== vaultKey) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- canvas handoff must commit before paint; render-phase state loses queued rebases.
      setShownVault(vaultKey);
      setShown(view);
      if (transition) setTransition(null);
    } else if (shown !== view) {
      setShown(view);
      const fromOverlay = transition?.phase === "travel";
      const kind = chooseLayoutSwitch({ from: shown, to: view, armed: isMapLayoutMorphArmed(), reducedMotion, conceptCount, fromOverlay });
      const swapsSurface = fromOverlay || surfaceOf(shown) !== surfaceOf(view);
      if (kind === "ghost" || kind === "fade") {
        const job: MapLayoutMorphJob = {
          mode: kind,
          reducedMotion,
          parentOf,
          anchorId,
          degreeOf,
          target: kind === "ghost" ? targetFor(view) : null,
          source: swapsSurface ? null : () => frameRef.current?.querySelector("canvas") ?? null,
        };
        setTransition((previous) => ({
          id: (previous?.id ?? 0) + 1,
          job,
          phase: kind === "ghost" ? "travel" : "handoff",
          incoming: swapsSurface ? "awaited" : "drawn",
        }));
      } else {
        // A cut to a view laid out elsewhere keeps the outgoing frame until the new one draws.
        const held = transition && transition.incoming !== "drawn" ? (transition.job.source?.() ?? null) : null;
        const outgoing = kind === "cut" && swapsSurface ? (held ?? copyFrame(frameRef.current)) : null;
        if (outgoing) {
          const job: MapLayoutMorphJob = { mode: "cut", reducedMotion, parentOf, anchorId, degreeOf, target: null, source: () => outgoing };
          setTransition((previous) => ({ id: (previous?.id ?? 0) + 1, job, phase: "handoff", incoming: "awaited" }));
        } else if (transition) {
          setTransition(null);
        }
      }
    }
  }, [view, vaultKey, shownVault, shown, transition, reducedMotion, conceptCount, parentOf, anchorId, degreeOf, targetFor, frameRef]);

  useEffect(() => {
    installMapLayoutMorphProbe();
    return disarmMapLayoutMorph;
  }, []);

  const id = transition?.id ?? 0;
  const onTravelEnd = useCallback(() => {
    setTransition((t) => (t && t.id === id && t.phase === "travel" ? { ...t, phase: "handoff" } : t));
  }, [id]);
  const onDone = useCallback(() => {
    setTransition((t) => (t && t.id === id ? null : t));
  }, [id]);
  const settleIncoming = useCallback((incoming: "drawn" | "failed") => {
    setTransition((t) => (t && t.phase === "handoff" && t.incoming !== "drawn" && t.incoming !== incoming ? { ...t, incoming } : t));
  }, []);
  const onIncomingDrawn = useCallback(() => settleIncoming("drawn"), [settleIncoming]);
  const onIncomingFailed = useCallback(() => settleIncoming("failed"), [settleIncoming]);
  const onIncomingLaidOut = useCallback(() => {
    setTransition((t) => (t && t.job.mode === "cut" && t.incoming === "awaited" ? { ...t, incoming: "drawn" } : t));
  }, []);

  return {
    surface: transition?.phase === "travel" ? null : surfaceOf(shown),
    arrivedByMorph: transition !== null && transition.job.mode !== "cut",
    overlay: transition ? { id: transition.id, job: transition.job, holding: transition.incoming !== "drawn", arrangeFailed: transition.incoming === "failed", onTravelEnd, onDone } : null,
    onIncomingDrawn,
    onIncomingFailed,
    onIncomingLaidOut,
  };
}
