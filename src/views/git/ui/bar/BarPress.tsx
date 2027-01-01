import type { ComponentProps, ComponentType, ReactNode } from "react";
import { LoaderCircle } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { waitingClass } from "@/shared/ui/control-class";
import { Tooltip } from "@/shared/ui/hints/tooltip";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

/** An act that ends within this shows no busy mark. */
const BUSY_AFTER_MS = 200;

const FOCUS = "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]";
/** Every press of the bar has this one box. Its word is only spoken where the page is too narrow for the words and the name of the branch. */
export const BAR_BOX = `flex h-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-chip border border-transparent text-body leading-body whitespace-nowrap transition-colors duration-[var(--motion-fast)] @max-[54rem]/git:w-11 @max-[38rem]/git:w-9 ${FOCUS}`;
export const BAR_REST = "text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]";
const OPEN = "bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]";
/** Only what is due wears a box, so the bar says at a look what there is to do. */
const DUE = "border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)] hover:bg-[color:var(--color-overlay-3)]";

/** One act of the bar: its icon over the middle of its name, and beside the icon the count it has now. */
export function BarPress({ icon: Icon, value, label, narrowLabel, spoken, hint, isDue = false, isWaiting = false, isOpen = false, isFault = false, isRunning = false, className, ...button }: {
  /** `null` where nothing but the words is to be said. */
  icon: ComponentType<{ size?: number }> | null;
  /** Beside the icon: a count. */
  value?: ReactNode | null;
  label: string;
  /** Drawn in place of `label` while the bar has no room for what stands beside this press. */
  narrowLabel?: string;
  /** The value in words, for a screen reader. */
  spoken?: string | null;
  hint?: string;
  isDue?: boolean;
  /** It cannot act now, and says why when pressed. */
  isWaiting?: boolean;
  /** Its form stands open. */
  isOpen?: boolean;
  /** Its words say that something is wrong. */
  isFault?: boolean;
  isRunning?: boolean;
  /** Its width. */
  className: string;
} & Omit<ComponentProps<"button">, "className" | "children" | "value">) {
  const isBusy = useDelayedVisible(isRunning, BUSY_AFTER_MS);
  const look = cn(BAR_BOX, BAR_REST, className, isDue && !isWaiting && DUE, isOpen && OPEN);
  const press = (
    <button {...button} type="button" aria-disabled={isWaiting || undefined} aria-busy={isRunning || undefined} data-due={isDue && !isWaiting ? "" : undefined} className={isBusy ? cn(waitingClass(look), "text-[color:var(--color-text-primary)]") : isWaiting ? waitingClass(look) : look}>
      <span aria-hidden className="relative flex h-4.5 items-center tabular-nums [&>svg]:shrink-0">
        {isBusy ? <LoaderCircle size={ICON_SIZE.lg} className="motion-safe:animate-spin" /> : Icon === null ? null : <Icon size={ICON_SIZE.lg} />}
        {/* Beside the icon and out of its way, so every icon stands over the middle of its word. */}
        {value === null || value === undefined ? null : <span className="absolute left-full pl-1">{value}</span>}
      </span>
      <span className="sr-only">{spoken ? `${label}, ${spoken}` : label}</span>
      <span aria-hidden data-press-label="" className={cn("max-w-full truncate @max-[54rem]/git:hidden", isFault && "text-[color:var(--color-status-warning)]", isDue && !isWaiting && "font-[var(--font-weight-strong)]", narrowLabel !== undefined && "@max-[76rem]/git:hidden")}>{label}</span>
      {narrowLabel === undefined ? null : <span aria-hidden className="hidden max-w-full truncate @max-[76rem]/git:inline @max-[54rem]/git:hidden">{narrowLabel}</span>}
    </button>
  );
  return (
    <Tooltip withProvider={false} side="bottom" content={<><p>{hint ?? label}</p>{hint !== undefined && spoken ? <p className="text-[color:var(--color-text-tertiary)]">{spoken}</p> : null}</>} panelClassName="pointer-events-none max-w-[min(20rem,calc(100vw-2rem))] px-3 py-2">
      {press}
    </Tooltip>
  );
}
