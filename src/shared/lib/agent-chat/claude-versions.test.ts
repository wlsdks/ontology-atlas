import { afterEach, expect, it } from 'vitest';

import { claudeVersions } from './claude-versions';

afterEach(() => claudeVersions.forget());

it('keeps of each kind the newest version a session ran on', () => {
  for (const model of ['claude-opus-5-5', 'claude-opus-5-6', 'claude-opus-4-20250514', 'claude-sonnet-5-20260101', 'claude-haiku-5-5[1m]']) claudeVersions.note(model);
  expect(claudeVersions.read()).toEqual({ opus: '5.6', sonnet: '5', haiku: '5.5' });
});

it('passes over what names no version of Claude', () => {
  for (const model of [null, undefined, 'opus', 'gpt-5.6', '<synthetic>', 'claude-opus']) claudeVersions.note(model);
  expect(claudeVersions.read()).toEqual({});
});
