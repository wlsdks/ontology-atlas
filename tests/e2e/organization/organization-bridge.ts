import { readFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

/**
 * What `organization_overview` answers for the crate's committed English fixture folder
 * (`src-tauri/crates/organization-documents/tests/fixtures/folder`) on 2026-11-25, as the crate
 * printed it. Regenerate it from the crate whenever the overview's shape changes.
 */
export const FIXTURE_OVERVIEW = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "fixture-overview.json"), "utf8")) as OrganizationOverviewJson;

export type OrganizationOverviewJson = {
  documents: Array<{ slug: string; type: string; title: string; summary: string; relations: Array<{ says: string; one: boolean; answers: Array<{ answer: string; to: string | null; standing: boolean; retired: string | null; claims: Array<Record<string, unknown>> }> }>; openQuestions: Array<{ text: string; ask: string | null }>; hasReading: boolean }>;
  accountsDiffer: Array<{ slug: string; says: string; between: string[] }>;
  sourcesUnread: string[];
  [key: string]: unknown;
};

export type JudgedProblem = { where: string; code: string; detail: string };

export type OrganizationBridgeWindow = {
  __organization: {
    overview: OrganizationOverviewJson;
    logged: Array<{ sources: string[]; writer: string }>;
    judged: string[];
    /** What `organization_judge_write` answers for every write. */
    problems: JudgedProblem[];
    /** While true, every `organization_overview` read fails, however often the page reads. */
    readsFail: boolean;
  };
};

export interface OrganizationBridgeOptions {
  problems?: JudgedProblem[];
  readsFail?: boolean;
}

/**
 * Answers the organization commands from `window.__organization.overview`, which a spec may
 * replace while a turn runs, as the agent's writes would change the folder. A ruling marks the
 * other standing answers ruled out and drops the place from `accountsDiffer`; Undo puts back the
 * overview as it was before that ruling.
 */
export async function stubOrganizationBridge(page: Page, overview: OrganizationOverviewJson, options: OrganizationBridgeOptions = {}): Promise<void> {
  await page.addInitScript(({ initial, problems, readsFail }) => {
    const target = window as unknown as OrganizationBridgeWindow & {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    };
    target.__organization = { overview: initial, logged: [], judged: [], problems, readsFail };
    const beforeRuling = new Map<string, OrganizationOverviewJson>();
    const internals = target.__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    const later = <T,>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 40));
    internals.invoke = (command, args = {}) => {
      const state = target.__organization;
      if (command === "organization_overview") {
        if (state.readsFail) {
          return new Promise((_, reject) => setTimeout(() => reject("io: the folder could not be read"), 40));
        }
        return later(structuredClone(state.overview));
      }
      if (command === "organization_judge_write") {
        state.judged.push(String(args.path));
        return later(structuredClone(state.problems));
      }
      if (command === "organization_log_read") {
        state.logged.push({ sources: args.sources as string[], writer: String(args.writer) });
        return later(null);
      }
      if (command === "organization_rule") {
        const { slug, says, answer, today } = args as Record<string, string>;
        beforeRuling.set(`${slug}\u0000${says}`, structuredClone(state.overview));
        const next = structuredClone(state.overview);
        let ruled = 0;
        for (const document of next.documents) {
          if (document.slug !== slug) continue;
          for (const relation of document.relations) {
            if (relation.says !== says) continue;
            for (const candidate of relation.answers) {
              if (!candidate.standing || (candidate.to ?? candidate.answer) === answer) continue;
              candidate.standing = false;
              candidate.retired = "ruledOut";
              for (const claim of candidate.claims) claim.ruledOut = today;
              ruled += candidate.claims.length;
            }
          }
        }
        next.accountsDiffer = next.accountsDiffer.filter((row) => row.slug !== slug || row.says !== says);
        state.overview = next;
        return later(ruled);
      }
      if (command === "organization_restore") {
        const key = `${String(args.slug)}\u0000${String(args.says)}`;
        const earlier = beforeRuling.get(key);
        if (earlier) state.overview = earlier;
        beforeRuling.delete(key);
        return later(earlier ? 1 : 0);
      }
      return inner(command, args);
    };
  }, { initial: overview, problems: options.problems ?? [], readsFail: options.readsFail ?? false });
}

export const setOverview = (page: Page, overview: OrganizationOverviewJson) =>
  page.evaluate((next) => { (window as unknown as OrganizationBridgeWindow).__organization.overview = next; }, overview);

export const bridgeState = (page: Page) =>
  page.evaluate(() => (window as unknown as OrganizationBridgeWindow).__organization);

/** Lets every later `organization_overview` read answer. */
export const letReadsSucceed = (page: Page) =>
  page.evaluate(() => { (window as unknown as OrganizationBridgeWindow).__organization.readsFail = false; });
