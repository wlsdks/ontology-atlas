import { useId, useRef, useState, type KeyboardEvent } from "react";
import { CircleHelp } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { cn } from "@/shared/lib/cn";
import { controlClass } from '@/shared/ui/control-class';

/**
 * Which edge of the 24px button the 288px panel hangs from. `right` stays the default for existing
 * callers, but it runs off the left edge near a narrow screen's left side. A static anchor is
 * sound only where the button's distance from the window edge holds at every width and locale;
 * where it does not, use one hint per definition rather than a breakpoint-conditional anchor. A
 * self-placing panel needs JS or CSS anchor positioning proven in WebKit, the app's WebView,
 * while the gates run Chromium. A panel past the page's right edge is moved back by what it lacks, so a page
 * beside the agent panel keeps it whole.
 */
const HINT_ALIGN = {
  right: 'right-0',
  left: 'left-0 right-auto',
  center: 'left-1/2 right-auto -translate-x-1/2',
} as const;

/** What stays free between a panel and the page's edge. */
const PAGE_MARGIN = 16;

interface InfoHintProps {
  label: string;
  children: React.ReactNode;
  className?: string;
  panelClassName?: string;
  align?: keyof typeof HINT_ALIGN;
}

export function InfoHint({
  label,
  children,
  className,
  panelClassName,
  align = 'right',
}: InfoHintProps) {
  // `aria-describedby` lets assistive tech read the body on focus or hover.
  const tooltipId = useId();
  /*
   * Escape hides the panel, which focus alone keeps open over the rows below, until focus or
   * the pointer leaves.
   */
  const [dismissed, setDismissed] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const keepOnPage = () => {
    const panel = panelRef.current;
    const page = panel?.closest<HTMLElement>('[data-app-shell-pane]');
    if (!panel || !page) return;
    panel.style.transform = '';
    const past = panel.getBoundingClientRect().right - (page.getBoundingClientRect().right - PAGE_MARGIN);
    if (past > 0) panel.style.transform = `translateX(${-past}px)`;
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || dismissed) return;
    // Only the panel closes; a surrounding dialog keeps its own Escape for the next press.
    event.stopPropagation();
    setDismissed(true);
  };
  return (
    <div
      className={cn("group relative inline-flex", className)}
      data-dismissed={dismissed ? "true" : undefined}
      onKeyDown={onKeyDown}
      onPointerEnter={keepOnPage}
      onFocus={keepOnPage}
      onBlur={() => setDismissed(false)}
      onMouseLeave={() => setDismissed(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-describedby={tooltipId}
        className={controlClass({ shape: "icon", tone: "muted", className: "h-6 w-6 rounded-full border border-[color:var(--color-divider)] bg-[color:var(--color-overlay-1)] hover:border-[color:var(--color-indigo-a28)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--color-canvas)]" })}
      >
        <CircleHelp size={ICON_SIZE.md} aria-hidden="true" />
      </button>
      <div
        ref={panelRef}
        id={tooltipId}
        role="tooltip"
        className={cn(
          // `--motion-base`, not the default: a surface appearing and leaving is the ramp's
          // move step. A panel shown only because the button holds focus must not swallow
          // clicks on the rows it covers.
          "pointer-events-none absolute top-full z-30 mt-2 w-72 max-w-[min(18rem,calc(100vw-2rem))] rounded-panel border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] px-4 py-3 text-left opacity-0 shadow-[var(--shadow-elevation-1)] transition-[opacity,transform] duration-[var(--motion-base)]",
          !dismissed &&
            "group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100",
          HINT_ALIGN[align],
          panelClassName,
        )}
      >
        {children}
      </div>
    </div>
  );
}
