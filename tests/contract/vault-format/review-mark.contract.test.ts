import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

import { buildMarkdown, parseFrontmatter } from '@/shared/lib/vault-document/frontmatter-codec.mjs';
import { heldJudgement } from '@/tests/helpers/held-judgement';

import GOLDEN from '../../fixtures/review-digest-golden.json';
import { REVIEW_DIGEST_BASE, REVIEW_DIGEST_CASES } from '../../fixtures/review-mark-cases.mjs';

/**
 * **One meaning of "unchanged".**
 *
 * The app binds an approval to a digest of the document, and the app and the MCP server both say
 * later whether the document still reads as approved, all from `vault-document`. An approval already
 * in somebody's folder was bound by an earlier program, so the digest may not move: for each case
 * below, `tests/fixtures/review-digest-golden.json` holds the value the script server reported as
 * current when it was recorded, 2026-11-28. A digest that moves expires every approval people gave.
 */

const SLUG = 'capabilities/bound';

const base = REVIEW_DIGEST_BASE as { frontmatter: Record<string, unknown>; body: string };

type Case = {
  name: string;
  frontmatter: Record<string, unknown>;
  body?: string;
  sameAsBase: boolean;
  why: string;
};

const note = (frontmatter: Record<string, unknown>, body: string) => buildMarkdown({ frontmatter, body });

async function judged(text: string) {
  const folder = await heldJudgement({ [SLUG]: text });
  const [{ digest }, { standing }] = [
    await folder.ask({ type: 'reviewDigest', slug: SLUG }),
    await folder.ask({ type: 'review', slug: SLUG }),
  ];
  return { digest, standing };
}

const confirmed = { review_state: 'confirmed', reviewed_by: 'jinan', reviewed_digest: GOLDEN.baseDigest };

describe('the digest an approval is bound to', () => {
  it('is the recorded one for the document a person approved', async () => {
    expect((await judged(note(base.frontmatter, base.body))).digest).toBe(GOLDEN.baseDigest);
  });

  it.each((REVIEW_DIGEST_CASES as readonly Case[]).map((testCase) => [testCase.name, testCase] as const))(
    '%s: the digest is the recorded one and the standing follows it',
    async (_name, testCase) => {
      // The approval was recorded against the base; the variant is what the file says now. The review
      // keys ride along, outside the digest.
      const now = { ...base.frontmatter, ...confirmed, ...testCase.frontmatter };
      const { digest, standing } = await judged(note(now, testCase.body ?? base.body));
      expect(digest, testCase.why).toBe((GOLDEN.cases as Record<string, string>)[testCase.name]);
      expect(digest === GOLDEN.baseDigest, testCase.why).toBe(testCase.sameAsBase);
      expect(standing, testCase.why).toBe(testCase.sameAsBase ? 'current' : 'changed-since-review');
    },
  );
});

describe('where an approval stands without a binding to compare', () => {
  it('unknown when a person wrote the approval by hand', async () => {
    const byHand = { ...base.frontmatter, review_state: 'confirmed', reviewed_by: 'jinan' };
    expect((await judged(note(byHand, base.body))).standing).toBe('unknown');
  });

  it('a malformed binding is unknown, never an accusation', async () => {
    // Comparing any non-empty string made a hand-typed placeholder report "changed since review" for
    // an untouched node.
    for (const bogus of ['not-a-digest', 'ABCDEF0123456789ABCDEF0123456789', '70498bae']) {
      const frontmatter = { ...base.frontmatter, review_state: 'confirmed', reviewed_digest: bogus };
      expect((await judged(note(frontmatter, base.body))).standing, bogus).toBe('unknown');
    }
  });

  it('not-confirmed for an unmarked node: absence is its own answer', async () => {
    expect((await judged(note(base.frontmatter, base.body))).standing).toBe('not-confirmed');
  });
});

/**
 * The example folder shows one approval that holds and one the document outgrew. A digest binds the
 * document's words, so each translation carries its own: edit a reviewed translation and this names
 * the digest its `reviewed_digest` needs.
 */
describe('the reviews of the example folder, in every language it ships in', () => {
  const samples = join(process.cwd(), 'samples');
  const languages = readdirSync(samples).filter((name) => /^storefront(\.[a-z]{2})?$/.test(name));

  it('finds the English folder and a translation', () => {
    expect(languages).toEqual(expect.arrayContaining(['storefront', 'storefront.ko']));
  });

  it.each(languages)('%s', async (folderName) => {
    const root = join(samples, folderName);
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.md'));
    const notes = Object.fromEntries(
      files.map((file) => [relative(root, join(root, file)).split(sep).join('/').slice(0, -3), readFileSync(join(root, file), 'utf8')]),
    );
    const folder = await heldJudgement(notes);
    const standings: Record<string, string> = {};
    for (const [slug, text] of Object.entries(notes)) {
      const { reviewed_digest: bound } = parseFrontmatter(text).frontmatter as { reviewed_digest?: string };
      if (bound === undefined) continue;
      const { digest } = await folder.ask({ type: 'reviewDigest', slug });
      standings[slug] = `${(await folder.ask({ type: 'review', slug })).standing}`;
      if (slug === 'capabilities/cart') expect(bound).toBe(digest);
    }
    expect(standings).toEqual({ 'capabilities/cart': 'current', 'capabilities/refund': 'changed-since-review' });
  });
});
