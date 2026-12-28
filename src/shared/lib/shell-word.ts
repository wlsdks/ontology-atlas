/** `text` as one word of a shell's line, whatever is in it: plain names, Korean ones too, stay as they are. */
export function shellWord(text: string): string {
  return /^[\w@%+=:,./~\-\p{L}\p{M}\p{N}]+$/u.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`;
}
