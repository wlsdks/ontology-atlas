import { describe, expect, it } from 'vitest';

import { ofOpenFolder } from './of-open-folder';

describe('a form held on the organization map', () => {
  it('stays while its folder is the open one and goes when another folder opens', () => {
    const form = { rootPath: '/folder', title: 'Field engineer' };
    expect(ofOpenFolder(form, '/folder')).toBe(form);
    expect(ofOpenFolder(form, '/other')).toBeNull();
    expect(ofOpenFolder(form, null)).toBeNull();
    expect(ofOpenFolder(null, '/folder')).toBeNull();
  });
});
