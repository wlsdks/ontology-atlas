import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';

import { callServerTool } from '../server-session/call-server-tool';

/**
 * A person judgment is written only by a path that proves a person; a documented convention is not
 * enough, so the refusal lives on the call path. Direct file edits are covered by `reviewDigest`.
 */

/**
 * One tool call, asked of a real server over stdio; `text` is the whole answer as an agent reads it.
 * A crash is an error too, so each refusal below is also read for its reason.
 */
async function callTool(vaultRoot: string, name: string, args: Record<string, unknown>) {
  const { isError, value } = await callServerTool(vaultRoot, name, args);
  return { isError, text: typeof value === 'string' ? value : JSON.stringify(value) };
}

const RESERVED_NOTE = 'Whether this is one capability or two is the owner call.';

function makeVault(): string {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-review-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, 'project.md'),
    '---\nuid: 11111111-1111-4111-8111-111111111111\nslug: project\nkind: project\ntitle: Probe\n---\n\nProbe project.\n',
    'utf8',
  );
  mkdirSync(join(dir, 'capabilities'), { recursive: true });
  writeFileSync(
    join(dir, 'capabilities', 'reserved.md'),
    '---\nuid: 22222222-2222-4222-8222-222222222222\nslug: capabilities/reserved\nkind: capability\n' +
      `title: Reserved\nreview_state: human_decides\nreview_note: "${RESERVED_NOTE}"\n---\n\nThe person has not decided yet.\n`,
    'utf8',
  );
  writeFileSync(
    join(dir, 'capabilities', 'open.md'),
    '---\nuid: 33333333-3333-4333-8333-333333333333\nslug: capabilities/open\nkind: capability\ntitle: Open\n---\n\nNobody has ruled on this.\n',
    'utf8',
  );
  // A reserved document that merely *mentions* another node. Nothing names it in
  // any of the calls below; a backlink redirect reaches it on its own.
  writeFileSync(
    join(dir, 'capabilities', 'reserved-referrer.md'),
    '---\nuid: 55555555-5555-4555-8555-555555555555\nslug: capabilities/reserved-referrer\nkind: capability\n' +
      'title: Reserved Referrer\nrelates: [capabilities/open]\nreview_state: human_decides\n' +
      'review_note: "Reserved, and it happens to point at another node."\n---\n\nUntouched.\n',
    'utf8',
  );
  return dir;
}

function read(vault: string, relative: string): string {
  return readFileSync(join(vault, relative), 'utf8');
}

describe('review marks — only a path that proves a person writes a human judgment', () => {
  it('refuses the exact forge the probe recorded: stamping reviewed_by', async () => {
    const vault = makeVault();
    const result = await callTool(vault, 'patch_concept', {
      slug: 'capabilities/open',
      frontmatter: { reviewed_by: 'a-person', reviewed_at: '2026-09-02' },
    });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('reviewed_by');
    // The refusal has to name the door that IS open, or an agent that cannot
    // settle a node is left with nothing to do but guess — the failure the
    // reservation exists to absorb.
    expect(result.text).toContain('human_decides');
    expect(read(vault, 'capabilities/open.md')).not.toContain('reviewed_by');
  });

  it('refuses an agent-written confirmed', async () => {
    const vault = makeVault();
    const result = await callTool(vault, 'patch_concept', {
      slug: 'capabilities/open',
      frontmatter: { review_state: 'confirmed' },
    });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('states that a person judged this node');
    expect(read(vault, 'capabilities/open.md')).not.toContain('confirmed');
  });

  it('refuses clearing a reservation, which is how the forged diff began', async () => {
    const vault = makeVault();
    const result = await callTool(vault, 'patch_concept', {
      slug: 'capabilities/reserved',
      frontmatter: { review_state: null },
    });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('a reservation is released by the person who made it');
    expect(read(vault, 'capabilities/reserved.md')).toContain('review_state: human_decides');
  });

  it('refuses a body rewrite of a reserved node, and says what the person has to decide', async () => {
    const vault = makeVault();
    const result = await callTool(vault, 'patch_concept', {
      slug: 'capabilities/reserved',
      body: 'An agent decided it after all.',
    });
    expect(result.isError).toBe(true);
    expect(result.text).toContain(RESERVED_NOTE);
    expect(read(vault, 'capabilities/reserved.md')).toContain('The person has not decided yet.');
  });

  // A refusal that only covers one tool is a detour, not a boundary: the same
  // agent that cannot patch a reserved node can move it, re-file it, or delete
  // it. Each of these ran green before its guard existed.
  it.each([
    ['add_relation', { from: 'capabilities/reserved', to: 'capabilities/open', type: 'relates', why: 'a reason' }],
    ['remove_relation', { from: 'capabilities/reserved', to: 'capabilities/open', type: 'relates', confirm: true }],
    ['rename_concept', { oldSlug: 'capabilities/reserved', newSlug: 'capabilities/renamed', confirm: true }],
    ['rename_concept', { oldSlug: 'capabilities/reserved', newKind: 'document', confirm: true }],
    ['merge_concepts', { fromSlug: 'capabilities/reserved', intoSlug: 'capabilities/open', confirm: true }],
    ['delete_concept', { slug: 'capabilities/reserved', confirm: true, force: true }],
  ])('refuses %s on a reserved node', async (tool, args) => {
    const vault = makeVault();
    const result = await callTool(vault, tool as string, args as Record<string, unknown>);
    expect(result.isError).toBe(true);
    expect(result.text).toContain('reserved for a person');
    // The file is still there, unchanged, under its original name.
    expect(read(vault, 'capabilities/reserved.md')).toContain('The person has not decided yet.');
  });

  // Three shapes a per-operand guard misses; they assert the file's bytes rather than the reply.
  it('refuses to overwrite a reserved destination, even with overwrite: true', async () => {
    const vault = makeVault();
    const before = read(vault, 'capabilities/reserved.md');
    const result = await callTool(vault, 'rename_concept', {
      oldSlug: 'capabilities/open',
      newSlug: 'capabilities/reserved',
      confirm: true,
      overwrite: true,
    });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/capabilities\/reserved carries .*reserved for a person/);
    // The casualty of a rename is still a write. Guarding only the operand left
    // the reserved document read, replaced, and its reservation gone with it.
    expect(read(vault, 'capabilities/reserved.md')).toBe(before);
  });

  it('refuses a rename whose backlink redirect would rewrite a reserved bystander', async () => {
    const vault = makeVault();
    const before = read(vault, 'capabilities/reserved-referrer.md');
    const result = await callTool(vault, 'rename_concept', {
      oldSlug: 'capabilities/open',
      newSlug: 'capabilities/renamed-open',
      confirm: true,
    });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/capabilities\/reserved-referrer carries .*reserved for a person/);
    expect(read(vault, 'capabilities/reserved-referrer.md')).toBe(before);
    // All or nothing: the operation that was refused must not have half-landed.
    expect(() => read(vault, 'capabilities/open.md')).not.toThrow();
  });

  it('refuses to absorb a reserved node into a pointer', async () => {
    const vault = makeVault();
    const before = read(vault, 'capabilities/reserved.md');
    const result = await callTool(vault, 'absorb_document', {
      filePath: join(vault, 'capabilities', 'reserved.md'),
      // The fixture lives outside this repository, and absorb refuses that on a
      // different ground. Opening that door is the only way this case reaches
      // the reservation at all — a green it never touched proves nothing.
      allowOutsideRepo: true,
      confirm: true,
    });
    // `absorb_document` states refusals in `blockedReasons` rather than throwing —
    // its own contract, and the assertion has to match the tool rather than the
    // suite's habit. What matters either way is that the bytes did not move.
    expect(result.text).toContain('reserved for a person');
    expect(read(vault, 'capabilities/reserved.md')).toBe(before);
    expect(read(vault, 'capabilities/reserved.md')).toContain('The person has not decided yet.');
  });

  it('allows raising a reservation — the behaviour the product wants', async () => {
    const vault = makeVault();
    const result = await callTool(vault, 'patch_concept', {
      slug: 'capabilities/open',
      frontmatter: {
        review_state: 'human_decides',
        review_note: 'Two readings of this boundary are equally supported by the source.',
      },
    });
    expect(result.isError).toBe(false);
    const after = read(vault, 'capabilities/open.md');
    expect(after).toContain('review_state: human_decides');
    expect(after).toContain('equally supported');
  });
});

/*
 * Currentness is tested in `review-mark.contract.test.ts`, which runs one fixture table through both
 * implementations and compares the outcome rather than the hash.
 */
