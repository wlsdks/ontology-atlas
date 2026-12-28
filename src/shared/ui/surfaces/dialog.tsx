import { forwardRef, useSyncExternalStore, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";

import { cn } from "@/shared/lib/cn";
import { mergeRefs } from "@/shared/lib/merge-refs";
import { useSurfacesCloseRequest } from "@/shared/lib/keyboard/surface-requests";
import { isSecondPressHere } from "@/shared/lib/overlays/second-press";
import { useBodyScrollLock } from "@/shared/lib/overlays/use-body-scroll-lock";
import { answerEscapeInLayer } from "@/shared/lib/overlays/escape-layers";
import { useDialogFocusTrap } from "@/shared/lib/overlays/use-dialog-focus-trap";
import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import {
  EXIT_TRANSITION,
  OVERLAY_RISE,
  OVERLAY_RISE_REDUCED,
  OVERLAY_SETTLED,
  OVERLAY_SPRING,
  OVERLAY_SPRING_REDUCED,
  SCRIM_FADE,
  SCRIM_FADE_REDUCED,
  useExitLockout,
} from '@/shared/motion';
import { transientSurface } from "./transient-surface";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  /**
   * Two fixed prompt widths; `form`, which hangs from a fixed line and grows downward; `lg`, a reading sheet whose column owns its scroll and that becomes
   * `viewport` once its width no longer fits; or a viewport work surface inside the chrome inset.
   */
  size?: "sm" | "md" | "form" | "lg" | "viewport";
  /**
   * Use `alertdialog` for confirming something irreversible, so assistive tech reads the body
   * at once. Only the role changes; the modal contract stays.
   */
  role?: "dialog" | "alertdialog";
  /** Id of the title element; without one pass `aria-label`: an unnamed modal is not allowed. */
  labelledBy?: string;
  "aria-label"?: string;
  /**
   * Where focus lands on open. `container` when the first control is destructive, `none` when
   * the consumer focuses a control itself; the trap and return stay here.
   */
  initialFocus?: "container" | "first" | "none";
  testId?: string;
  /** `light` for a question about what the page behind it shows, which stays readable. */
  scrim?: "full" | "light";
  /** Runs once the closing motion has left the screen, for a close that leads somewhere else. */
  onExited?: () => void;
  className?: string;
  children: ReactNode;
}

/** No `document` exists during the static export build, so portal only after mount. */
function useIsMounted(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

const DialogScrim = forwardRef<HTMLDivElement, ComponentProps<typeof motion.div>>(function DialogScrim(props, ref) {
  const present = useIsPresent();
  return <motion.div {...props} ref={ref} inert={!present || undefined} aria-hidden={!present || undefined} />;
});

/**
 * The centred modal dialog. Focus trap, Escape, focus return, scroll lock, `aria-modal` and
 * scrim-click close are one package with no opt-out (WAI-ARIA APG, `.claude/rules/design.md`);
 * non-modal surfaces use `Surface` with `transientSurface("anchored")`. Tokens as ratified
 * in `docs/DECISIONS.md`; a literal `role="dialog"` elsewhere is refused by lint
 * (`handAssembledRoleSelectors` in `eslint.config.mjs`).
 */
export function Dialog({
  open,
  onClose,
  size = "sm",
  role = "dialog",
  labelledBy,
  "aria-label": ariaLabel,
  initialFocus = "first",
  testId,
  scrim = "full",
  onExited,
  className,
  children,
}: DialogProps) {
  const reducedMotion = usePrefersReducedMotion();
  // The overlay grammar (opacity plus an 8px rise); moving the dialog onto `Surface`'s CSS
  // keyframes is an open motion decision.
  const overlayStart = reducedMotion ? OVERLAY_RISE_REDUCED : OVERLAY_RISE;
  const containerRef = useDialogFocusTrap<HTMLDivElement>({
    open,
    onEscape: onClose,
    initialFocus,
  });
  const { ref: scrimLockoutRef, onAnimationStart: scrimLockoutOnAnimationStart } = useExitLockout<HTMLDivElement>();
  const { ref: containerLockoutRef, onAnimationStart: containerLockoutOnAnimationStart } = useExitLockout<HTMLDivElement>();
  useBodyScrollLock(open);
  useSurfacesCloseRequest(open, onClose);
  const mounted = useIsMounted();

  if (!mounted) return null;

  // The second press on what opened the dialog lands here, and answers nothing.
  const handleScrimClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && !isSecondPressHere(event)) onClose();
  };

  return createPortal(
    <AnimatePresence onExitComplete={onExited}>
      {open ? (
        <DialogScrim
          ref={scrimLockoutRef}
          onAnimationStart={scrimLockoutOnAnimationStart}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: EXIT_TRANSITION }}
          transition={reducedMotion ? SCRIM_FADE_REDUCED : SCRIM_FADE}
          data-overlay-spring="true"
          className={cn(
            "fixed inset-0 z-[var(--z-dialog)] flex justify-center px-4",
            size === "form" ? "items-start pt-[var(--dialog-top-form)]" : "items-center",
            scrim === "light" ? "bg-[color:var(--overlay-scrim-light)]" : "bg-[color:var(--overlay-scrim)]",
          )}
          onClick={handleScrimClick}
        >
          <motion.div
            ref={mergeRefs(containerRef, containerLockoutRef)}
            onAnimationStart={containerLockoutOnAnimationStart}
            initial={overlayStart}
            animate={OVERLAY_SETTLED}
            exit={{ ...overlayStart, transition: EXIT_TRANSITION }}
            transition={reducedMotion ? OVERLAY_SPRING_REDUCED : OVERLAY_SPRING}
            role={role}
            aria-modal="true"
            aria-labelledby={labelledBy}
            aria-label={ariaLabel}
            tabIndex={-1}
            data-testid={testId}
            onKeyDown={answerEscapeInLayer}
            data-overlay-spring="true"
            {...transientSurface("sheet")}
            // No ring on programmatic container focus.
            className={cn(
              "relative rounded-panel border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] p-4 shadow-[var(--shadow-elevation-3)] focus:outline-none",
              size !== "viewport" && "w-[min(var(--dialog-w-sm),calc(100vw-2rem))]",
              size === "md" && "w-[min(var(--dialog-w-md),calc(100vw-2rem))]",
              size === "form" && "w-[min(var(--dialog-w-form),calc(100vw-2rem))]",
              // 1008px is the 960px tier plus both chrome insets: below it the sheet fills the inset.
              size === "lg" &&
                "flex max-h-[calc(100dvh-var(--chrome-inset)*2)] w-[min(var(--dialog-w-lg),calc(100vw-var(--chrome-inset)*2))] flex-col overflow-hidden max-[1008px]:h-[calc(100dvh-var(--chrome-inset)*2)]",
              size === "viewport" && "h-[calc(100vh-var(--chrome-inset)*2)] w-[calc(100vw-var(--chrome-inset)*2)] max-w-none",
              className,
            )}
          >
            {children}
          </motion.div>
        </DialogScrim>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
