import { beforeEach, expect, it } from 'vitest';

import { askForJob, takeJobRequest } from './job-request';

beforeEach(() => void takeJobRequest(''));

it('gives the job asked for once', () => {
  askForJob('/shop', 'organization/rules/a.md');
  expect(takeJobRequest('/shop')).toBe('organization/rules/a.md');
  expect(takeJobRequest('/shop')).toBeNull();
});

it('lets a job asked for in another folder go', () => {
  askForJob('/shop', 'organization/rules/a.md');
  expect(takeJobRequest('/bakery')).toBeNull();
  expect(takeJobRequest('/shop')).toBeNull();
});
