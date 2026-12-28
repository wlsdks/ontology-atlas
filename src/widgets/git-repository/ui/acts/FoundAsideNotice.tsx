import type { ReactNode } from "react";
import { useTranslations } from "use-intl";

import { Button } from "@/shared/ui";

import type { FoundNotice } from "../../model/found-aside";
import { useNamedFiles } from "../../model/use-refusal-words";
import { NOTICE_LINES, NoticeCard } from "./NoticeCard";

/** Where the files are now that an act which was cut off had set aside. */
export function FoundAsideNotice({ notice: { found, isHeldUp }, onOpenStash, onClose }: { notice: FoundNotice; onOpenStash: (hash: string) => void; onClose: () => void }) {
  const t = useTranslations("atlasGit.act");
  const pull = useTranslations("atlasGit.pullNotice");
  const named = useNamedFiles();
  const files = (["back", "beside", "kept"] as const).filter((part) => found[part].length > 0);
  const [stash] = found.stashes;
  const lines: [string, ReactNode][] = [
    ...files.map((part): [string, ReactNode] => [part, t(`found.${part}`, { files: named(found[part]) })]),
    ...(stash === undefined ? [] : [["stashes", t(files.length > 0 ? "found.stashesToo" : "found.stashesAll")] as [string, ReactNode]]),
  ];
  return (
    <NoticeCard
      testId="git-found-aside"
      // Edits that are only in Stashes may be those of a Pull or a merge as well.
      title={files.length > 0 ? t("found.title") : pull("aside")}
      about={String(isHeldUp)}
      takesFocus={isHeldUp}
      presses={stash === undefined ? null : <Button size="sm" variant="outline" onClick={() => onOpenStash(stash)}>{t("found.show")}</Button>}
      onClose={onClose}
    >
      <ul className={NOTICE_LINES}>
        {lines.map(([part, words]) => <li key={part} data-part={part} className="wrap-anywhere text-pretty">{words}</li>)}
      </ul>
      {isHeldUp ? <p className="mt-2 text-[color:var(--color-text-primary)]">{t("found.again")}</p> : null}
    </NoticeCard>
  );
}
