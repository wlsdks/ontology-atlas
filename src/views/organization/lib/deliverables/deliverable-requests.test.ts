import { describe, expect, it } from 'vitest';

import type { Deliverable, OrganizationOverview } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import weekly from '../../../../../src-tauri/crates/organization-documents/tests/fixtures/deliverable-2026-11-25-weekly.json';
import fixtureOverview from '../../../../../tests/e2e/organization/fixture-overview.json';
import { linesOf } from '../../model/deliverables/deliverable-text';
import { buildFixDeliverableRequest, buildFixShapeRequest, buildWriteDeliverableRequest, isMarkedForFixing, placesBlock } from './deliverable-requests';

const OVERVIEW = fixtureOverview as unknown as OrganizationOverview;
const WEEKLY = weekly as Deliverable;
const ROOT = '/Users/me/acme';
const PATH = 'deliverables/2026-12-04-weekly.md';

describe('placesBlock', () => {
  it('lists each standing answer with its bases, marks a place where accounts differ, then each place nobody answered', () => {
    const block = placesBlock(OVERVIEW, 'ko');
    const rows = block.split('\n').slice(1, -1);
    const differing = OVERVIEW.accountsDiffer[0]!;
    expect(rows.find((row) => row.startsWith(`${differing.slug}#${differing.says} |`))).toMatch(/ ≠ .* · 어긋남$/);
    const missing = OVERVIEW.notKnown[0]!;
    expect(rows).toContain(`${missing.slug}#${missing.missing} | (답 없음) | 아직 모름`);
    expect(rows.indexOf(`${missing.slug}#${missing.missing} | (답 없음) | 아직 모름`)).toBeGreaterThan(rows.findIndex((row) => !row.includes('(답 없음)')));
  });
});

describe('the write request', () => {
  it('names the one file, the kind in its order of sections, and the customer rules only for a customer kind', () => {
    const scope = buildWriteDeliverableRequest({ vaultRoot: ROOT, kind: 'scope', path: 'deliverables/2026-12-04-scope.md', today: '2026-12-04', overview: OVERVIEW, locale: 'ko' });
    expect(scope).toContain('쓰는 파일은 하나야: `deliverables/2026-12-04-scope.md`.');
    expect(scope).toContain('type: scope\ntitle: (한 줄 제목)\nwritten: 2026-12-04');
    expect(scope).toContain('1. 문제 (사실을 말하는 구획)');
    expect(scope).toContain('7. 아직 모르는 것 (사실을 말하는 구획)');
    expect(scope).toContain('## 고객에게 가는 문서라서');
    const note = buildWriteDeliverableRequest({ vaultRoot: ROOT, kind: 'field-note', path: 'deliverables/x.md', today: '2026-12-04', overview: OVERVIEW, locale: 'en' });
    expect(note).toContain('5. What we recommend (a section that proposes)');
    expect(note).not.toContain('Because this goes to the customer');
  });
});

describe('the shape fix request', () => {
  const problem = { code: 'sectionCount', detail: '4 sections, and a weekly has 5 before an optional ## Mine' };

  it("carries the problem's code and detail as material, the shape of the file's own kind, and keeps ## Mine byte for byte", () => {
    const text = buildFixShapeRequest({ vaultRoot: ROOT, path: PATH, kind: 'weekly', problem, locale: 'en' });
    expect(text).toContain(`\`${PATH}\` breaks the shape of a deliverable.`);
    expect(text).toContain(`sectionCount | ${problem.detail}`);
    expect(text).toContain('`type: weekly`');
    expect(text).not.toContain('`type: scope`');
    expect(text).toContain('Never write `kind:`.');
    expect(text).toContain('Leave everything under `## Mine` exactly as it is, byte for byte.');
  });

  it('asks the agent to choose one of the three kinds by the content and say which, when the file names none', () => {
    const text = buildFixShapeRequest({ vaultRoot: ROOT, path: PATH, kind: null, problem: { code: 'badType', detail: 'type "monthly" is not weekly, scope or field-note' }, locale: 'ko' });
    for (const kind of ['weekly', 'scope', 'field-note']) expect(text).toContain(`\`type: ${kind}\``);
    expect(text).toContain('고른 종류를 보고에 적어');
    expect(text).toContain('`## Mine` 아래는 한 글자도 바꾸지 마');
  });
});

describe('the fix request', () => {
  it('names exactly the unsupported, gone and flagged lines with a reason each, and keeps ## Mine out of reach', () => {
    const marked = linesOf(WEEKLY).filter(isMarkedForFixing);
    expect(marked.map((line) => line.text)).toEqual([
      'A refund approval takes 4 days.',
      'We pay around 450 refunds a month.',
      'Rui to confirm the threshold of 700.',
    ]);
    const request = buildFixDeliverableRequest({ vaultRoot: ROOT, kind: 'weekly', path: PATH, overview: OVERVIEW, lines: marked, locale: 'ko' });
    expect(request).toContain('We pay around 450 refunds a month. | 근거 없음; 폴더에 없는 숫자: 450; 말한 사람의 말');
    expect(request).toContain('A refund approval takes 4 days. | 폴더에 없는 숫자: 4');
    expect(request).toContain('`## Mine` 아래는 절대 건드리지 마.');
    expect(request).not.toContain('Finance closes its books');
  });
});
