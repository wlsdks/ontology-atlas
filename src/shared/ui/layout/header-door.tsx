import { forwardRef, type ReactNode } from "react";

import { cn } from "@/shared/lib/cn";
import { Button, type ButtonProps } from "../controls/button";
import { Tooltip } from "../hints/tooltip";

/** The size of a control in the title bar, 28 px; its label, in a `truncate` span, gives way when the row is narrow. */
export const HEADER_CONTROL = "h-7 min-w-0 gap-1.5 px-2.5 text-label" as const;

/** A door in the title bar, 28 px. While what it opens is on screen it stays pressed in. */
export const HeaderDoor = forwardRef<HTMLButtonElement, ButtonProps & { icon?: ReactNode }>(
  ({ icon, className, children, title, ...props }, ref) => {
    const door = (
      <Button
        ref={ref}
        variant="outline"
        size="sm"
        className={cn(HEADER_CONTROL, "max-w-56 aria-expanded:bg-[color:var(--color-overlay-3)]", className)}
        {...props}
      >
        {icon}
        <span className="min-w-0 truncate">{children}</span>
      </Button>
    );
    // At once and on keyboard focus, where a native `title` waits.
    return title ? <Tooltip content={title} side="bottom">{door}</Tooltip> : door;
  },
);
HeaderDoor.displayName = "HeaderDoor";
