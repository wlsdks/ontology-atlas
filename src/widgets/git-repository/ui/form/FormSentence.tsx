import type { ReactNode } from "react";

import { cn } from "@/shared/lib/cn";
import { controlClass } from "@/shared/ui";

const INK = {
  primary: "text-[color:var(--color-text-primary)]",
  secondary: "text-[color:var(--color-text-secondary)]",
  tertiary: "text-[color:var(--color-text-tertiary)]",
  warning: "text-[color:var(--color-status-warning)]",
};

/** One sentence under the presses, and what can be done about it right after its words. */
export function FormSentence({ children, ink = "secondary", title, press }: {
  children: ReactNode;
  ink?: keyof typeof INK;
  title?: string;
  press?: ReactNode;
}) {
  return (
    <p title={title} className={cn("text-body break-words", INK[ink])}>
      {/* The room is the words' own, so a press that falls on the next line starts at its edge. */}
      <span className={cn(press && "mr-3")}>{children}</span>
      {press ? <> {press}</> : null}
    </p>
  );
}

export function SentencePress({ children, ...rest }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      onKeyDown={(event) => {
        // Focus may land here from the field an Enter is still held in.
        if (event.repeat) event.preventDefault();
      }}
      {...rest}
      className={controlClass({ shape: "link", size: "lg", tone: "strong", underline: "rest", className: "-my-0.5" })}
    >
      {children}
    </button>
  );
}
