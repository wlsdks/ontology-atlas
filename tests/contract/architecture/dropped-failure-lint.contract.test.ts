import path from "node:path";

import { ESLint } from "eslint";
import { expect, it } from "vitest";

const eslint = new ESLint({ cwd: path.resolve(__dirname, "../../..") });

/** The lines refused for a failure turned into nothing when `code` stands in a file of `src/`. */
async function refusedLines(code: string, filePath: string): Promise<number[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages
    .filter((message) => message.ruleId === "no-restricted-syntax" && message.message.startsWith("A failure turned into null"))
    .map((message) => message.line);
}

const HEAD = "type Reply = { kind: 'ok'; value: string } | { kind: 'failed'; failure: string };";
const PLANTED = [
  HEAD,
  "export const a = (reply: Reply) => (reply.kind === 'ok' ? reply.value : null);",
  "export const b = (reply: Reply) => (reply.kind !== 'ok' ? null : reply.value);",
  "export const c = (reply: Reply) => (reply.kind === 'failed' ? null : reply.value);",
  "export const d = (reply: Reply) => (reply.kind !== 'failed' ? reply.value : null);",
  "export const e = (reply: Reply) => (reply.kind === 'ok' ? reply.value : undefined);",
  "export const f = (read: Promise<string>) => read.catch(() => null);",
].join("\n");
const ALLOWED = [
  HEAD,
  "export const a = (reply: Reply) => (reply.kind === 'ok' ? reply.value : reply.failure);",
  "export const b = (reply: Reply) => (reply.kind === 'failed' ? { status: 'failed' } : reply.value);",
  "export const c = (known: { kind: string; value: string }) => (known.kind === 'known' ? known.value : null);",
].join("\n");

it.each(["src/views/home/lib/planted.ts", "src/widgets/ontology-map/planted.tsx", "src/shared/lib/work-status/planted.ts"])(
  "refuses a failure turned into nothing in %s",
  async (file) => {
    expect(await refusedLines(PLANTED, file)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(await refusedLines(ALLOWED, file)).toEqual([]);
  },
);
