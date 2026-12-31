import path from "node:path";

import { ESLint } from "eslint";
import { expect, it } from "vitest";

const eslint = new ESLint({ cwd: path.resolve(__dirname, "../../..") });

/** The lines the two rules refuse when `code` stands in a file of `src/`. */
async function refusedLines(code: string, filePath: string): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages
    .filter((message) => ["no-alert", "no-restricted-properties", "text-locale/names-its-locale"].includes(message.ruleId ?? ""))
    .map((message) => message.line);
}

const PLANTED = [
  "export const ask = (name: string) => confirm(name);",
  "export const tell = (name: string) => window.alert(name);",
  "export const read = (name: string) => globalThis.prompt(name);",
  "export const worker = (name: string) => self.confirm(name);",
  "export const order = (a: string, b: string) => a.localeCompare(b);",
  "export const fold = (a: string) => a.trim().toLocaleLowerCase();",
  "export const loud = (a?: string) => a?.toLocaleUpperCase();",
  "export const sorted = (names: string[]) => Map.groupBy(names, (name) => name[0]);",
  "export const filed = (names: string[]) => Object.groupBy(names, (name) => name[0]!);",
].join("\n");
const ALLOWED = [
  "export const pinned = (a: string, b: string) => a.localeCompare(b, 'en') || Number(a.toLocaleLowerCase('und') < b.toLowerCase());",
  "export const own = (confirm: () => void) => confirm();",
].join("\n");

it.each(["src/views/home/lib/planted.ts", "src/widgets/ontology-map/planted.tsx", "src/entities/analysis-record/model/planted.mts"])(
  "refuses a native dialog, text read in the computer's language and a call macOS 14.0 lacks in %s",
  async (file) => {
    expect(await refusedLines(PLANTED, file)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(await refusedLines(ALLOWED, file)).toEqual([]);
  },
);
