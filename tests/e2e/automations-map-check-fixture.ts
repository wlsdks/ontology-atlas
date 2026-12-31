import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { createTranslator } from "use-intl";

import { roundFingerprint, type MapCheckSchedule } from "../../src/entities/library-round/model/round-record";
import type { MapCheckFinding, MapCheckResult } from "../../src/shared/lib/automations/tauri-map-check";
import { MACHINE_APPROVALS_STORAGE_KEY, serializeApprovals } from "../../src/shared/lib/connectors/machine-approvals-format";
import type { AnswerOf, OperationFakes } from "../helpers/fake-operations";
import { seedFirstRunSeen } from "./first-run-seed";
import type { FinishedWork } from "../../src/shared/contract/git-history";
import { installDesktopBridge } from "./rounds-desktop-bridge";

/** The Rust side of a map check and of To recheck's own Git walk, answered in the page. */

export const VAULT_ROOT = "/Users/probe/Ontology Atlas/launch";
const DOCUMENT_COMMIT = "d".repeat(40);

export const NIGHTLY: MapCheckSchedule = {
  id: "nightly", name: "Nightly", kind: "mapCheck", cadence: { daily: "03:00", weekdaysOnly: false }, enabled: true,
  createdAt: "2026-12-01T00:00:00.000Z", nextDueAt: "2099-01-01T00:00:00.000Z",
};
export const FROM_CLONE: MapCheckSchedule = { ...NIGHTLY, id: "from-clone", name: "From the clone" };

/** `Pay an invoice` is the one whose code changed after its document; the other two only a check can find. */
export const PAY: MapCheckFinding = { conceptId: "capabilities/pay", rule: "codeChanged", path: "src/pay.ts", date: "2026-12-10T09:00:00.000Z", daysBehind: null };
export const REFUND: MapCheckFinding = { conceptId: "capabilities/refund", rule: "namesGoneFile", path: "src/refund-legacy.ts", date: "2026-11-02T12:00:00.000Z", daysBehind: null };
export const BILLING: MapCheckFinding = { conceptId: "domains/billing", rule: "descriptionBehind", path: "", date: "2026-11-20T09:00:00.000Z", daysBehind: 19 };

export function checkResult(findings: MapCheckFinding[], change: Partial<MapCheckResult> = {}): MapCheckResult {
  return { outcome: "checked", branch: "main", concepts: 84, compared: 84, notDated: 0, leftOut: [], partlyListed: false, hasCode: true, findings, totalFindings: findings.length, wallMs: 2_000, cpuMs: 6_000, ...change };
}

const concept = (kind: string, title: string, extra: string[] = []) => ["---", `kind: ${kind}`, `title: ${title}`, ...extra, "---", "", `${title}.`, ""].join("\n");

const DOCS: Record<string, string> = {
  "domains/billing.md": concept("domain", "Billing"),
  "capabilities/pay.md": concept("capability", "Pay an invoice", ["domain: domains/billing", "path: src/pay.ts"]),
  "capabilities/refund.md": concept("capability", "Refund a payment", ["domain: domains/billing"]),
};

export function manyConcepts(count: number): { docs: Record<string, string>; findings: MapCheckFinding[] } {
  const docs: Record<string, string> = {};
  const findings = Array.from({ length: count }, (_, index): MapCheckFinding => {
    const slug = `capabilities/c${index}`;
    docs[`${slug}.md`] = concept("capability", `Concept ${String(index).padStart(4, "0")}`, ["domain: domains/billing"]);
    return { conceptId: slug, rule: "namesGoneFile", path: `src/gone-${index}.ts`, date: "2026-11-02T12:00:00.000Z", daysBehind: null };
  });
  return { docs, findings };
}

export interface MapCheckFixture {
  schedules?: MapCheckSchedule[];
  /** `map-check-result.json` as text, so a spec can hand over a damaged one. */
  result?: string;
  inGit?: boolean;
  computerFree?: boolean;
  /** The branch checked out; on `main`, the default one, a press is held as the app holds it. */
  branch?: string;
  /** Documents whose corrected words the branch beside the default one could not keep. */
  droppedAside?: string[];
  /** The last work that changed code, and the patch of each of its files that has one. */
  lastWork?: { work: FinishedWork; patches: Record<string, string> };
  docs?: Record<string, string>;
  /** Code that changed after the documents that name it. */
  stalePaths?: string[];
  /** The person's Claude Code, asked in their shell; not found where this is left out. */
  isAgentSignedIn?: boolean;
}

type Stub = {
  __roundsStubFiles: Record<string, string>;
  __TAURI_INTERNALS__: { invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown> };
  __mapCheck: {
    answer: unknown; failure: string | null; hold: boolean; inGit: boolean; refuseResult: boolean; holdResult: boolean; release: () => void;
    /** Each Still true commit asked of Git, in order. */
    commits: { message: string; documents: { path: string; before: string; after: string }[] }[];
  };
};

export async function installMapCheckBridge(page: Page, { schedules = [], result, inGit = true, computerFree = true, branch = "feat/charge-in-two-steps", lastWork, docs = {}, stalePaths = [PAY.path], isAgentSignedIn = false, droppedAside = [] }: MapCheckFixture = {}) {
  const files: Record<string, string> = { ...DOCS, ...docs };
  if (schedules.length > 0) files[".ontology-atlas/map-check-schedule.json"] = `${JSON.stringify({ v: 1, rounds: schedules }, null, 2)}\n`;
  if (result !== undefined) files[".ontology-atlas/map-check-result.json"] = result;
  await seedFirstRunSeen(page);
  await installDesktopBridge(page, { seedRounds: false, allowedHere: false });
  await page.addInitScript(({ files, approvals, inGit, computerFree, branch, lastWork, commit, stalePaths, isAgentSignedIn, droppedAside }) => {
    const stub = window as unknown as Stub;
    Object.assign(stub.__roundsStubFiles, files);
    if (window.localStorage.getItem(approvals.key) === null) window.localStorage.setItem(approvals.key, approvals.value);
    const waiting: (() => void)[] = [];
    const state: Stub["__mapCheck"] = { answer: null, failure: null, hold: false, inGit, refuseResult: false, holdResult: false, release: () => waiting.splice(0).forEach((resolve) => resolve()), commits: [] };
    stub.__mapCheck = state;
    const held = () => new Promise<void>((resolve) => waiting.push(resolve));
    const dated = (lastChangedAt: string) => ({ exists: true, isDir: false, lastCommit: commit, lastChangedAt });
    const moved = Object.fromEntries(stalePaths.map((path) => [path, dated("2026-12-10T09:00:00.000Z")]));
    const answeredAside = new Set<string>();
    const rewordedAside = new Set<string>();
    const isReworded = ({ before, after }: { before: string; after: string }) => [before, after].map((text) => text.split("\n").filter((line) => !line.startsWith("evidence_checked:")).join("\n")).some((text, _, both) => text !== both[0]);
    const isAnswered = (document: string) => answeredAside.has(document) || stub.__roundsStubFiles[document]?.includes(`evidence_checked: ${commit}`) === true;
    const history = () => ({
      documents: { ...moved, ...Object.fromEntries(Object.keys(stub.__roundsStubFiles).filter(isAnswered).map((path) => [path, dated("2026-12-11T09:00:00.000Z")])) },
      cited: moved, others: dated("2026-11-01T09:00:00.000Z"),
    });
    const base = stub.__TAURI_INTERNALS__.invoke;
    const reads: OperationFakes = {
      vault_finished_check: async (input) => {
        if (state.holdResult) await held();
        return (await base("vault_finished_check", input)) as AnswerOf<"vault_finished_check">;
      },
      last_work: async () => {
        if (!state.inGit) return { kind: "unread", why: "no-history" };
        return lastWork ? { kind: "found", work: lastWork.work } : { kind: "no-code", passedOver: 1 };
      },
      cited_code: ({ documents, withLines }) => documents.map(({ document }) => {
        const cites = /`([^`\s]+):L(\d+)-L(\d+)`/.exec(stub.__roundsStubFiles[document] ?? "");
        const patch = withLines ? "@@ -1,3 +1,4 @@\n export function pay() {\n-  charge();\n+  reserve();\n+  capture();\n }\n" : null;
        return { document, says: withLines ? "Charges a card." : null, comparedAt: "2026-12-01T09:00:00.000Z",
          places: cites ? [{ path: cites[1], start: Number(cites[2]), end: Number(cites[3]), pathNow: cites[1], changed: 1, added: 1, patch, removedBy: null, refused: false }] : [] };
      }),
    };
    stub.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
      if (Object.hasOwn(reads, command)) return (reads as Record<string, (input: unknown) => Promise<unknown>>)[command]!(args);
      switch (command) {
        case "git_recheck_state":
          return {
            repository: state.inGit, head: state.inGit ? commit : null, branch: state.inGit ? branch : null, remoteDefault: state.inGit ? "main" : null,
            hold: null, aside: state.inGit && branch === "main" ? { branch: "atlas/recheck", answered: [...answeredAside], reworded: [...rewordedAside], dropped: droppedAside } : null,
            ...(state.inGit && args.listed ? { standing: { parts: (args.listed as { document: string; source: string | null; path: string }[]).map(({ document, source, path }) => ({ document, source, head: commit, codeHead: commit, files: [path], isListed: !isAnswered(document), changes: [{ change: 0, path }] })), changes: [{ commit, subject: "feat(billing): charge a card in two steps", committedAt: "2026-12-10T09:00:00.000Z", breaking: false, reverts: false }] } } : {}),
          };
        case "git_source_briefing_patch": {
          const patch = lastWork?.patches[String(args.path)];
          return { status: patch === undefined ? "unavailable" : "measured", patch: patch ?? "", truncated: false };
        }
        case "git_recheck_diffs":
          return (args.requests as { commit: string; path: string }[]).map((request) => ({ commit: request.commit, path: request.path, refused: false, diff: "@@ -1,2 +1,3 @@\n export function pay() {\n-  charge();\n+  reserve();\n+  capture();\n", lines: 5, cut: false }));
        case "agent_sign_in":
          return isAgentSignedIn ? { is: "program", path: null, version: null, signIn: { is: "signedIn", address: null }, before: null, sameAs: null } : base(command, args);
        case "git_uncommitted_paths":
          return { changed: [], unchecked: [] };
        case "git_recheck_recover":
          return null;
        case "git_recheck_causes":
          return (args.commits as string[]).filter((name) => name === commit).map((name) => ({ commit: name, subject: "feat(billing): charge a card in two steps", committedAt: "2026-12-10T09:00:00.000Z" }));
        case "git_recheck_commit": {
          const asked = args.documents as { path: string; before: string; after: string }[];
          const isAside = branch === "main";
          const documents = asked.filter(({ path }) => !rewordedAside.has(path));
          const awaitsMerge = asked.map(({ path }) => path).filter((path) => rewordedAside.has(path));
          for (const document of documents) {
            if (isAside && isReworded(document)) rewordedAside.add(document.path);
            if (isAside) answeredAside.add(document.path);
            else stub.__roundsStubFiles[document.path] = document.after;
          }
          state.commits.push({ message: String(args.message), documents });
          return { outcome: "committed", commit: "e".repeat(40), written: documents.map((document) => document.path), changedMeanwhile: [], detail: null, hold: null, restored: [], left: [], copy: null, rewritten: [], aside: isAside ? "atlas/recheck" : null, ...(awaitsMerge.length > 0 ? { awaitsMerge } : {}) };
        }
        case "git_recheck_undo": {
          const asked = args.paths as string[];
          const pressed = asked.flatMap((path) => state.commits.flatMap(({ documents }) => documents.filter((document) => document.path === path)).slice(-1));
          for (const document of pressed) {
            rewordedAside.delete(document.path);
            if (!answeredAside.delete(document.path)) stub.__roundsStubFiles[document.path] = document.before;
          }
          return { outcome: "undone", commit: "f".repeat(40), undone: pressed.map((document) => document.path), skipped: [], detail: null };
        }
        case "open_vault_evidence_states":
        case "open_vault_doc_dates":
          // The folder is in no repository unless the fixture says what its history holds.
          return base(command, state.inGit ? { ...args, history: history() } : args);
        case "map_check_may_start":
          return computerFree;
        case "stop_map_check":
          state.answer = { ...(state.answer as object), outcome: "stopped", findings: [], totalFindings: 0 };
          state.release();
          return null;
        case "run_map_check":
          if (state.hold) await held();
          if (state.failure) throw state.failure;
          return state.answer;
        case "write_vault_text_file":
          if (state.refuseResult && args.relativePath === ".ontology-atlas/map-check-result.json") throw new Error("denied");
          return base(command, args);
        default:
          return base(command, args);
      }
    };
  }, {
    files,
    approvals: {
      key: MACHINE_APPROVALS_STORAGE_KEY,
      value: serializeApprovals(schedules.filter((schedule) => schedule.id !== FROM_CLONE.id).map((schedule) => ["round", VAULT_ROOT, schedule.id, roundFingerprint(schedule)])),
    },
    inGit, computerFree, branch, lastWork, commit: DOCUMENT_COMMIT, stalePaths, isAgentSignedIn, droppedAside,
  });
}

/** What the next `run_map_check` does: answer, refuse by name, or wait until it is stopped. */
export async function nextCheck(page: Page, next: Partial<Omit<Stub["__mapCheck"], "release" | "commits">>) {
  await page.evaluate((change) => Object.assign((window as unknown as Stub).__mapCheck, { failure: null, hold: false, refuseResult: false, holdResult: false }, change), next);
}

export async function recheckCommits(page: Page): Promise<Stub["__mapCheck"]["commits"]> {
  return page.evaluate(() => (window as unknown as Stub).__mapCheck.commits);
}

export async function releaseHeld(page: Page) {
  await page.evaluate(() => (window as unknown as Stub).__mapCheck.release());
}

export async function folderFile(page: Page, name: string): Promise<string | undefined> {
  return page.evaluate((path) => (window as unknown as Stub).__roundsStubFiles[path], `.ontology-atlas/${name}`);
}

/** The shipped sentence for a key, in one language, so a spec names what it expects and not a copy of it. */
export function words(locale: string, namespace: string): (key: string, values?: Record<string, string | number | Date>) => string {
  const messages = JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")) as Record<string, never>;
  return createTranslator<Record<string, unknown>>({ locale, messages, namespace: namespace as never }) as never;
}

const WIDTHS = [1440, 1040] as const;

/** Nothing runs past the window, and no word is cut or drawn over its own box, at both widths. */
export async function expectToFit(page: Page, scope: string, state: string) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const spilling = await page.locator(scope).first().evaluate((root) => {
      const page = document.documentElement;
      const wide = [root, ...root.querySelectorAll("*")].filter((element) => {
        const box = element.getBoundingClientRect();
        if (box.width < 2 || element.closest("svg, .sr-only")) return false;
        const holdsText = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "");
        const style = getComputedStyle(element);
        const cutsText = style.textOverflow === "ellipsis" || (holdsText && style.display !== "inline");
        // Part of a pixel is enough for an ellipsis, and `scrollWidth` rounds it away.
        const words = document.createRange();
        words.selectNodeContents(element);
        const isCut = element.scrollWidth > element.clientWidth + 1 || (style.textOverflow === "ellipsis" && words.getBoundingClientRect().width > box.width);
        return box.right > page.clientWidth + 1 || (cutsText && isCut);
      });
      return { page: page.scrollWidth - page.clientWidth, wide: wide.map((element) => `${element.tagName} ${element.getAttribute("data-testid") ?? ""} ${element.textContent?.slice(0, 60)}`) };
    });
    expect(spilling, `${state} at ${width}`).toEqual({ page: 0, wide: [] });
  }
}
