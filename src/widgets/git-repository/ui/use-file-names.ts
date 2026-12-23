import { useTranslations } from "use-intl";

import { namesOf } from "../lib/file-names";

/** How many files a sentence names before it counts the rest. */
export const FILES_NAMED = 5;

/** The files of a sentence that ends in their names. */
export function useFileNames(): (paths: readonly string[]) => string {
  const t = useTranslations("atlasGit");
  return (paths) => {
    const { names, more } = namesOf(paths, FILES_NAMED);
    return `${names.join(", ")}${more > 0 ? ` ${t("moreSlugs", { count: more })}` : ""}`;
  };
}
