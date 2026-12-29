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
/** Every press of the bar has this one box; on a narrow page its word is only spoken. */
const BOX = `flex h-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-chip border border-transparent text-body leading-body whitespace-nowrap transition-colors duration-[var(--motion-fast)] @max-[44rem]/git:w-11 ${FOCUS}`;
const REST = "text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]";
const OPEN = "bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]";
/** Only what is due wears a box, so the bar says at a look what there is to do. */
const DUE = "border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)] hover:bg-[color:var(--color-overlay-3)]";

/** One act of the bar: its icon with the value it has now, and its name under them. */
export function BarPress({ icon: Icon, value, label, narrowLabel, spoken, hint, isDue = false, isWaiting = false, isOpen = false, isRunning = false, className, ...button }: {
  /** `null` where the value stands alone. */
  icon: ComponentType<{ size?: number }> | null;
  /** Beside the icon: a count, an age or how it stands. */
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
  isRunning?: boolean;
  /** Its width. */
  className: string;
} & Omit<ComponentProps<"button">, "className" | "children" | "value">) {
  const isBusy = useDelayedVisible(isRunning, BUSY_AFTER_MS);
  const look = cn(BOX, REST, className, isDue && !isWaiting && DUE, isOpen && OPEN);
  const press = (
    <button {...button} type="button" aria-disabled={isWaiting || undefined} aria-busy={isRunning || undefined} data-due={isDue && !isWaiting ? "" : undefined} className={isBusy ? cn(waitingClass(look), "text-[color:var(--color-text-primary)]") : isWaiting ? waitingClass(look) : look}>
      <span aria-hidden className="flex h-4.5 max-w-full items-center gap-1 tabular-nums [&>svg]:shrink-0">
        {isBusy ? <LoaderCircle size={ICON_SIZE.lg} className="motion-safe:animate-spin" /> : Icon === null ? null : <Icon size={ICON_SIZE.lg} />}
        {value}
      </span>
      <span className="sr-only">{spoken ? `${label}, ${spoken}` : label}</span>
      <span aria-hidden className={cn("max-w-full truncate @max-[44rem]/git:hidden", isDue && !isWaiting && "font-[var(--font-weight-strong)]", narrowLabel !== undefined && "@max-[72rem]/git:hidden")}>{label}</span>
      {narrowLabel === undefined ? null : <span aria-hidden className="hidden max-w-full truncate @max-[72rem]/git:inline @max-[44rem]/git:hidden">{narrowLabel}</span>}
    </button>
  );
  return (
    <Tooltip withProvider={false} side="bottom" content={<><p>{hint ?? label}</p>{hint !== undefined && spoken ? <p className="text-[color:var(--color-text-tertiary)]">{spoken}</p> : null}</>} panelClassName="pointer-events-none max-w-[min(20rem,calc(100vw-2rem))] px-3 py-2">
      {press}
    </Tooltip>
  );
}
