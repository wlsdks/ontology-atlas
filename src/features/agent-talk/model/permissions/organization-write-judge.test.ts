import { describe, expect, it } from 'vitest';

import { organizationPathOf, problemAdvice } from './organization-write-judge';

const ROOT = '/Users/me/acme';
const PATH = 'organization/roles/lead.md';

describe('organizationPathOf', () => {
  it.each([
    [`${ROOT}/${PATH}`, ROOT, PATH],
    [`${ROOT}/Organization/roles/lead.md`, `${ROOT}/`, 'Organization/roles/lead.md'],
    ['C:\\acme\\organization\\roles\\lead.md', 'C:\\acme', PATH],
    ['C:\\acme/organization/roles/lead.md', 'C:\\acme\\', PATH],
    [`${ROOT}/wiki/../organization/x.md`, ROOT, 'organization/x.md'],
    ['organization/x.md', ROOT, 'organization/x.md'],
    [`${ROOT}/organization`, ROOT, 'organization'],
  ])('%s under %s is %s', (path, root, expected) => {
    expect(organizationPathOf(path, root)).toBe(expected);
  });

  it.each([
    [`${ROOT}/wiki/organization.md`, ROOT],
    [`${ROOT}/organizations/x.md`, ROOT],
    ['/elsewhere/organization/x.md', ROOT],
    [`${ROOT}/organization/../wiki/x.md`, ROOT],
    ['../organization/x.md', ROOT],
  ])('%s under %s is not', (path, root) => {
    expect(organizationPathOf(path, root)).toBeNull();
  });
});

it.each([
  'measure-not-on-goal', 'measure-value', 'measure-without-name', 'measure-too-long', 'measure-value-not-a-number',
  'unit-not-on-measure', 'sample-not-on-reading', 'judged-not-on-target', 'bad-sample', 'bad-date:judged',
])('tells the agent what to write instead for the measure code %s', (code) => {
  expect(problemAdvice({ code: 'an-unknown-code', detail: 'x' })).toBe('an-unknown-code (x).');
  expect(problemAdvice({ code, detail: 'x' })).not.toBe(`${code} (x).`);
});
