import { parseFrontmatter, readLeadParagraph, recordedTitles } from "@/shared/lib/vault-document/parse-frontmatter";
import { applyFrontmatterUpdates } from "./frontmatter-updates";

/**
 * The concept panel's description is the paragraph `readLeadParagraph` finds. These edit that
 * paragraph and the title heading in the raw file, leaving every other byte alone.
 */

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;
const TITLE_HEADING = /^ {0,3}#\s+(.+?)(?:\s+#+)?\s*$/;

function splitBody(raw: string): { head: string; lines: string[] } {
  const match = raw.match(FRONTMATTER);
  const head = match ? match[0] : "";
  return { head, lines: raw.slice(head.length).split("\n") };
}

function skipBlank(lines: readonly string[], from: number): number {
  let i = from;
  while (i < lines.length && !lines[i].trim()) i += 1;
  return i;
}

/** Writes nothing when the opening cannot be read safely: the panel did not show those words. */
export function replaceLeadParagraph(raw: string, next: string, titles: readonly string[]): string {
  const { head, lines } = splitBody(raw);
  const { start, end, unsafe } = readLeadParagraph(raw.slice(head.length), titles);
  if (unsafe) return raw;
  const text = next.trim().replace(/\s*\n\s*/g, " ");

  if (end > start) {
    if (text) lines.splice(start, end - start, text);
    else lines.splice(start, skipBlank(lines, end) - start);
  } else if (text) {
    const insert = start < lines.length && lines[start] !== "" ? [text, ""] : [text];
    if (start > 0 && lines[start - 1].trim()) insert.unshift("");
    lines.splice(start, 0, ...insert);
    if (start + insert.length >= lines.length) lines.push("");
  }
  return head + lines.join("\n");
}

/** A document's description where it stands: the frontmatter's when one is written, else the first paragraph. */
export function replaceDescription(raw: string, next: string): string {
  const { frontmatter } = parseFrontmatter(raw);
  const written = frontmatter.description;
  return typeof written === "string" && written.trim()
    ? applyFrontmatterUpdates(raw, { description: next.trim() || null })
    : replaceLeadParagraph(raw, next, recordedTitles(frontmatter));
}

export function renameTitleHeading(raw: string, previous: string, next: string): string {
  const { head, lines } = splitBody(raw);
  const i = skipBlank(lines, 0);
  const heading = lines[i]?.match(TITLE_HEADING);
  if (!heading || heading[1].trim() !== previous.trim()) return raw;
  lines[i] = `# ${next.trim()}`;
  return head + lines.join("\n");
}
