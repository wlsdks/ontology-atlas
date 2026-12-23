import type { useTranslations } from "use-intl";
import type { Dispatch, SetStateAction } from "react";

import type { RetainedAnswerHead } from "@/features/library";
import type { LibrarySelection, LibraryHomeSurface } from "../library-selection";

/** The title bar's own doors: How to use, and Questions (Open saved answer when exactly one is kept). */
export function libraryHomeDoors({ t, homeSurface, setHomeSurface, choose, retainedAnswers }: {
  t: ReturnType<typeof useTranslations<"library">>;
  homeSurface: LibraryHomeSurface;
  setHomeSurface: Dispatch<SetStateAction<LibraryHomeSurface>>;
  choose: (next: LibrarySelection) => void;
  retainedAnswers: readonly RetainedAnswerHead[];
}): LibraryHomeStripDoor[] {
  const soleAnswer = retainedAnswers.length === 1 ? retainedAnswers[0] ?? null : null;
  return [
    {
      id: "guide",
      label: t("home.guide"),
      onPress: () => setHomeSurface((current) => (current === "guide" ? null : "guide")),
      testId: "library-guide-open",
      open: homeSurface === "guide",
    },
    {
      id: "questions",
      label: soleAnswer ? t("home.openAnswer") : t("home.questions", { count: retainedAnswers.length }),
      tooltip: soleAnswer?.title,
      onPress: soleAnswer
        ? () => choose({ kind: "wiki", slug: soleAnswer.slug })
        : () => setHomeSurface((current) => (current === "questions" ? null : "questions")),
      testId: "library-questions-open",
      open: soleAnswer ? undefined : homeSurface === "questions",
    },
  ];
}

/** A Library-wide door: the same on every Sources and Wiki state, so it stands once in the title bar. */
export interface LibraryHomeStripDoor {
  id: "guide" | "questions";
  label: string;
  /** Hover text where it adds to the label: the saved answer's title. */
  tooltip?: string;
  onPress: () => void;
  testId: string;
  /** True while the surface this door opens is up, for `aria-expanded`. */
  open?: boolean;
}
