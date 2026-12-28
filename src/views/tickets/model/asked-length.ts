/** As many as Atlas writes into a ticket; Rust refuses a longer one. */
export const MOST_CHARACTERS = 300;

/** By how many characters `asked` is too long; at most 0 where it fits. */
export const charactersOver = (asked: string): number => [...asked.trim()].length - MOST_CHARACTERS;
