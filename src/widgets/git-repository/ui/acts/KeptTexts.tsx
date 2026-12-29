import type { ReactNode } from "react";
import { useTranslations } from "use-intl";

import type { TextAside } from "@/shared/contract/branch-acts";

/** A merge cut off over a big folder can leave thousands; the rest is counted. */
const NAMED = 50;

/** Rows of a notice under the sentence that says what became of them. */
function NoticeRows<Row>({ rows, keyOf, heading, testId, children }: { rows: readonly Row[]; keyOf: (row: Row) => string; heading: string | null; testId: string; children: (row: Row) => ReactNode }) {
  const t = useTranslations("atlasGit.pullNotice");
  if (rows.length === 0) return null;
  return (
    <>
      {heading === null ? null : <p className="mt-2 text-pretty text-[color:var(--color-text-primary)]">{heading}</p>}
      <ul data-testid={testId} className="mt-1 flex max-h-40 flex-col gap-1.5 overflow-y-auto text-[color:var(--color-text-secondary)]">
        {rows.slice(0, NAMED).map((row) => <li key={keyOf(row)} className="wrap-anywhere">{children(row)}</li>)}
        {rows.length > NAMED ? <li>{t("more", { count: rows.length - NAMED })}</li> : null}
      </ul>
    </>
  );
}

const PATH = "block font-mono text-label select-text";

export function NoticeFiles({ files, heading, testId }: { files: readonly string[]; heading: string | null; testId: string }) {
  return <NoticeRows rows={files} keyOf={(file) => file} heading={heading} testId={testId}>{(file) => <span className={PATH}>{file}</span>}</NoticeRows>;
}

/**
 * What an act keeps in Git's folder: texts of the person's, each by its file and where it lies, and apart from
 * them the notes of Atlas that nobody can follow. `title` stands over all of it and is not said twice.
 */
export function KeptTexts({ texts, heading, title = null, testId }: { texts: readonly TextAside[]; heading: string; title?: string | null; testId: string }) {
  const t = useTranslations("atlasGit.act");
  const unlessTitle = (words: string) => (words === title ? null : words);
  return (
    <>
      <NoticeRows rows={texts.filter(({ isNote }) => !isNote)} keyOf={({ heldBy }) => heldBy} heading={unlessTitle(heading)} testId={testId}>
        {({ name, heldBy }) => (
          <>
            <span className="block text-[color:var(--color-text-primary)]">{name === "" ? t("keptNameless") : name}</span>
            <span className={PATH}>{heldBy}</span>
          </>
        )}
      </NoticeRows>
      <NoticeFiles files={texts.filter(({ isNote }) => isNote).map(({ heldBy }) => heldBy)} heading={unlessTitle(t("noteUnread"))} testId={`${testId}-notes`} />
    </>
  );
}
