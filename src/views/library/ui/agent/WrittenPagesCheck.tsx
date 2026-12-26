import { useEffect, useState } from "react";
import { useTranslations } from "use-intl";

import { describeWikiProblem } from "@/features/library";
import { failureCodeOf } from "@/shared/lib/failures/failure-code";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { gitDocumentDiff } from "@/shared/lib/git/tauri-git";
import { controlClass } from "@/shared/ui";

import type { PageToLookAt } from "../../model/turns/written-pages";

/** The pages the last request wrote that do not fit the wiki, until each is mended or taken back. */
export function WrittenPagesCheck({ rootPath, found, pages, onOpen }: {
  rootPath: string;
  found: readonly PageToLookAt[];
  pages: ReadonlyMap<string, { title: string }>;
  onOpen: (slug: string) => void;
}) {
  const t = useTranslations("library");
  return (
    <section
      data-testid="library-written-pages"
      role="status"
      className="flex w-full min-w-0 flex-col gap-2 rounded-card border border-[color:var(--color-amber-signal-a60)] bg-[color:var(--color-amber-signal-a16)] px-3 py-2.5 text-label tracking-label text-[color:var(--color-text-secondary)] [word-break:keep-all]"
    >
      <p className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t("wiki.writtenPages.heading", { count: found.length })}</p>
      <ul className="flex max-h-48 list-none flex-col gap-2 overflow-y-auto">
        {found.map((page) => (
          <PageRow key={page.path} page={page} rootPath={rootPath} title={pages.get(page.slug)?.title ?? page.path} onOpen={() => onOpen(page.slug)} />
        ))}
      </ul>
      {found.some(({ canGoBack }) => canGoBack) ? <p>{t("wiki.writtenPages.undo")}</p> : null}
    </section>
  );
}

function PageRow({ page, rootPath, title, onOpen }: { page: PageToLookAt; rootPath: string; title: string; onOpen: () => void }) {
  const t = useTranslations("library");
  const isInGit = useIsInGit(rootPath, page.canGoBack ? null : page.path);
  const [first] = page.problems;
  const sentence = first ? describeWikiProblem(first, t).sentence : null;
  const said = [
    page.isSavedAnswer ? t("wiki.writtenPages.answer") : null,
    page.isUnchecked ? t("wiki.writtenPages.unchecked") : null,
    sentence !== null && page.problems.length > 1 ? t("wiki.writtenPages.more", { first: sentence, count: page.problems.length - 1 }) : sentence,
    page.canGoBack ? null : t("wiki.writtenPages.noUndo"),
    isInGit ? t("wiki.writtenPages.inGit") : null,
  ];
  return (
    <li data-testid="library-written-page" className="flex min-w-0 items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="truncate text-[color:var(--color-text-primary)]" title={page.path}>{title}</p>
        <p className="[overflow-wrap:anywhere]">{said.filter((line) => line !== null).join(" ")}</p>
      </div>
      <button type="button" onClick={onOpen} className={controlClass({ shape: "chip", size: "sm", tone: "secondary", hoverInk: "strong", hoverBorder: "strong", className: "shrink-0 tracking-label" })}>
        {t("wiki.writtenPages.open")}
      </button>
    </li>
  );
}

const holdsAnother = ({ untracked, diff, tooLarge }: { untracked: boolean; diff: string; tooLarge: boolean }) =>
  !untracked && (tooLarge || diff !== "") && !/^new file mode/m.test(diff);

/** Whether the last commit holds another text of the page. `path: null` asks nothing. */
function useIsInGit(rootPath: string, path: string | null): boolean {
  const [held, setHeld] = useState<string | null>(null);
  useEffect(() => {
    if (path === null) return;
    let isWanted = true;
    // Unread, the sentence about Git is left out: it would promise a version nobody saw.
    gitDocumentDiff(rootPath, path)
      .then((read) => {
        if (isWanted && read && holdsAnother(read)) setHeld(path);
      })
      .catch((error: unknown) => {
        if (failureCodeOf(error) !== "git-repo-missing") reportWebviewError("unhandledrejection", error);
      });
    return () => {
      isWanted = false;
    };
  }, [path, rootPath]);
  return path !== null && held === path;
}
