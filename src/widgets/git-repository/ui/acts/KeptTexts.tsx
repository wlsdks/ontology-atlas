import { useTranslations } from "use-intl";

import type { TextAside } from "@/shared/contract/branch-acts";

/** A merge cut off over a big folder can leave thousands of texts; the rest is counted. */
const TEXTS_NAMED = 50;

/** Texts of the person's that an act keeps in Git's folder: each by its file, and where it lies. */
export function KeptTexts({ texts, testId }: { texts: readonly TextAside[]; testId: string }) {
  const t = useTranslations("atlasGit.pullNotice");
  return (
    <ul data-testid={testId} className="mt-1 flex max-h-40 flex-col gap-1.5 overflow-y-auto text-[color:var(--color-text-secondary)]">
      {texts.slice(0, TEXTS_NAMED).map(({ name, heldBy }) => (
        <li key={heldBy} className="wrap-anywhere">
          {name === "" ? null : <span className="block text-[color:var(--color-text-primary)]">{name}</span>}
          <span className="block font-mono text-label select-text">{heldBy}</span>
        </li>
      ))}
      {texts.length > TEXTS_NAMED ? <li>{t("more", { count: texts.length - TEXTS_NAMED })}</li> : null}
    </ul>
  );
}
