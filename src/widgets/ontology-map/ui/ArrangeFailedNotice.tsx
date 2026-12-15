import { useTranslations } from "use-intl";

import { Button } from "@/shared/ui/controls/button";

/**
 * Says over the last drawn map that its layout gave no picture, and offers to arrange it again.
 * It hangs from the top of the free map (`--map-safe-inset-top`), below the chrome's status line,
 * centred between the open panels, so the map it keeps stays in view. It stays until a layout
 * settles or the reader asks again; it never takes focus on its own.
 */
export function ArrangeFailedNotice({ code, onArrangeAgain }: { code: string; onArrangeAgain: () => void }) {
  const t = useTranslations("mapEntry");
  return (
    <div
      data-testid="map-arrange-failed"
      data-code={code}
      role="status"
      aria-live="polite"
      className="motion-swap-in pointer-events-auto absolute left-[calc((var(--map-live-inset-left,0px)+100%-var(--map-live-inset-right,0px))/2)] top-[calc(var(--map-safe-inset-top)*1px)] z-30 flex w-max max-w-[min(640px,calc(100%-2rem))] -translate-x-1/2 flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--map-panel-radius)] border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] py-2 pl-3.5 pr-2 shadow-[var(--map-panel-shadow)]"
    >
      <p className="min-w-0 flex-1 text-body leading-body text-[color:var(--map-panel-text-primary)]">{t("arrangeFailed", { code })}</p>
      <Button variant="outline" size="sm" data-testid="map-arrange-again" onClick={onArrangeAgain}>
        {t("arrangeAgain")}
      </Button>
    </div>
  );
}
