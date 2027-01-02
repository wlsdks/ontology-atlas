import { readFileSync } from "node:fs";
import path from "node:path";

import type { NewTaskAgentsOutput } from "../../src/shared/contract/new-tasks";

type AgentOfATask = NewTaskAgentsOutput["agents"][number];

const NOT_HERE: readonly AgentOfATask[] = [
  { id: "copilot", name: "GitHub Copilot", tellsByItself: true, isHere: false, install: "npm install -g @github/copilot", installPage: "https://github.com/github/copilot-cli#installation" },
  { id: "opencode", name: "OpenCode", tellsByItself: false, isHere: false, install: "npm install -g @opencode/cli@latest", installPage: "https://github.com/anomalyco/opencode#installation" },
  { id: "antigravity", name: "Antigravity", tellsByItself: false, isHere: false, install: "curl -fsSL https://antigravity.google/cli/install.sh | bash", installPage: "https://antigravity.google/docs/install/" },
];

/** The agents a task can be given to, of which those named are on this computer. */
export const taskAgents = (here: readonly string[] = []): AgentOfATask[] => NOT_HERE.map((agent) => ({ ...agent, isHere: here.includes(agent.id) }));

const listed = JSON.parse(readFileSync(path.join(process.cwd(), "src-tauri/crates/agent-setup/src/listed-agents.json"), "utf8")) as { agents: { id: string; name: string; icon: string | null }[] };

/** Every agent Atlas lists, as it finds them on a computer that has Claude Code alone. */
export const LISTED_RUNTIMES = listed.agents.map(({ id, name, icon }) => ({ id, label: name, icon, cliPath: id === "claude-acp" ? "/usr/local/bin/claude" : null }));
