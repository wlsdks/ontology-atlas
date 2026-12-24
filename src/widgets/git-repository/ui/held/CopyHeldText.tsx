import { useTranslations } from "use-intl";

import { gitHeldText } from "@/shared/lib/git/repository/discard";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";

import { SentencePress } from "../form/FormSentence";

/** Gives the kept text to a person whose file has newer changes, so neither of the two is lost. */
export function CopyHeldText({ vaultPath, putBack }: { vaultPath: string; putBack: number }) {
  const t = useTranslations("atlasGit");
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
  return (
    <SentencePress onClick={() => void onCopy()}>
      {state === "copied" ? t("copied") : state === "failed" ? t("copyFailed") : t("held.copyText")}
    </SentencePress>
  );
}
