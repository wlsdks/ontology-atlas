import { josa } from "@/shared/lib/locale-text/ko-josa";

export type LibraryLabelT = (key: string, values?: Record<string, string | number>) => string;

/** Each is read in Korean with an open last syllable, which decides its particle. */
const RUNTIME_NAMES: Record<string, string> = { claude: "Claude", codex: "Codex", gemini: "Gemini" };

export function writerName(createdBy: string, t: LibraryLabelT): string {
  if (createdBy === "human") return t("wiki.writer.human");
  const [, kind, id] = /^(agent|model|round):(.+)$/.exec(createdBy) ?? [];
  if (!id) return createdBy;
  // A `round:` carries the name the person gave an automation. `agent:claude-acp`, `agent:codex-acp`:
  // the runtime id carries a suffix the greeting adds; the person knows the tool by its first word.
  const known = kind === "agent" ? Object.keys(RUNTIME_NAMES).find((key) => id === key || id.startsWith(`${key}-`)) : undefined;
  return known ? RUNTIME_NAMES[known]! : id;
}

/**
 * Who wrote a wiki page and how far it is, as one phrase: "draft" alone was read as the state of what
 * the page describes. `created_by` and `status` are contract words (`agent:claude`, `human`; `draft`,
 * `reviewed`); another writer is named as written, another status is left to the file.
 */
export function writtenBy(createdBy: unknown, status: unknown, t: LibraryLabelT): string {
  const state = typeof status === "string" ? status : "";
  if (typeof createdBy !== "string" || !createdBy) return t("wikiReader.writtenByUnknown", { status: state });
  const writer = writerName(createdBy, t);
  const particle = Object.values(RUNTIME_NAMES).includes(writer) ? "가" : josa(writer, "subject");
  return t("wikiReader.written", { status: state, writer, josa: particle });
}
