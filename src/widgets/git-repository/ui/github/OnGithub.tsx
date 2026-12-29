import type { ReactNode } from "react";

import { controlClass } from "@/shared/ui";

/** Leads out of Atlas. The mark before its words says so; alone, `label` names it. */
export function OnGithub({ href, label, children }: { href: string; label?: string; children?: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={href}
      aria-label={label}
      className={
        children === undefined
          ? controlClass({ shape: "icon", size: "sm", tone: "muted", hoverInk: "strong", hoverSurface: "lift", className: "shrink-0" })
          : controlClass({ shape: "link", size: "lg", tone: "strong", underline: "rest", className: "shrink-0 gap-1 whitespace-nowrap" })
      }
    >
      <span aria-hidden data-external-link-marker>↗</span>
      {children}
    </a>
  );
}
