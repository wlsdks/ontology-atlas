import type { useTranslations } from "use-intl";

import { COMPILE_BATCH_SIZE, type TakeBackImport } from "@/features/library";
import { fileNameJosa } from "@/shared/lib/locale-text/ko-josa";
import { Button } from "@/shared/ui";

import type { AddedSource } from "../../model/sources/use-just-added";
import { WriteNote, WritePress, type SourceWriting } from "./SourcePages";

/** Renamed files told one by one; more are counted, so a hundred added files do not fill the page. */
const RENAMED_TOLD = 3;
/** Other added files offered by name, beside the first, which is open. */
const OTHERS_OFFERED = 2;

/** How many sources came in, the press that writes their pages, each one that had to take another name, and a press to see the rest. */
export function JustAddedBand({ added, waiting, writing, undo, earlierSources, onOpen, t }: {
  added: readonly AddedSource[];
  /** Of them, those a page can be written from; more than one request holds are said by its count. */
  waiting: number;
  writing: SourceWriting;
  /** Takes them back, while nothing was written from them. */
  undo: TakeBackImport | null;
  earlierSources: ReadonlySet<string>;
  onOpen: (path: string) => void;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const renamed = added.filter((one) => one.renamedFrom !== null);
  const [first] = added;
  const earlier = first?.renamedFrom ? `${first.path.slice(0, first.path.length - first.name.length)}${first.renamedFrom}` : null;
  return (
    <section data-testid="library-just-added" aria-live="polite" className="motion-swap-in -mx-4 mt-5 rounded-panel bg-[color:var(--color-overlay-1)] px-4 py-3.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="text-body font-[var(--font-weight-signature)] leading-body text-[color:var(--color-text-primary)]">{t("sources.added", { count: added.length })}</h3>
        {waiting > 0 ? (
          <WritePress writing={writing} testId="library-just-added-compile">
            {waiting > COMPILE_BATCH_SIZE ? t("progress.continue", { count: COMPILE_BATCH_SIZE }) : t("wiki.compile")}
          </WritePress>
        ) : null}
        {undo ? (
          <Button size="sm" variant="ghost" data-testid="library-just-added-undo" onClick={undo.press} className="h-7 flex-none px-3">{t("sources.takeBack")}</Button>
        ) : null}
      </div>
      {waiting > 0 ? <WriteNote writing={writing} /> : null}
      {renamed.length > 0 ? (
        <ul className="mt-1 flex flex-col gap-0.5 text-body leading-body text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">
          {renamed.slice(0, RENAMED_TOLD).map((one) => (
            <li key={one.path} data-testid="library-just-added-renamed">
              {t("sources.renamed", { name: one.renamedFrom!, nameJosa: fileNameJosa(one.renamedFrom!, "topic"), new: one.name, newJosa: fileNameJosa(one.name, "direction") })}
            </li>
          ))}
          {renamed.length > RENAMED_TOLD ? <li>{t("sources.renamedMore", { count: renamed.length - RENAMED_TOLD })}</li> : null}
        </ul>
      ) : null}
      {(earlier && earlierSources.has(earlier)) || added.length > 1 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {earlier && earlierSources.has(earlier) ? (
            <Button size="sm" variant="outline" data-testid="library-just-added-earlier" onClick={() => onOpen(earlier)}>{t("sources.seeEarlier")}</Button>
          ) : null}
          {added.slice(1, 1 + OTHERS_OFFERED).map((one) => (
            <Button key={one.path} size="sm" variant="outline" title={one.name} onClick={() => onOpen(one.path)} className="max-w-64">
              <span className="min-w-0 truncate">{t("sources.seeNamed", { name: one.name })}</span>
            </Button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
