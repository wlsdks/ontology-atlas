/** Where a module of tests starts inside a file: an item for tests alone, as an import at the head, ends nothing. */
const INLINE_TESTS = /#\[cfg\((?:all\()?test\b[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*mod \w+ \{/;

/** The shipped part of a Rust file that keeps its tests at its end. */
export const shippedRust = (source: string): string => source.split(INLINE_TESTS)[0] ?? '';
