import { isWikiFolderCode } from "@/shared/lib/library/wiki-report";

/** One finding; `message` stays the validator's English for agents, `detail` is its localizable pieces. */
export interface WikiProblemLike {
  code: string;
  message: string;
  line?: number;
  detail?: { key: string; values?: Record<string, string> };
}

export interface WikiVerdictLike {
  ok: boolean;
  firstProblem: string | null;
  firstProblemMessage: string | null;
  problemCount: number;
  problems: ReadonlyArray<WikiProblemLike>;
}

/**
 * The folder and advisory code sets live in `src-tauri/crates/wiki-pages/src/wiki_template.rs` and `src-tauri/crates/wiki-pages/src/folder_judgement.rs` so the app and MCP split
 * findings one way.
 */
export { isWikiFolderCode };
