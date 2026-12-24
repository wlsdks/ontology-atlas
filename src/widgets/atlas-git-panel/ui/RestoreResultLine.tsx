import { useEffect, useRef, type ReactNode } from "react";
import { useTranslations } from "use-intl";

import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import { cn } from "@/shared/lib/cn";
import { failureCodeOf } from "@/shared/lib/failures/failure-code";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";
import { gitHeldText } from "@/shared/lib/git/repository/discard";
import { gitErrorMessage } from "@/shared/lib/git/tauri-git";
import { controlClass } from "@/shared/ui";

import type { Translator } from "../lib/translator";
import { putBackOf, type RestoreSaid } from "../model/restore-said";

/** Failures whose own sentence says where the document is now. */
const LEFT_ELSEWHERE = new Set(["restore-file-trashed", "git-file-aside", "git-put-back-failed"]);

const nameOf = (path: string) => path.split("/").pop() ?? path;

/** What Discard, Restore or Put back came to, on one line above the columns, and the way back beside it. */
export function RestoreResultLine({ vaultPath, said, busy, onPutBack }: {
  vaultPath: string;
  said: RestoreSaid | null;
  busy: boolean;
  onPutBack: () => void;
}) {
  const t = useTranslations("atlasGit");
  const lookup = useFailureLookup();
  const ref = useRef<HTMLParagraphElement | null>(null);
  /* The pressed button leaves with its result, so the result takes the focus it had. */
  useEffect(() => {
    if (!said) return;
    const active = document.activeElement;
    if (!active || active === document.body) ref.current?.focus({ preventScroll: true });
  }, [said]);
  if (!said) return null;
  const isError = said.kind === "failed" || said.kind === "notBack";
  const text = wordsOf(said, t, (error) => gitErrorMessage(error, lookup));
  const isWithheld = said.kind === "notBack" && said.why.state === "changedSince" && said.why.withheld;
  const wasDeleted = said.kind === "done" && said.wasDeleted;
  const press =
    said.kind === "notBack" && said.why.state === "changedSince" && !isWithheld ? (
      said.why.canCopy ? <CopyKept t={t} vaultPath={vaultPath} putBack={said.putBack} /> : null
    ) : putBackOf(said) !== null ? (
      <Press disabled={busy} data-testid="atlas-git-put-back" onClick={onPutBack}>
        {t(wasDeleted ? "held.deleteAgain" : "discard.putBack")}
      </Press>
    ) : null;
  return (
    <div className="flex min-w-0 items-baseline gap-3">
      <p
        ref={ref}
        tabIndex={-1}
        role="status"
        title={text}
        data-testid={isError ? "atlas-git-restore-error" : "atlas-git-restore-notice"}
        className={cn(
          "git-fade-in max-w-full min-w-0 text-label leading-label focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
          // An error ends with what to fix and a promise with its end, so both wrap; any other notice stays one line.
          isError
            ? "wrap-anywhere text-pretty text-[color:var(--color-danger-text)]"
            : cn(press ? "wrap-anywhere text-pretty" : "truncate", "text-[color:var(--color-text-tertiary)]"),
        )}
      >
        {text}
      </p>
      {press ? <span className="shrink-0">{press}</span> : null}
    </div>
  );
}

function wordsOf(said: RestoreSaid, t: Translator, sentenceOf: (error: unknown) => string): string {
  switch (said.kind) {
    case "failed": {
      const sentence = sentenceOf(said.error);
      return LEFT_ELSEWHERE.has(failureCodeOf(said.error) ?? "") ? sentence : `${sentence} ${t("restoreFailedSafe")}`;
    }
    case "back":
      return t("held.back", { name: nameOf(said.path) });
    case "notBack": {
      const name = nameOf(said.path);
      if (said.why.state === "gone") return t("held.gone");
      return t(said.why.withheld ? "held.changedSinceSecret" : "held.changedSince", { name });
    }
    case "done":
      return doneWords(said, t);
  }
}

function doneWords({ path, isDiscard, wasDeleted, others, result }: Extract<RestoreSaid, { kind: "done" }>, t: Translator): string {
  const isKept = result.putBack !== null && !wasDeleted;
  if (isDiscard) {
    const done = wasDeleted
      ? t("discard.doneDeleted", { name: path })
      : result.trashed
        ? t("discard.doneToTrash", { name: path })
        : isKept
          ? t("discard.done", { name: path })
          : t("discardDone", { path });
    return others > 0 ? `${done} ${t("discardConfirmOthers", { count: others })}` : done;
  }
  if (!result.restored) return t("restoreSame", { path });
  const sentences = [t(result.uncommitted ? "restoreDone" : "restoreDoneCommitted", { path })];
  if (isKept) sentences.push(t("restoreKept"));
  if (result.trashed) sentences.push(t("restoreTrashed"));
  if (others > 0) sentences.push(t("restoreDoneOthers", { count: others }));
  return sentences.join(" ");
}

function CopyKept({ t, vaultPath, putBack }: { t: Translator; vaultPath: string; putBack: number }) {
  const { state, copy, fail } = useCopyFeedback();
  const onCopy = async () => {
    try {
      const text = await gitHeldText(vaultPath, putBack);
      if (text === null) fail();
      else await copy(text);
    } catch (error) {
      reportWebviewError("unhandledrejection", error);
      fail();
    }
  };
  return <Press onClick={() => void onCopy()}>{state === "copied" ? t("copied") : state === "failed" ? t("copyFailed") : t("held.copyText")}</Press>;
}

function Press({ children, ...rest }: Omit<React.ComponentProps<"button">, "type" | "className"> & { children: ReactNode }) {
  return (
    <button type="button" {...rest} className={controlClass({ shape: "link", tone: "strong", underline: "rest" })}>
      {children}
    </button>
  );
}
