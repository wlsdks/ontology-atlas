import { useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { controlClass } from "@/shared/ui";

/** Why a commit was made: at most three lines of its first paragraph, so its files are near, and the rest on a press. */
export function CommitBody({ text }: { text: string }) {
  const t = useTranslations("atlasGit");
  const ref = useRef<HTMLParagraphElement | null>(null);
  const [isWhole, setWhole] = useState(false);
  const [isCut, setCut] = useState(false);
  const first = text.split("\n\n", 1)[0]!;
  const hasMore = isCut || first !== text;
  useLayoutEffect(() => {
    const words = ref.current;
    if (!words || isWhole) return undefined;
    const read = () => setCut(words.scrollHeight > words.clientHeight + 1);
    read();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(read);
    observer.observe(words);
    return () => observer.disconnect();
  }, [text, isWhole]);
  return (
    <div className="mt-2 max-w-(--git-measure)">
      <p ref={ref} data-testid="git-commit-body" className={cn("text-body-lg text-pretty break-words whitespace-pre-wrap text-[color:var(--color-text-secondary)]", !isWhole && "line-clamp-3")}>{isWhole ? text : first}</p>
      {hasMore ? (
        <button type="button" aria-expanded={isWhole} onClick={() => setWhole(!isWhole)} className={controlClass({ shape: "link", size: "lg", tone: "secondary", underline: "rest", hoverInk: "strong", className: "mt-0.5" })}>
          {t(isWhole ? "commit.lessBody" : "commit.moreBody")}
        </button>
      ) : null}
    </div>
  );
}
