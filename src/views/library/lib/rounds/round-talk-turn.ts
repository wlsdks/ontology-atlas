import { runRoundTalk, VAULT_MCP_SERVER_NAME, type RoundCall, type RoundChanges } from "@/features/acp-session";
import type { RoundRecord } from "@/entities/library-round";
import { deadline } from "@/shared/lib/scheduling/delays";

import { lastWords, sourceReadsOf, type AgentTurnSummary, type SourceRead } from "./agent-turn-summary";

/** The longest a pass may hold the one-pass lock. */
export const PASS_TIMEOUT_MS = 20 * 60_000;
const READS_SOURCES = `mcp__${VAULT_MCP_SERVER_NAME}__analyze_repo_structure`;
const OF_A_SERVER = "mcp__";
const OVER_TIME = "round-over-time";

/** What Rust holds the pass of each kind to. Where Atlas writes after the turn, the agent writes nothing. */
const MAY_CHANGE: Readonly<Record<RoundRecord["kind"], RoundChanges>> = {
  consistency: "pages",
  service: "pages-and-sources",
  ontology: "nothing",
  recheck: "nothing",
};

export interface RoundTalkTurn {
  folder: string;
  kind: RoundRecord["kind"];
  brief: string;
  locale: string;
  servers: readonly unknown[];
  aborted: Promise<void>;
  /** A page or a source the agent wrote, or may have written. */
  onWritten: (path: string) => void;
  /** A document of the folder the agent has read. */
  onRead: (path: string) => void;
}

/** The turn of one pass in the person's own Claude Code, and what it did, for the ledger. */
export async function runRoundTalkTurn({ folder, kind, brief, locale, servers, aborted, onWritten, onRead }: RoundTalkTurn): Promise<{ failed: boolean; error: string | null } & AgentTurnSummary> {
  const [written, refused, called] = [new Set<string>(), new Set<string>(), new Set<string>()];
  const onCall = ({ does, tool, files, became }: RoundCall) => {
    if (became === "refused") {
      refused.add(files[0] ?? tool);
      return;
    }
    if (tool.startsWith(OF_A_SERVER)) {
      if (became === "done") called.add(tool);
      return;
    }
    if (does === "change") files.forEach(onWritten);
    if (became !== "done") return;
    if (does === "change") files.forEach((file) => written.add(file));
    if (does === "read") files.filter((file) => !file.startsWith("/")).forEach(onRead);
  };
  const stop = new AbortController();
  void aborted.then(() => stop.abort());
  let isOverTime = false;
  const timer = deadline(() => {
    isOverTime = true;
    stop.abort();
  }, PASS_TIMEOUT_MS);
  try {
    const { isWhole, error, answer, given } = await runRoundTalk({ folder, brief, locale, servers, mayChange: MAY_CHANGE[kind] }, { reads: [READS_SOURCES], onCall }, stop.signal);
    const sourceReads = new Map(given.flatMap(sourceReadsOf).map((read): [string, SourceRead] => [`${read.root ?? ""}\0${read.path}`, read]));
    return { failed: !isWhole, error: isOverTime && !isWhole ? OVER_TIME : error, written: [...written], refused: [...refused], called: [...called], ...lastWords(answer), sourceReads: [...sourceReads.values()] };
  } finally {
    timer();
  }
}
