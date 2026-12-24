import type { useTranslations } from "use-intl";

import type { AnswerHistoryProblem } from "@/shared/lib/open-vault/library-protocol";
import { cn } from "@/shared/lib/cn";
import { controlClass } from "@/shared/ui";
import { DOCUMENT_COLUMN } from "@/widgets/docs-vault";

/** Why its history cannot be followed, right under the facts of a saved answer; most have nothing to say. */
export function AnswerHistoryNote({ problem, isBlocked, t }: {
  problem: AnswerHistoryProblem | null;
  /** Its own frontmatter is what a rewrite refuses. */
  isBlocked: boolean;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  if (!isBlocked && problem === null) return null;
  return (
    <div className={DOCUMENT_COLUMN}>
      <p data-testid={isBlocked ? "answer-refresh-blocked-history" : "answer-history-problem-line"} className="mt-3 break-keep text-label leading-body text-[color:var(--color-text-tertiary)]">
        {t(isBlocked ? "answers.refreshBlockedHistory" : problem === "missing" ? "answers.historyMissing" : "answers.historyBroken")}
      </p>
    </div>
  );
}

/** After a saved answer: the way back to the others, and writing it again when nothing asked for that. */
export function AnswerFoot({ onHome, onRewrite, busy, t }: {
  onHome: () => void;
  /** Null while the band over the answer has the press, or no agent can take it. */
  onRewrite: (() => void) | null;
  busy: boolean;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const link = controlClass({ shape: "link", tone: "muted", hoverInk: "strong", className: "text-body" });
  return (
    <section data-testid="retained-answer-footer" className={cn(DOCUMENT_COLUMN, "mt-6 w-full pb-8")}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[color:var(--color-divider)] pt-4">
        <button type="button" onClick={onHome} data-testid="answer-back-home" className={link}>{t("answers.back")}</button>
        {onRewrite ? (
          <button type="button" onClick={onRewrite} disabled={busy} data-testid="answer-refresh-again" className={cn(link, "ml-auto")}>{t("answers.refresh")}</button>
        ) : null}
      </div>
    </section>
  );
}
