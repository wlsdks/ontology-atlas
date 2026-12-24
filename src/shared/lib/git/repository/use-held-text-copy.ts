import { useTranslations } from "use-intl";

import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

import { gitHeldText } from "./discard";

/** Copies the kept text for a person whose file has newer changes, so neither of the two is lost. */
export function useHeldTextCopy(vaultPath: string, putBack: number): { words: string; onCopy: () => void } {
  const t = useTranslations("atlasGit");
  const { state, copy, fail } = useCopyFeedback();
  const copyIt = async () => {
    try {
      const text = await gitHeldText(vaultPath, putBack);
      if (text === null) fail();
      else await copy(text);
    } catch (error) {
      reportWebviewError("unhandledrejection", error);
      fail();
    }
  };
  const words = state === "copied" ? t("copied") : state === "failed" ? t("copyFailed") : t("held.copyText");
  return { words, onCopy: () => void copyIt() };
}
