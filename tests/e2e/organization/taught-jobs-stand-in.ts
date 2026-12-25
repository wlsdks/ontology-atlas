import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, type Page } from "@playwright/test";

import type { JobAnswer, JobEntry } from "../../../src/shared/contract/organization";
import type { JobAnswerToKeep } from "../../../src/shared/lib/organization/taught-jobs";
import { fakeOperations } from "../fake-operations";
import type { LibraryWorkHarness } from "../library-work-harness";
import { pickedFolderOpens } from "../picked-folder-opens";

export const SHOP = "/Users/probe/Ontology Atlas/launch";
export const OTHER = "/Users/probe/Ontology Atlas/bakery";
export const TEMPLATE = readFileSync(path.resolve(import.meta.dirname, "../../../templates/organization/_template.md"), "utf8");

type Kept = { rootPath: string; keep: JobAnswerToKeep; today: string };

/** Rust's side of a taught job, for two folders. The harness serves one, so the other has the same files under its own path. */
export async function standInForJobs(page: Page, harness: LibraryWorkHarness, works: readonly { slug: string; title: string }[] = []) {
  const jobs: Record<string, Record<string, { name: string; rules: JobEntry[] }>> = { [SHOP]: {}, [OTHER]: {} };
  const asked: string[][] = [];
  const fileOf = (name: string, work: string | null = null) => `---\ntype: rules\ntitle: "${name}"\n${work ? `work: "${work}"\n` : ""}---\n\n# ${name}\n`;
  const filesNow = async () => (await harness.snapshot(page)).files;
  /** The work a job's file names, when the folder has it. */
  const workOf = (text: string | undefined) => {
    const path = /^work: "(.+)"$/m.exec(text ?? "")?.[1];
    const work = works.find(({ slug }) => slug.normalize("NFC") === path?.normalize("NFC"));
    return work ? { path: work.slug, title: work.title } : null;
  };
  // The bands say which jobs were taught, as the crate reads it from the jobs' files.
  await page.exposeFunction("__withTaughtJobs", async (overview: { workBands: { work: string }[] }) => {
    const files = await filesNow();
    const taught = Object.entries(jobs[SHOP]!).filter(([path]) => path in files);
    return { ...overview, workBands: overview.workBands.map((band) => ({ ...band, jobs: taught.filter(([path]) => workOf(files[path])?.path === band.work).map(([path, { name }]) => ({ path, title: name })) })) };
  });
  await page.exposeFunction("__keepJobAnswer", async ({ rootPath, keep: { job, decidedBy, typedBy }, today }: Kept) => {
    const rule = { decidedBy, typedBy, day: today, replaces: null };
    const receipt = { created: [], changed: [] };
    if (job.kind === "correction" || job.kind === "kept") {
      const file = jobs[rootPath]![job.jobPath]!;
      const number = Math.max(...file.rules.map((one) => one.number)) + 1;
      const old = job.kind === "correction" ? file.rules.find((one) => one.number === job.replaces)! : null;
      const said = job.kind === "correction" ? { about: old!.about, question: old!.question, words: job.words } : job.answer;
      file.rules = [...file.rules.filter((one) => one !== old), { ...rule, ...said, number, isJobSentence: old?.isJobSentence ?? false }];
      return { jobPath: job.jobPath, name: file.name, number, receipt };
    }
    if (!job.answer) throw new Error("a new job is kept with its first answer");
    const jobPath = `organization/rules/${job.name}.md`;
    jobs[rootPath]![jobPath] = {
      name: job.name,
      rules: [{ ...rule, number: 1, about: job.name, question: null, words: job.sentence, isJobSentence: true }, { ...rule, ...job.answer, number: 2, isJobSentence: false }],
    };
    if (rootPath === SHOP) await harness.writeFiles(page, { [jobPath]: fileOf(job.name, job.work) });
    return { jobPath, name: job.name, number: 2, receipt: { created: [{ path: jobPath, sha256: "" }], changed: [] } };
  });
  await page.addInitScript(({ shop, other }) => {
    type Invoke = (command: string, args?: unknown) => Promise<unknown>;
    const held = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke }; __keepJobAnswer: (args: unknown) => Promise<unknown>; __withTaughtJobs: (overview: unknown) => Promise<unknown>; __pick: string };
    held.__pick = shop;
    const inner = held.__TAURI_INTERNALS__.invoke.bind(held.__TAURI_INTERNALS__);
    const named = (value: unknown): unknown => {
      if (typeof value === "string") return value.replace(other, shop);
      if (Array.isArray(value)) return value.map(named);
      return value && Object.getPrototypeOf(value) === Object.prototype ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, named(one)])) : value;
    };
    held.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
      if (command === "pick_vault_directory") return held.__pick;
      if (command === "organization_keep_job_answer") return held.__keepJobAnswer(args);
      const answer = await inner(command, named(args));
      return command === "organization_overview" ? held.__withTaughtJobs(answer) : answer;
    };
  }, { shop: SHOP, other: OTHER });
  await pickedFolderOpens(page);
  await fakeOperations(page, {
    organization_jobs: async ({ vaultPath }) => {
      const files = await filesNow();
      return { jobs: Object.entries(jobs[vaultPath]!).filter(([jobPath]) => jobPath in files).map(([jobPath, { name }]) => ({ jobPath, name, lastDay: null, work: workOf(files[jobPath]) })), notRead: [] };
    },
    organization_job_renamed: ({ jobPath, name }) => {
      const { name: old } = jobs[SHOP]![jobPath]!;
      return { name, before: fileOf(old), after: fileOf(name) };
    },
    organization_job_linked: async ({ jobPath, work }) => {
      const before = (await filesNow())[jobPath]!;
      const bare = before.replace(/^work: .*\n/m, "");
      return { before, after: work ? bare.replace(/^title: .*\n/m, (title) => `${title}work: "${work}"\n`) : bare };
    },
    organization_job: ({ vaultPath, jobPath }) => ({ jobPath, ...jobs[vaultPath]![jobPath]!, notRead: [] }),
    organization_job_copy: ({ vaultPath, jobPath }) => ({ text: `# ${jobs[vaultPath]![jobPath]!.name}\n\nThe rules.`, leftOut: 0 }),
    organization_job_request: ({ ask }) => {
      if (ask.kind === "first") return { prompt: "a job", run: "run", cases: [], rest: "" };
      const cases = ask.cases.kind === "again" ? ask.cases.cases : ask.cases.text.split("\n\n").map((text, at) => ({ number: at + 1, text }));
      asked.push(cases.map(({ text }) => text));
      return { prompt: "cases", run: "run", cases: cases.map(({ number, text }) => ({ number, text, note: null })), rest: "" };
    },
    organization_job_answer: ({ lines }) => {
      const answers = lines.map((line) => JSON.parse(line) as Partial<JobAnswer>);
      return {
        job: answers.find(({ job }) => job)?.job ?? null,
        cases: answers.flatMap(({ cases }) => cases ?? []),
        questions: answers.flatMap(({ questions }) => questions ?? []),
        refusedLines: [],
        rules: [1, 2],
      };
    },
  });
  return { jobs, asked };
}

export const requests = (page: Page, harness: LibraryWorkHarness) => expect.poll(async () => (await harness.snapshot(page)).calls.filter(({ method }) => method === "session/prompt").length);
export const say = (page: Page, harness: LibraryWorkHarness, answers: Partial<JobAnswer>[], endTurn = true) =>
  harness.stream(page, answers.map((one) => `${JSON.stringify(one)}\n`), { perSecond: 60, endTurn });
export const done = (number: number, text: string, asks: string[] = []): Partial<JobAnswer> =>
  ({ cases: [{ number, madeUp: `Case ${number}`, text, blanks: asks.map((name) => ({ name, end: "decide" })), used: [], doubt: null }] });
