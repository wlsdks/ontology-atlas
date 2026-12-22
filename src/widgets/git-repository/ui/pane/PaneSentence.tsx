import type { ReactNode } from "react";

import { cn } from "@/shared/lib/cn";
import { controlClass } from "@/shared/ui";

/** In line with the file's name, or with the code where it speaks of the lines above it. */
export function PaneSentence({ children, press, warns = false, isUnderName = true }: {
  children?: ReactNode;
  press?: { label: string; run: () => void } | null;
  warns?: boolean;
  isUnderName?: boolean;
}) {
  return (
    <p className={cn("max-w-(--git-measure) pr-6 pb-4 text-body", isUnderName ? "pl-(--name-edge)" : "pl-(--git-code-gutter)", warns ? "text-[color:var(--color-status-warning)]" : "text-[color:var(--color-text-secondary)]")}>
      {children}
      {children && press ? " " : null}
      {press ? (
        <button type="button" onClick={press.run} className={controlClass({ shape: "link", size: "lg", tone: "strong", underline: "rest" })}>
          {press.label}
        </button>
      ) : null}
    </p>
  );
}
