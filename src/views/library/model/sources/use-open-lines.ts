import { useEffect, useState } from "react";
import { useLocale } from "use-intl";

import type { DomainOpenLines } from "@/shared/contract/vault";
import { call } from "@/shared/lib/atlas-client/call";

const NOTHING_OPEN: readonly DomainOpenLines[] = [];

/**
 * What the folder's documents say they do not know, by domain, read again when `folderStamp` changes;
 * `null` until its first answer. A read that fails leaves the last answer, or none: the page has
 * another arrangement for a folder that says nothing, and the app log holds why.
 */
export function useOpenLines(rootPath: string | null, folderStamp: unknown): readonly DomainOpenLines[] | null {
  const locale = useLocale();
  const asked = `${locale}:${rootPath}`;
  const [read, setRead] = useState<{ asked: string; domains: readonly DomainOpenLines[] } | null>(null);
  useEffect(() => {
    if (rootPath === null) return;
    let isCurrent = true;
    void call("vault_open_lines", { vaultPath: rootPath, locale }).then((reply) => {
      if (!isCurrent) return;
      if (reply.kind === "ok") setRead({ asked, domains: reply.value.domains });
      else setRead((last) => (last?.asked === asked ? last : { asked, domains: NOTHING_OPEN }));
    });
    return () => {
      isCurrent = false;
    };
  }, [rootPath, locale, asked, folderStamp]);
  if (rootPath === null) return NOTHING_OPEN;
  return read?.asked === asked ? read.domains : null;
}
