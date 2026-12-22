import { useRef } from "react";

import { cn } from "@/shared/lib/cn";
import { MiddleCutName } from "@/shared/ui/middle-cut-name/middle-cut-name";

import { folderForms } from "../../lib/folder-forms";
import { useShorterUntilFits } from "../../lib/use-shorter-until-fits";

/** The name first and whole; its folder gives way from the front, down to its last `kept` parts, before the name is cut. */
export function HeldName({ path, kept, room }: { path: string; kept: number; room: number }) {
  const boxRef = useRef<HTMLSpanElement | null>(null);
  const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  const forms = folderForms(folder, kept);
  const at = useShorterUntilFits(boxRef, forms.length, `${path}|${kept}|${room}`);
  return (
    <span ref={boxRef} className="flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden">
      <MiddleCutName
        path={path}
        keepEnd={14}
        testId="git-held-name"
        className={cn("font-mono text-body leading-body text-[color:var(--color-text-primary)]", at < forms.length - 1 && "shrink-0")}
      />
      {folder ? (
        <span title={folder} className="shrink-0 font-mono text-label whitespace-nowrap text-[color:var(--color-text-tertiary)]">
          {forms[at]}
        </span>
      ) : null}
    </span>
  );
}
