import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { VALIDATE_CASES } from '../../fixtures/validate-vault-cases.mjs';
import { KIND_FOLDERS } from '@/shared/lib/open-vault/validation-protocol';
import { parseFrontmatter } from '../../../scripts/lib/frontmatter-codec.mjs';
import { heldJudgement } from '@/tests/helpers/held-judgement';
import { callServerTool } from '../server-session/call-server-tool';

/**
 * Vault validator contract. `tests/fixtures/validate-vault-cases.mjs` states, for each raw input,
 * the issue codes the validator gives. The document reader of the app (`folder-answers`) and the MCP
 * server's `validate_vault`, asked over stdio, each read a folder holding that one document; both
 * must give the codes the table states, except the ones `NOT_TOLD_A_PERSON` names. Wording may
 * differ.
 */

interface ValidatorOptions {
  slug?: string;
}

interface Problem {
  code: string;
  severity: 'error' | 'warning';
}

/**
 * The keys whose values name other documents. `dangling-graph-reference` needs the whole vault, so
 * the folder holds a plain note at each target and the table states the per-document rules alone. A key
 * missing here leaves its target dangling and fails the case, never hides a code.
 */
const REFERENCE_KEYS = [
  'domain',
  'domains',
  'capabilities',
  'elements',
  'dependencies',
  'depends_on',
  'relates',
  'contains',
  'describes',
  'broader',
] as const;

function referenceTargets(frontmatter: Record<string, unknown>): string[] {
  return REFERENCE_KEYS.flatMap((key) => {
    const value = frontmatter[key];
    const values = Array.isArray(value) ? value : [value];
    return values.filter((target): target is string => typeof target === 'string' && target.trim() !== '');
  });
}

/** Where the case's document sits: where the case says, else in its kind's folder, which is no finding. */
function slugOf(input: string, options: ValidatorOptions | undefined): string {
  if (options?.slug) return options.slug;
  const { kind } = parseFrontmatter(input).frontmatter;
  const folder = typeof kind === 'string' && Object.hasOwn(KIND_FOLDERS, kind) ? `${KIND_FOLDERS[kind as keyof typeof KIND_FOLDERS]}/` : '';
  return `${folder}case`;
}

/** The case's document with a plain note at each target it names. */
function folderOf(input: string, options: ValidatorOptions | undefined) {
  const slug = slugOf(input, options);
  const targets = referenceTargets(parseFrontmatter(input).frontmatter).map((target) => [target, `# ${target}\n`]);
  return { slug, notes: { ...Object.fromEntries(targets), [slug]: input } as Record<string, string> };
}

async function serverProblems(slug: string, notes: Record<string, string>): Promise<Problem[]> {
  const vault = mkdtempSync(join(tmpdir(), 'atlas-validate-vault-'));
  try {
    for (const [noteSlug, text] of Object.entries(notes)) {
      const file = join(vault, `${noteSlug}.md`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    const answer = await callServerTool(vault, 'validate_vault', {});
    expect(answer.isError, String(answer.value)).toBe(false);
    const { problems } = answer.value as { problems: Array<{ slug: string; issues: Problem[] }> };
    // Only the case's document may be reported; the target notes are clean.
    expect(problems.map((problem) => problem.slug).filter((problemSlug) => problemSlug !== slug)).toEqual([]);
    return problems.find((problem) => problem.slug === slug)?.issues ?? [];
  } finally {
    rmSync(vault, { recursive: true, force: true });
  }
}

/**
 * What only an agent is told, by the case it happens in. A person's own note, which claims to be no
 * concept, lacks nothing a concept needs; and a screen judges a place by the `slug:` the document
 * states, as the count in `list_concepts` does, not by its path.
 */
const NOT_TOLD_A_PERSON: Readonly<Record<string, readonly string[]>> = {
  'BOM + unclosed frontmatter is still an error': ['unclosed-frontmatter'],
  '닫는 --- 빠짐 → unclosed-frontmatter (error, ok=false)': ['unclosed-frontmatter'],
  'frontmatter 있는데 kind 자체 없음 → missing-kind (warning, ok=true)': ['missing-kind'],
  'unknown architecture profile contract does not bypass missing-kind': ['missing-kind'],
  'unknown repeated-fixes version does not bypass missing-kind': ['missing-kind'],
  'frontmatter 블록은 있는데 키 0 → parse-zero-keys (warning, ok=true)': ['parse-zero-keys'],
  '키 없이 malformed frontmatter만 있으면 parser diagnostics가 error를 유지': ['parse-zero-keys'],
  'element written flat at the vault root → slug-outside-kind-folder': ['slug-outside-kind-folder'],
};

const codesOf = (issues: readonly Problem[]) => issues.map((issue) => issue.code).sort();
const isOk = (issues: readonly Problem[]) => issues.every((issue) => issue.severity !== 'error');

describe('validator contract: the app and validate_vault give the issue codes the table states', () => {
  for (const c of VALIDATE_CASES) {
    it(c.name, async () => {
      const { slug, notes } = folderOf(c.input, c.options);
      const folder = await heldJudgement(notes);
      const app = await folder.ask({ type: 'document', slug, draft: null });
      const notTold = NOT_TOLD_A_PERSON[c.name] ?? [];
      expect([...codesOf(app.issues), ...notTold].sort()).toEqual([...c.expectedCodes].sort());
      if (notTold.length === 0) expect(isOk(app.issues)).toBe(c.expectedOk);
      expect(app.dangling).toEqual([]);

      const server = await serverProblems(slug, notes);
      expect(codesOf(server)).toEqual([...c.expectedCodes].sort());
      expect(isOk(server)).toBe(c.expectedOk);
    });
  }
});
