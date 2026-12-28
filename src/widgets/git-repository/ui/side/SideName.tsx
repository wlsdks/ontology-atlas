import { cn } from "@/shared/lib/cn";

import { INK } from "./side-class";
import { useTightCut } from "./use-tight-cut";

/** How much of its end a name cut in its middle keeps. */
const KEPT_END = 8;

/** Whether a name in `line` is cut, so that only its hint says it whole. */
export const isNameCut = (line: HTMLElement): boolean => [...line.querySelectorAll<HTMLElement>("[data-name-start]")].some((start) => start.scrollWidth > start.clientWidth);

/** A name with what stands before its first `/` stepped back. Where its room is too narrow the middle gives way. */
export function SideName({ name, hasPrefix, prefixInk = INK.quiet, className }: { name: string; hasPrefix: boolean; prefixInk?: string; className?: string }) {
  const slash = hasPrefix ? name.indexOf("/") : -1;
  const [prefix, own] = [name.slice(0, slash + 1), name.slice(slash + 1)];
  // A stub of the start says less than the whole name cut at its end.
  const end = own.length > KEPT_END * 1.5 ? own.slice(-KEPT_END) : "";
  const start = useTightCut(name, className);
  return (
    <span data-side-name={name} className={cn("flex min-w-0 whitespace-nowrap", className)}>
      {end ? <span className="sr-only">{name}</span> : null}
      <span aria-hidden={end ? true : undefined} ref={start} data-name-start="" className="min-w-0 truncate whitespace-pre">
        {prefix ? <span className={cn("font-normal", prefixInk)}>{prefix}</span> : null}
        {end ? own.slice(0, -KEPT_END) : own}
      </span>
      {end ? <span aria-hidden className="shrink-0 whitespace-pre">{end}</span> : null}
    </span>
  );
}
