import type { DestinationId } from "@/shared/config/destinations";
import type { AppAddress } from "@/shared/lib/navigation/app-address";
import { hangulStartsWith } from "@/shared/lib/search-match/hangul-match";
import { normalizeForMatch } from "@/shared/lib/search-match/normalize-for-match";

/** A screen the palette can open: a destination, or a place inside one that has its own address. */
export interface SearchScreen {
  id: string;
  /** Whose icon the row carries. */
  destination: DestinationId;
  address: AppAddress;
  name: string;
  /** The screen it stands in; absent for a destination. */
  within?: string;
  /** What a person calls the work done there. */
  words: readonly string[];
}

export interface FoundScreen {
  screen: SearchScreen;
  /** The word that found it; absent when its own name did. */
  foundBy?: string;
}

const SCREEN_ROWS = 3;
const SHORTEST_QUERY = 2;

/** Whether `query` begins `term` or one of its words, spaces aside. */
function begins(term: string, query: string): boolean {
  const joined = query.replaceAll(" ", "");
  const words = normalizeForMatch(term).split(" ");
  return words.some((_, from) => {
    const rest = words.slice(from).join("");
    return rest.startsWith(joined) || hangulStartsWith(rest, joined);
  });
}

/** The screens `query` begins to name, the ones it names by their own name first. O(screens · words). */
export function screensNamed(query: string, screens: readonly SearchScreen[]): readonly FoundScreen[] {
  const typed = normalizeForMatch(query);
  if (typed.length < SHORTEST_QUERY) return [];
  const byName: FoundScreen[] = [];
  const byWord: FoundScreen[] = [];
  for (const screen of screens) {
    if (begins(screen.name, typed)) {
      byName.push({ screen });
      continue;
    }
    const foundBy = screen.words.find((word) => begins(word, typed));
    if (foundBy !== undefined) byWord.push({ screen, foundBy });
  }
  return [...byName, ...byWord].slice(0, SCREEN_ROWS);
}
