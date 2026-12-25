import { readFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import type { GitDiscardAnswer, GitDiscardQuestion, GitHeldAct, GitPutBackAnswer } from "@/shared/lib/git/repository/discard";

/** Git's answers to Discard and *Put back*, laid over `answerRepository`. Shapes are those Rust recorded. */

type Recorded = { state: string; args: { path?: string }; answer: unknown };

function recorded(command: string, state: string, at?: string): unknown {
  const all = JSON.parse(readFileSync(path.join(process.cwd(), "tests/fixtures/git-screen", `${command}.json`), "utf8")) as Recorded[];
  const found = all.find((each) => each.state === state && (at === undefined || each.args.path === at));
  if (!found) throw new Error(`no recorded ${command} for "${state}" of ${at ?? "any file"}`);
  return structuredClone(found.answer);
}

/** `at` is the recorded path, where several files answer in one state. */
export const discardAsks = (state: string, at?: string) => recorded("git_discard_ask", state, at) as GitDiscardQuestion;
export const discardComesTo = (state: string, at?: string) => recorded("git_discard", state, at) as GitDiscardAnswer;
export const putBackComesTo = (state: string) => recorded("git_put_back", state) as GitPutBackAnswer;
/** The recorded list of held texts: `.env`, a deleted file and two edited ones. */
export const recordedHeld = () => recorded("git_held_texts", "four discarded") as GitHeldAct[];

export interface DiscardAnswers {
  /** By path, or `"*"` for every other file. */
  asks: Record<string, GitDiscardQuestion>;
  comesTo: Record<string, GitDiscardAnswer>;
  /** What *Put back* comes to, the file being back when nothing is said. One a press, the last repeated. */
  putBack?: GitPutBackAnswer[];
  held?: GitHeldAct[];
}

/** Call after `answerRepository`. A discarded file leaves the list and is held; put back, it returns to its place. */
export async function answerDiscards(page: Page, answers: DiscardAnswers): Promise<void> {
  await page.addInitScript(({ asks, comesTo, putBack, held: heldAtFirst }: DiscardAnswers) => {
    type Row = { path: string };
    type Changes = { rows: Row[]; total: number };
    const page = window as unknown as {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      __repository: { changes: Changes[]; calls: { command: string; args: unknown }[] };
    };
    const internals = page.__TAURI_INTERNALS__;
    const fallback = internals.invoke.bind(internals);
    const queue = [...(putBack ?? [])];
    let held = structuredClone(heldAtFirst ?? []);
    let last = 100;
    const away = new Map<number, { row: Row; at: number }>();
    const list = (change: (rows: Row[]) => Row[]) => {
      page.__repository.changes = page.__repository.changes.map((each) => {
        const rows = change([...each.rows]);
        return { ...each, rows, total: rows.length };
      });
    };
    internals.invoke = async (command, args = {}) => {
      if (!/^git_(discard|put_back|held_|show_trashed)/.test(command)) return fallback(command, args);
      page.__repository.calls.push({ command, args });
      const at = String(args.path);
      switch (command) {
        case "git_discard_ask":
          return structuredClone(asks[at] ?? asks["*"]);
        case "git_discard": {
          const answer = structuredClone(comesTo[at] ?? comesTo["*"]!);
          if (answer.state !== "done") return answer;
          const index = page.__repository.changes[0]!.rows.findIndex((row) => row.path === at);
          const row = page.__repository.changes[0]!.rows[index]! as Row & { change?: string; leftOut?: string };
          list((rows) => rows.filter((each) => each.path !== at));
          if (answer.putBack === null) return answer;
          last += 1;
          away.set(last, { row, at: index });
          const isSecret = row.leftOut === "secret";
          const wasDeleted = row.change === "deleted";
          held = [
            { act: "discard", takenAt: Date.now(), putBack: last, files: [{ path: at, putBack: last + 1_000, canCopy: !isSecret && !wasDeleted, withheld: isSecret, wasDeleted }] },
            ...held,
          ];
          return { ...answer, putBack: last };
        }
        case "git_put_back": {
          const answer = queue.length > 1 ? queue.shift()! : queue[0];
          if (answer && answer.state !== "back") return structuredClone(answer);
          const number = Number(args.putBack);
          const back = away.get(number) ?? away.get(number - 1_000);
          if (back) list((rows) => rows.toSpliced(back.at, 0, back.row));
          held = held
            .map((act) => ({ ...act, files: act.files.filter((file) => file.putBack !== number && act.putBack !== number) }))
            .filter((act) => act.files.length > 0);
          return { state: "back", unstaged: false };
        }
        case "git_held_texts":
          return structuredClone(held);
        case "git_held_text":
          return "the kept text\n";
        default:
          return null;
      }
    };
  }, answers);
}
