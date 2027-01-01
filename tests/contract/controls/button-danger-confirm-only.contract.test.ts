import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * `Button` with the danger variant is only for the confirm step of an irreversible action. Every
 * use carries `data-confirm-step` and every file using it is listed with its confirm row.
 */
const CONFIRM_ROWS: Record<string, { row: string }> = {
  "src/app/router/LeaveQuestion.tsx": {
    row: "Discard unsaved text — the question a move out of a form opens, beside Keep editing.",
  },
  "src/features/agent-setup/ui/AgentRemoval.tsx": {
    row: "Remove an agent Atlas set up — the dialog Remove opens, naming what it deletes and what it ends, beside Keep it.",
  },
  "src/features/project-edit/ui/project-form-action-rows.tsx": {
    row: "Delete a project — the alert dialog opened by the edit form's Delete row, beside Cancel.",
  },
  "src/views/architecture/ui/rule-versions/RuleVersionsView.tsx": {
    row: "Delete a saved version of the rules — the question its Delete opens, naming the version, beside Cancel.",
  },
  "src/views/automations/ui/AutomationScheduleActions.tsx": {
    row: "Remove a schedule — shown only after the trash icon was pressed, beside Cancel.",
  },
  "src/views/automations/ui/organization/RemoveAutomationDialog.tsx": {
    row: "Remove an automation's file — the alert dialog its Remove opens, naming the file, beside Cancel.",
  },
  "src/views/docs-vault/ui/doc-actions/DeleteDocDialog.tsx": {
    row: "Delete a document — the alert dialog opened by the page's delete door or the palette, beside Cancel.",
  },
  "src/views/organization-map/ui/RemoveConfirm.tsx": {
    row: "Remove an organization document — the question the panel's bin opens, naming what points here, beside Cancel.",
  },
  "src/views/teach-ai/ui/JobMenu.tsx": {
    row: "Remove a taught job — the question its tab's menu opens, naming what goes and the file, beside Cancel.",
  },
  "src/widgets/work-monitor/ui/resources/StopQuestion.tsx": {
    row: "Stop a dev server — the question a port's row asks after Stop server was pressed, beside Cancel.",
  },
  "src/views/this-computer/ui/clean-up/ServerQuestion.tsx": {
    row: "Stop the server that keeps a merged worktree — the question in the place of its bar after Stop was pressed, naming its port, beside Cancel.",
  },
  "src/views/this-computer/ui/ports/ServerArea.tsx": {
    row: "Stop a server — the question in the place of its address after Stop server was pressed, naming its port, beside Cancel.",
  },
  "src/widgets/agent-talk-panel/ui/chat-panel/LeaveConversationQuestion.tsx": {
    row: "End an agent's work — the question New chat, a past chat or a run's request opens while it works, waits or left a command running, beside Keep this chat.",
  },
  "src/widgets/git-repository/ui/acts/DeleteBranchesQuestion.tsx": {
    row: "Delete merged branches — the question the sidebar's Choose to delete opens, listing each with its tick, beside Cancel.",
  },
  "src/widgets/git-repository/ui/pane/DiscardQuestion.tsx": {
    row: "Discard a change nothing can keep — the question under the file's heading, opened by its Discard, beside Cancel.",
  },
  "src/widgets/git-repository/ui/stopped/AbortQuestion.tsx": {
    row: "Abort a merge — the question in the merge's place, opened by its Abort, naming every file whose edits go, beside Cancel.",
  },
  "src/widgets/app-settings-menu/ui/panes/GitAccountsPane.tsx": {
    row: "Remove a Git account — the question in the account's own row, saying that no repository changes, beside Cancel.",
  },
  "src/widgets/git-repository/ui/stopped/SettleAsks.tsx": {
    row: "Take a side over edits nothing can keep — the question under the file's heading, opened by that side's press, beside Cancel.",
  },
  "src/widgets/ontology-map/ui/OntologyMapDetailPanel.tsx": {
    row: "Delete a concept — the confirmation the panel's Edit menu opens, naming what points here, beside Cancel.",
  },
  "src/widgets/workarounds-lens/ui/FixArea.tsx": {
    row: "Discard a fix — the confirmation the lens's Discard opens, naming the worktree and branch it removes, beside Cancel.",
  },
};

const ROOT = process.cwd();

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** The opening tag, ended by brace depth so a `=>` inside a prop does not end it early. */
function openingTag(source: string, from: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = from; i < source.length; i += 1) {
    const c = source[i];
    if (quote) {
      if (c === quote && source[i - 1] !== "\\") quote = null;
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth += 1;
    else if (c === "}") depth -= 1;
    else if (c === ">" && depth === 0) return source.slice(from, i);
  }
  return source.slice(from, from + 2000);
}

const DANGER = /(['"`])danger\1/;

export function dangerUses(raw: string): { marked: number; unmarked: number } {
  const source = stripComments(raw);
  let marked = 0;
  let unmarked = 0;
  for (const m of source.matchAll(/<Button\b/g)) {
    const tag = openingTag(source, m.index ?? 0);
    if (!DANGER.test(tag)) continue;
    if (/\bdata-confirm-step\b/.test(tag)) marked += 1;
    else unmarked += 1;
  }
  for (const m of source.matchAll(/buttonVariants\(\{[^}]*\}\)/g)) {
    if (DANGER.test(m[0])) unmarked += 1; // a class string cannot carry the marker
  }
  return { marked, unmarked };
}

function productionFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        if (name === "node_modules" || name === ".next") continue;
        walk(p);
      } else if (/\.tsx?$/.test(name) && !/\.(test|spec|stories)\.tsx?$/.test(name)) out.push(p);
    }
  };
  walk(join(ROOT, "src"));
  walk(join(ROOT, "app"));
  return out.filter((f) => relative(ROOT, f) !== "src/shared/ui/controls/button.tsx");
}

describe("Button danger is the confirm step only", () => {
  it("detects a marked use, an unmarked use, a ternary and a class-string use", () => {
    expect(dangerUses('<Button variant="danger" data-confirm-step onClick={() => go()}>x</Button>')).toEqual({ marked: 1, unmarked: 0 });
    expect(dangerUses('<Button variant="danger">x</Button>')).toEqual({ marked: 0, unmarked: 1 });
    expect(dangerUses("<Button variant={on ? 'danger' : 'ghost'}>x</Button>")).toEqual({ marked: 0, unmarked: 1 });
    expect(dangerUses("cn(buttonVariants({ variant: 'danger' }))")).toEqual({ marked: 0, unmarked: 1 });
    expect(dangerUses('<Button variant="ghost">danger zone</Button>')).toEqual({ marked: 0, unmarked: 0 });
  });

  it("every use is marked and sits in a listed confirm row", () => {
    const found: Record<string, number> = {};
    const unmarked: string[] = [];
    for (const f of productionFiles()) {
      const { marked, unmarked: bad } = dangerUses(readFileSync(f, "utf8"));
      const rel = relative(ROOT, f);
      if (marked + bad > 0) found[rel] = marked + bad;
      if (bad > 0) unmarked.push(`${rel} (${bad})`);
    }
    expect(Object.keys(found).length, "found no danger use at all — the scan is broken or the list should be empty").toBeGreaterThan(0);
    expect(unmarked, "variant=\"danger\" without data-confirm-step — red is only for the second press of an irreversible action").toEqual([]);
    expect(
      Object.keys(found).sort(),
      "a file uses Button danger outside the listed confirm rows — add it to CONFIRM_ROWS with the row it confirms, or use outline/ghost",
    ).toEqual(Object.keys(CONFIRM_ROWS).sort());
  });
});
