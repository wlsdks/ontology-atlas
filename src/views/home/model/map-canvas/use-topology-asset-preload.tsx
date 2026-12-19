import type { useTopologyGraphProjection } from "./use-topology-graph-projection";

import { useCallback, useEffect } from "react";
import { whenIdle } from "@/shared/lib/scheduling/when-idle";

interface Options {
  preloadedImageUrlsRef: React.RefObject<Set<string>>;
  selectedSlug: string | null;
  topologyGraphProjection: Pick<ReturnType<typeof useTopologyGraphProjection>, "projectBySlug" | "hubs">;
}
export function useTopologyAssetPreload({ preloadedImageUrlsRef, selectedSlug, topologyGraphProjection }: Options) {
  const { projectBySlug, hubs } = topologyGraphProjection;


  const preloadProjectAsset = useCallback(
    (slug: string) => {
      const project = projectBySlug.get(slug);
      if (!project) return;

      project.screenshots.slice(0, 2).forEach((url) => {
        if (!url || preloadedImageUrlsRef.current.has(url)) return;
        preloadedImageUrlsRef.current.add(url);
        const image = new window.Image();
        image.decoding = "async";
        image.src = url;
        image.decode?.().catch(() => { });
      });
    },
    [preloadedImageUrlsRef, projectBySlug],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    const candidateSlugs = new Set<string>();
    if (selectedSlug) candidateSlugs.add(selectedSlug);

    const addTopHubs = () => {
      hubs.slice(0, 5).forEach((hub) => candidateSlugs.add(hub.slug));
      candidateSlugs.forEach(preloadProjectAsset);
    };
    return whenIdle(addTopHubs);
  }, [hubs, preloadProjectAsset, selectedSlug]);
}
