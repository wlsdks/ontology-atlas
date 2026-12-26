import { useEffect, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { gitConflictImage, type GitConflict } from "@/shared/lib/git/repository/merge";
import { vaultImageUrl } from "@/shared/lib/library/vault-image-url";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

import { nameOf } from "../../lib/file-names";
import { fileSize } from "../../lib/file-size";
import { conflictWord } from "../../model/conflicts";

type Side = "ours" | "theirs";

/** One side as a picture, read when its file comes near the screen. `failed`: its name and size do. */
function useSidePicture(vaultPath: string, path: string, side: Side, isWanted: boolean): string | "failed" | null {
  const [picture, setPicture] = useState<string | "failed" | null>(null);
  useEffect(() => {
    if (!isWanted) return undefined;
    let isOver = false;
    let url: string | null = null;
    const drop = () => {
      if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
    };
    gitConflictImage(vaultPath, path, side)
      .then(async (bytes) => {
        url = bytes && (await vaultImageUrl(new File([bytes], nameOf(path))));
        if (isOver) drop();
        else setPicture(url ?? "failed");
      })
      .catch((error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        if (!isOver) setPicture("failed");
      });
    return () => {
      isOver = true;
      drop();
    };
  }, [vaultPath, path, side, isWanted]);
  return picture;
}

/** A file whose sides are chosen whole: each with its picture, where it is one, its size and its press. */
export function SidePair({ vaultPath, file, titleOf, pressOf }: {
  vaultPath: string;
  file: GitConflict;
  titleOf: (side: Side) => string;
  pressOf: (side: Side) => ReactNode;
}) {
  return (
    <div data-testid="git-sides" className="grid grid-cols-2 gap-5 pr-(--git-edge) pb-3 pl-6 @max-fold/page:pl-(--git-edge)">
      {(["ours", "theirs"] as const).map((side) => (
        <OneSide key={side} vaultPath={vaultPath} file={file} side={side} title={titleOf(side)} press={pressOf(side)} />
      ))}
    </div>
  );
}

function OneSide({ vaultPath, file, side, title, press }: { vaultPath: string; file: GitConflict; side: Side; title: string; press: ReactNode }) {
  const t = useTranslations("atlasGit");
  const locale = useLocale();
  const picture = useSidePicture(vaultPath, file.path, side, file.image);
  const bytes = file.sides[side];
  const isOther = file.settled !== null && conflictWord(file) !== (side === "ours" ? "usesOurs" : "usesTheirs");
  const said = bytes === null ? title : t("merge.sideSize", { side: title, size: fileSize(bytes, locale) });
  return (
    <figure className="flex min-w-0 flex-col">
      {file.image && picture !== "failed" ? (
        <div className={cn("flex flex-1 items-start", picture === null && "min-h-40", isOther && "opacity-(--opacity-stepped-back)")}>
          {picture ? <img src={picture} alt={said} className="block w-full rounded-chip" /> : null}
        </div>
      ) : null}
      <figcaption className={cn("flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-body text-[color:var(--color-text-tertiary)]", file.image && picture !== "failed" && "mt-2")}>
        <span className="min-w-0">{said}</span>
        {press}
      </figcaption>
    </figure>
  );
}
