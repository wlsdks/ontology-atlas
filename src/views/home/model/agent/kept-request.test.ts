import { describe, expect, it, vi } from 'vitest';

import { ANALYSIS_FINDINGS_INSTRUCTION } from '@/features/acp-session';

import { isKeptRequest } from './kept-request';

vi.mock('@/features/listed', () => ({ FEATURES: [{ id: 'none' }, { id: 'lamp', map: { keepsAnswerTo: (text: string) => text.includes('lamp:') } }] }));

describe('which requests the app records as a review', () => {
  it('records a review that asks for the findings block', () => {
    expect(isKeptRequest(`Review the meaning.\n${ANALYSIS_FINDINGS_INSTRUCTION}`)).toBe(true);
  });
  it('records a question a listed feature knows as its own', () => {
    expect(isKeptRequest('Look into this question.\n\nlamp: 1')).toBe(true);
  });
  it('leaves an ordinary question in the conversation', () => {
    expect(isKeptRequest('What does the refund capability own?')).toBe(false);
  });
});
