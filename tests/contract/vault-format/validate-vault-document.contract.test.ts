import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { VALIDATE_CASES } from '../../fixtures/validate-vault-cases.mjs';
import { validateVaultDocument as validateTs } from '@/shared/lib/vault-document/validate-vault-document';
import { folderForKind } from '@/shared/lib/vault-document/meaning-findings';
import { parseFrontmatter } from '@/shared/lib/vault-document/parse-frontmatter';
import { callServerTool } from '../server-session/call-server-tool';

/**
 * Vault validator contract. `tests/fixtures/validate-vault-cases.mjs` states, for each raw input,
 * the issue codes the validator gives. Two validators run it: the app's
 * (`src/shared/lib/vault-document/validate-vault-document.ts`) against the table, and the MCP
 * server's `validate_vault` (`src-tauri/crates/vault-document`), asked over stdio about a vault
 * holding that one document, against the app. Codes and `ok` must match; wording may differ.
 * Adding, changing, or removing a code on either side fails one of the two.
 */

interface ValidatorReport {
  ok: boolean;
  issues: Array<{
    code: string;
    severity: 'error' | 'warning';
    message: string;
  }>;
}

interface ValidatorOptions {
  slug?: string;
}

type Validator = (raw: string, options?: ValidatorOptions) => ValidatorReport;

const validate: Validator = validateTs;

/**
 * The keys whose values name other documents. `dangling-graph-reference` needs the whole vault, so
 * only `validate_vault` can raise it (`docs/ONTOLOGY-ATLAS-SPEC.md` §6); the vault the server reads
 * holds a plain note at each target, so the comparison is of the per-document rule alone. A key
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

/**
 * Where the case's document sits in the server's vault. A case without a slug is a document whose
 * position nobody stated, which the app does not judge; inside its kind's folder the server finds
 * nothing to judge either.
 */
function serverSlug(input: string, options: ValidatorOptions | undefined): string {
  if (options?.slug) return options.slug;
  const kind = parseFrontmatter(input).frontmatter.kind;
  return `${folderForKind(typeof kind === 'string' ? kind : '')}case`;
}

interface ServerProblem {
  slug: string;
  issues: Array<{ code: string; severity: 'error' | 'warning' }>;
}

async function serverReport(input: string, options: ValidatorOptions | undefined) {
  const slug = serverSlug(input, options);
  const vault = mkdtempSync(join(tmpdir(), 'atlas-validate-vault-'));
  try {
    const notes = new Map<string, string>();
    for (const target of referenceTargets(parseFrontmatter(input).frontmatter)) {
      notes.set(target, `# ${target}\n`);
    }
    notes.set(slug, input);
    for (const [noteSlug, text] of notes) {
      const file = join(vault, `${noteSlug}.md`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    const answer = await callServerTool(vault, 'validate_vault', {});
    expect(answer.isError, String(answer.value)).toBe(false);
    const { problems } = answer.value as { problems: ServerProblem[] };
    return { slug, problems };
  } finally {
    rmSync(vault, { recursive: true, force: true });
  }
}

describe('validator contract — the app gives the issue codes the table states', () => {
  for (const c of VALIDATE_CASES) {
    it(c.name, () => {
      const result = validate(c.input, c.options);
      expect(result.ok).toBe(c.expectedOk);
      const codes = result.issues.map((i) => i.code).sort();
      expect(codes).toEqual([...c.expectedCodes].sort());
    });
  }
});

describe('validator contract — validate_vault gives the app codes for each table document', () => {
  for (const c of VALIDATE_CASES) {
    it(c.name, async () => {
      const app = validate(c.input, c.options);
      const { slug, problems } = await serverReport(c.input, c.options);

      // Only the case's document may be reported; the target notes are clean.
      expect(problems.map((problem) => problem.slug).filter((problemSlug) => problemSlug !== slug)).toEqual([]);
      const issues = problems.find((problem) => problem.slug === slug)?.issues ?? [];
      expect(issues.map((issue) => issue.code).sort()).toEqual(app.issues.map((issue) => issue.code).sort());
      expect(issues.every((issue) => issue.severity !== 'error')).toBe(app.ok);
    });
  }
});
