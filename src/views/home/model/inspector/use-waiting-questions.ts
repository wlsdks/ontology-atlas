import { useEffect, useMemo, useState } from "react";
import { useLocale } from "use-intl";

import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { type AppAddress, withSearch } from "@/shared/lib/navigation/app-address";
import { type ForYouVaultRows, readForYouRows } from "@/shared/lib/vault-folder/native-vault/tauri-for-you";

export interface WaitingQuestions {
  /** Zero for a document kept for the person that asks nothing of its own. */
  questions: number;
  address: AppAddress;
}

/**
 * What the chosen concept's document asks the person in Needs you, from the same rows that screen
 * lists; null when it asks nothing, outside the app, or before the first answer. The rows are read
 * once a concept is first chosen and again when the folder changes, the last ones standing meanwhile.
 */
export function useWaitingQuestions(rootPath: string | null, slug: string | null, folderStamp: unknown): WaitingQuestions | null {
  const locale = useLocale();
  const [read, setRead] = useState<{ rootPath: string; rows: ForYouVaultRows | null } | null>(null);
  const asked = slug !== null;
  useEffect(() => {
    if (!rootPath || !asked) return undefined;
    let current = true;
    readForYouRows(rootPath, locale).then(
      (rows) => {
        if (current) setRead({ rootPath, rows });
      },
      (error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        if (current) setRead({ rootPath, rows: null });
      },
    );
    return () => {
      current = false;
    };
  }, [rootPath, locale, folderStamp, asked]);
  return useMemo(() => {
    const rows = read !== null && read.rootPath === rootPath ? read.rows : null;
    if (!rows || slug === null) return null;
    const kept = rows.kept.find((row) => row.slug === slug);
    const questions = kept ? kept.questions.length : rows.questions.filter((row) => row.slug === slug).length;
    return kept || questions > 0 ? { questions, address: withSearch(DESTINATION_ADDRESS.forYou, { concept: slug }) } : null;
  }, [read, rootPath, slug]);
}
