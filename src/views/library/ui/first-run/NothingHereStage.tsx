import { useCallback, useState, type ReactNode } from "react";
import type { useTranslations } from "use-intl";
import { motion } from "framer-motion";

import { cn } from "@/shared/lib/cn";
import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { MOTION, OVERLAY_RISE, OVERLAY_SETTLED } from "@/shared/motion";

import { LibraryConstellation } from "./LibraryConstellation";
import styles from "./nothing-here-stage.module.css";

/**
 * A folder that holds nothing to go by yet: the drawing of what the act below begins, its two marks
 * named, and the act, in one centred column. Without WebGL the words stand alone.
 */
export function NothingHereStage({ isDrawn, title, says, press, note, below, t }: {
  isDrawn: boolean;
  title: string;
  says: ReactNode;
  press: ReactNode;
  note: ReactNode;
  below: ReactNode;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const reduced = usePrefersReducedMotion();
  const [canDraw, setCanDraw] = useState(true);
  const leaveOut = useCallback(() => setCanDraw(false), []);
  return (
    <div className={cn(styles.pane, "atlas-scroll-quiet flex min-h-0 min-w-0 flex-1 overflow-auto px-8 pt-4 pb-13")}>
      <div data-testid="library-start-stage" className="m-auto flex w-full max-w-[42.5rem] flex-col items-center text-center">
        {isDrawn && canDraw ? (
          <motion.div
            aria-hidden
            data-testid="library-start-art"
            className={cn(styles.art, "mb-7")}
            initial={reduced ? false : OVERLAY_RISE}
            animate={OVERLAY_SETTLED}
            transition={reduced ? MOTION.fast : MOTION.expressive}
          >
            <div className="relative aspect-square w-full [mask-image:radial-gradient(closest-side,black_86%,transparent)]">
              <motion.div
                className="absolute inset-0"
                initial={reduced ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={reduced ? MOTION.fast : { ...MOTION.expressive, delay: MOTION.slow.duration }}
              >
                <LibraryConstellation distance={3.5} onUnavailable={leaveOut} />
              </motion.div>
            </div>
            <div className="flex items-center justify-center gap-3 text-label leading-label text-[color:var(--color-text-tertiary)]">
              <span className="flex items-center gap-1.5"><span className="size-2 bg-[color:var(--color-text-secondary)]" />{t("kindSourcesTitle")}</span>
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[color:var(--color-text-primary)]" />{t("kindWikiTitle")}</span>
            </div>
          </motion.div>
        ) : null}
        <h2 aria-live="polite" className="text-balance text-display leading-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{title}</h2>
        <div className="mt-1 text-balance break-keep text-body-lg leading-body-lg text-[color:var(--color-text-tertiary)]">{says}</div>
        <div className="mt-5.5 flex flex-wrap items-center justify-center gap-x-5 gap-y-3">{press}</div>
        <div className="mt-3.5 w-full max-w-lg break-keep text-label leading-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{note}</div>
        {below}
      </div>
    </div>
  );
}
