import type { useTranslations } from "use-intl";

import { passageLabelFor, passageLabelText } from "@/features/library";

import { useCitedPassage } from "@/shared/lib/library/use-cited-passage";

/**
 * Why the place a citation named is not among the lines shown: the file changed, the heading repeats,
 * or the format gives Atlas no text. It never offers a nearby line as the cited one.
 */
export function MissingCitation({ path, anchor, rootPath, mtime, t }: {
  path: string;
  anchor: string;
  rootPath: string | null;
  mtime: number | undefined;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const read = useCitedPassage({ citation: { path, anchor }, rootPath, mtime, enabled: true });
  const passage = read?.passage;
  if (!passage || passage.state === "resolved") return null;
  const place = passageLabelText(passageLabelFor(anchor, [], path), anchor, t);
  return (
    <div data-testid="library-source-citation-missing" data-state={passage.state} className="mb-5 flex flex-col gap-1 rounded-card bg-[color:var(--color-overlay-1)] px-4 py-3 text-body leading-body text-[color:var(--color-text-secondary)] [overflow-wrap:break-word] [word-break:keep-all]">
      <p>
        {passage.state === "no-text"
          ? t(passage.format === "pdf" ? "source.passage.noText" : "source.passage.noTextOtherFormat", { label: place })
          : t(passage.stopped ? "source.passage.missingStopped" : "source.passage.missing", { anchor })}
      </p>
      {passage.candidates.length > 0 ? (
        <p className="text-[color:var(--color-text-tertiary)]">
          {t("source.passage.ambiguous", { candidates: passage.candidates.map((one) => `#${one}`).join(", ") })}
        </p>
      ) : null}
    </div>
  );
}
