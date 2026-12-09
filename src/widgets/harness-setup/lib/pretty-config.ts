/**
 * A config file as the detail shows it: JSON re-indented to two spaces so each hook sits on its own
 * line, anything else (TOML, YAML, a JSON file that does not parse) exactly as written, and the
 * index of the first line that names the script.
 */
export interface ConfigPreview {
  lines: string[];
  /** Zero-based; `null` when no line names it. */
  hit: number | null;
  format: 'json' | 'text';
}

function asLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * `needle` is the script's path or command as the config writes it; in JSON it may sit escaped, so
 * both spellings are looked for. O(characters of the file).
 */
export function prettyConfig(path: string, text: string, needle: string | null): ConfigPreview {
  let lines: string[] | null = null;
  if (/\.json$/i.test(path)) {
    try {
      lines = asLines(JSON.stringify(JSON.parse(text), null, 2));
    } catch {
      lines = null;
    }
  }
  const format = lines ? 'json' : 'text';
  const shown = lines ?? asLines(text);
  if (!needle) return { lines: shown, hit: null, format };
  const spellings = [needle, JSON.stringify(needle).slice(1, -1)];
  const hit = shown.findIndex((line) => spellings.some((spelling) => line.includes(spelling)));
  return { lines: shown, hit: hit < 0 ? null : hit, format };
}
