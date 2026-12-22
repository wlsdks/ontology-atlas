import { oneOf, screenSearch, type ScreenSearch } from "@/shared/lib/navigation/search-text";

const FIELDS = { tab: oneOf(["ontology"]) };

/** `/git`'s query. No `tab` is the repository; `ontology` is the reading tab, whatever its name on screen. */
export const gitSearch = screenSearch(FIELDS);

export type GitSearch = ScreenSearch<typeof FIELDS>;
