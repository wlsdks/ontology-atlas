import { useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/shared/lib/cn";
import { MiddleCutName } from "@/shared/ui/middle-cut-name/middle-cut-name";

import { folderForms } from "../../lib/folder-forms";

/** The name first and whole; its folder gives way from the front, down to its last `kept` parts, before the name is cut. */
export function HeldName({ path, kept, room }: { path: string; kept: number; room: number }) {
  const boxRef = useRef<HTMLSpanElement | null>(null);
  const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  const forms = folderForms(folder, kept);
  const fits = `${path}|${kept}|${room}`;
  const [fitted, setFitted] = useState({ fits, cut: 0 });
  if (fitted.fits !== fits) setFitted({ fits, cut: 0 });
  const isShortest = fitted.cut >= forms.length - 1;

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || isShortest || box.scrollWidth <= box.clientWidth) return;
    // What fits is known only once it is laid out; the answer is drawn before anything is painted.
    setFitted({ fits, cut: fitted.cut + 1 });
  }, [fits, fitted.cut, isShortest]);

  return (
    <span ref={boxRef} className="flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden">
      <MiddleCutName
        path={path}
        keepEnd={14}
        testId="git-held-name"
        className={cn("font-mono text-body leading-body text-[color:var(--color-text-primary)]", !isShortest && "shrink-0")}
      />
      {folder ? (
        <span title={folder} className="shrink-0 font-mono text-label whitespace-nowrap text-[color:var(--color-text-tertiary)]">
          {forms[Math.min(fitted.cut, forms.length - 1)]}
        </span>
      ) : null}
    </span>
  );
}
