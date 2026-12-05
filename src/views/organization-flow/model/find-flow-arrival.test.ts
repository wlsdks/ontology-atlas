import { describe, expect, it } from 'vitest';

import type { OrganizationFlow, OrganizationOverview } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import golden from '../../../../src-tauri/crates/organization-documents/tests/fixtures/organization-flow.json';
import { findFlowArrival, workQuestions } from './find-flow-arrival';

const AFTER = golden as unknown as OrganizationFlow;
const CLAIMS = { slug: 'organization/work/handle-a-damage-claim', title: 'Handle a damage claim' };

describe('findFlowArrival', () => {
  it('counts every step of a work that had none as new, and the questions the turn asked', () => {
    const before: OrganizationFlow = { processes: [], withoutSteps: [CLAIMS] };
    expect(findFlowArrival(CLAIMS, before, AFTER, 2, 3)).toEqual({ process: CLAIMS.slug, title: CLAIMS.title, steps: 5, questions: 1 });
  });

  it('counts the steps the answer added, and never a negative number of questions', () => {
    const [claims] = AFTER.processes;
    const before: OrganizationFlow = { ...AFTER, processes: [{ ...claims!, count: { ...claims!.count, steps: 3 } }] };
    expect(findFlowArrival(CLAIMS, before, AFTER, 4, 2)).toMatchObject({ steps: 2, questions: 0 });
    expect(findFlowArrival(CLAIMS, AFTER, AFTER, 0, 0)).toMatchObject({ steps: 0 });
  });

  it('takes the answer\'s count, which leaves the process itself out, over the steps it draws', () => {
    const [claims] = AFTER.processes;
    const drawn = { ...claims!, steps: [...claims!.steps, { ...claims!.steps[0]!, slug: CLAIMS.slug }] };
    const before: OrganizationFlow = { processes: [], withoutSteps: [CLAIMS] };
    expect(findFlowArrival(CLAIMS, before, { ...AFTER, processes: [drawn] }, 0, 0)).toMatchObject({ steps: claims!.count.steps });
  });
});

describe('workQuestions', () => {
  it('counts the open questions of work documents only', () => {
    const question = { text: 'Who checks the photos?', ruledOut: false } as unknown as OrganizationOverview['documents'][number]['openQuestions'][number];
    const doc = (type: string, count: number) => ({ type, openQuestions: Array.from({ length: count }, () => question) }) as unknown as OrganizationOverview['documents'][number];
    expect(workQuestions({ documents: [doc('work', 2), doc('goal', 3), doc('work', 1)] } as unknown as OrganizationOverview)).toBe(3);
  });
});
