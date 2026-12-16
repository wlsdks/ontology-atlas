/**
 * The fold a drawn row compares text with: NFC first, since Hangul arrives decomposed from macOS
 * file names and the clipboard, then lower case and single spaces. Rust ranks and filters with the
 * same fold (`name_match::text::normalize_for_match`); this one only reads what is on screen.
 */
export function normalizeForMatch(value: string): string {
  return value.normalize("NFC").toLowerCase().trim().replace(/\s+/g, " ");
}
