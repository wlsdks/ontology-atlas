import { useMediaQuery } from "@/shared/lib/use-media-query";

/** JS-driven motion must decide for itself; CSS is neutralised globally. */
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery("(prefers-reduced-motion: reduce)");
}
