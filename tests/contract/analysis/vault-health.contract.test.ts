import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { VAULT_HEALTH_CASES } from '../../fixtures/vault-health-cases.mjs';
import { buildMarkdown } from '@/shared/lib/vault-document/frontmatter-codec.mjs';
import { healthThroughRust } from '../../helpers/graph-answers-through-rust';
import { heldFolderThroughRust } from '../../helpers/held-folder-through-rust';
import { callServerTool } from '../server-session/call-server-tool';

/**
 * Vault-health contract: the app's health (`open_vault_health`, over the folder it holds) must agree
 * with the MCP server's `health` on the same vault. The server reads each fixture from a temporary
 * folder over stdio, the app's Rust code holds the same files, and status and per-check status and
 * count are compared.
 */

interface McpCheck {
  id: string;
  status: string;
  count: number;
}

const CHECK_IDS = [
  'vault_present',
  'compile_issues',
  'unresolved_edges',
  'dependency_cycles',
  'relation_recommendations',
  'components',
] as const;

/** Two lines no frontmatter reader can use; each one is a `malformed-frontmatter-line` diagnostic. */
const MALFORMED_LINES = ['this line is not a key', 'neither is this one'];

/** What only the server's tool layer runs, so the app's answer leaves it out. */
const SERVER_ONLY_CHECKS = ['meaning_assessment', 'vault_validation'];

type CaseDocs = { slug: string; frontmatter: Record<string, unknown>; diagnostics?: ReadonlyArray<{ code: string }> }[];

/** Each document as the file both sides read. */
function filesOf(docs: CaseDocs): Record<string, string> {
  return Object.fromEntries(docs.map((doc) => {
    let markdown = buildMarkdown({ frontmatter: doc.frontmatter, body: `${doc.slug}.` });
    if (doc.diagnostics?.length) {
      expect(doc.diagnostics.every((diagnostic) => diagnostic.code === 'malformed-frontmatter-line')).toBe(true);
      markdown = markdown.replace('\n---\n', `\n${MALFORMED_LINES.slice(0, doc.diagnostics.length).join('\n')}\n---\n`);
    }
    return [`${doc.slug}.md`, markdown];
  }));
}

function writeVault(vault: string, docs: CaseDocs) {
  for (const [path, markdown] of Object.entries(filesOf(docs))) {
    const file = join(vault, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, markdown);
  }
}

async function serverHealth(
  docs: CaseDocs,
): Promise<{ status: string; checks: McpCheck[] }> {
  const vault = mkdtempSync(join(tmpdir(), 'atlas-vault-health-'));
  try {
    writeVault(vault, docs);
    const answer = await callServerTool(vault, 'query_ontology', { operation: 'health' });
    expect(answer.isError, String(answer.value)).toBe(false);
    return answer.value as { status: string; checks: McpCheck[] };
  } finally {
    rmSync(vault, { recursive: true, force: true });
  }
}

function uidForSlug(slug: string): string {
  const hex = createHash('sha256').update(slug).digest('hex').slice(0, 32).split('');
  hex[12] = '4';
  hex[16] = '8';
  return `${hex.slice(0, 8).join('')}-${hex.slice(8, 12).join('')}-${hex.slice(12, 16).join('')}-${hex.slice(16, 20).join('')}-${hex.slice(20).join('')}`;
}

function withUids(docs: { slug: string; frontmatter: Record<string, unknown> }[]) {
  return docs.map((doc) => ({
    ...doc,
    frontmatter: { uid: uidForSlug(doc.slug), ...doc.frontmatter },
  }));
}

function checkMap(checks: { id: string; status: string; count: number }[]) {
  const map: Record<string, { status: string; count: number }> = {};
  for (const c of checks) {
    if ((CHECK_IDS as readonly string[]).includes(c.id)) {
      map[c.id] = { status: c.status, count: c.count };
    }
  }
  return map;
}

describe('vault-health contract: the app and the MCP server give one verdict', () => {
  for (const c of VAULT_HEALTH_CASES) {
    it(c.name, async () => {
      const docs = withUids(c.docs);
      const server = await serverHealth(docs);
      const app = await healthThroughRust((await heldFolderThroughRust(filesOf(docs))).identity);

      expect(checkMap(app.checks)).toEqual(checkMap(server.checks));
      // The server's own status also counts the tool layer's checks (below), which can only add
      // attention: what the six shared checks flag, the server flags.
      if (app.status === 'needs_attention') expect(server.status).toBe('needs_attention');
    }, 30_000);
  }

  it('plans evidence for each capability with neither a path nor a resolved element', async () => {
    const docs = withUids([
      {
        slug: 'capabilities/no-pointer',
        frontmatter: { kind: 'capability', title: 'No pointer' },
      },
      {
        slug: 'capabilities/canonical-path',
        frontmatter: {
          kind: 'capability',
          title: 'Canonical path',
          path: 'src/canonical.ts',
        },
      },
      {
        slug: 'capabilities/resolved-element',
        frontmatter: {
          kind: 'capability',
          title: 'Resolved element',
          elements: ['elements/worker'],
        },
      },
      {
        slug: 'capabilities/raw-elements-path',
        frontmatter: {
          kind: 'capability',
          title: 'Raw elements path',
          elements: ['src/raw.ts'],
        },
      },
      {
        slug: 'capabilities/dangling-element',
        frontmatter: {
          kind: 'capability',
          title: 'Dangling element',
          elements: ['elements/missing'],
        },
      },
      {
        slug: 'elements/worker',
        frontmatter: { kind: 'element', title: 'Worker', path: 'src/worker.ts' },
      },
    ]);
    const vault = mkdtempSync(join(tmpdir(), 'atlas-vault-health-'));
    let maintenance: { actions: Array<{ node: { slug: string } }> };
    try {
      writeVault(vault, docs);
      const answer = await callServerTool(vault, 'query_ontology', {
        operation: 'maintenance_plan',
        kinds: ['capability_without_evidence'],
        limit: 20,
      });
      expect(answer.isError, String(answer.value)).toBe(false);
      maintenance = answer.value as typeof maintenance;
    } finally {
      rmSync(vault, { recursive: true, force: true });
    }

    expect(maintenance.actions.map((action) => action.node.slug)).toEqual([
      'capabilities/dangling-element',
      'capabilities/no-pointer',
      'capabilities/raw-elements-path',
    ]);
  });
});

/** Read from the server's own answer, so a check it gains is either run by the app or named above. */
describe('vault health: the checks the app does not run are known by name', () => {
  it('what the app runs and what only the server runs are all the server reports', async () => {
    // A vault with a project, because the meaning assessment is asked of a project.
    const withProject = VAULT_HEALTH_CASES.find((c) => c.docs.some((doc) => doc.frontmatter.kind === 'project'))!;
    const docs = withUids(withProject.docs);
    const server = await serverHealth(docs);
    const app = await healthThroughRust((await heldFolderThroughRust(filesOf(docs))).identity);
    expect([...app.checks.map((check) => check.id), ...SERVER_ONLY_CHECKS].sort()).toEqual(server.checks.map((check) => check.id).sort());
  }, 30_000);
});
