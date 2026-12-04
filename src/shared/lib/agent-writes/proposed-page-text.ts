function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/**
 * The text a file-writing tool asks to leave on disk: its whole `content`, or `current` with one
 * `old_string` replaced (every one with `replace_all`). Null when it cannot be known.
 */
export function proposedPageText(
  rawInput: Record<string, unknown>,
  current: string | null,
): string | null {
  const whole = text(rawInput.content);
  if (whole !== null) return whole;
  const oldString = text(rawInput.old_string);
  const newString = text(rawInput.new_string);
  if (oldString === null || newString === null) return null;
  if (current === null) return null;
  if (oldString === "") return current === "" ? newString : null;
  const matches = current.split(oldString).length - 1;
  const replaceAll = rawInput.replace_all === true;
  if (matches === 0 || (matches > 1 && !replaceAll)) return null;
  const target = newString === "" && !oldString.endsWith("\n") && current.includes(`${oldString}\n`) ? `${oldString}\n` : oldString;
  return replaceAll ? current.split(target).join(newString) : current.replace(target, () => newString);
}
