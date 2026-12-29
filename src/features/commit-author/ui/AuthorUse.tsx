import { useTranslations } from "use-intl";

import type { GitIdentity } from "@/shared/lib/git/repository/identity";

/** Rust asks for a look at the name, and neither of its other two reasons holds: none of the last commits carries this email. */
export const isAuthorUnfamiliar = (identity: GitIdentity | null): boolean =>
  identity !== null && identity.draw && identity.source !== "repository" && identity.name !== null && identity.email !== null;

/** What the name is for, and where it was set. */
export function AuthorUse({ identity }: { identity: GitIdentity | null }) {
  const t = useTranslations("atlasGit.account");
  const { source = null, sourceName = null } = identity ?? {};
  return (
    <>
      {t("authorUse")}
      {source === "repository" ? <>. {t("fromHere")}</> : sourceName === null ? null : <>. {t.rich("from", { file: sourceName, code: (words) => <span className="font-mono [overflow-wrap:anywhere]">{words}</span> })}</>}
    </>
  );
}
