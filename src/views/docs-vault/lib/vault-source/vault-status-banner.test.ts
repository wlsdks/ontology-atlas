import { createTranslator } from 'use-intl';
import { describe, expect, it } from 'vitest';

import en from '../../../../../messages/en.json';
import { vaultStatusBanner } from './vault-status-banner';

const t = createTranslator({ locale: 'en', messages: en, namespace: 'docsVault' });

type Folder = Parameters<typeof vaultStatusBanner>[0];

function said(folder: Partial<Folder>): string {
  const { key, values } = vaultStatusBanner({ status: 'error', errorCode: 'access-failed', errorMessage: null, ...folder });
  return t(key as Parameters<typeof t>[0], values);
}

describe('the banner over a folder Docs could not open', () => {
  it.each<[string, Partial<Folder>, RegExp]>([
    ['a folder that was moved or deleted', { errorCode: 'path-missing' }, /moved or deleted/],
    ['a folder the Mac keeps from the app', { errorCode: 'permission-denied', errorMessage: 'EPERM' }, /System Settings/],
    ['a folder to choose once more after an update', { errorCode: 'grant-needed' }, /After this update/],
    ['a folder in the list of a newer Atlas', { errorCode: 'newer-grants', errorMessage: 'granted by a newer Atlas' }, /newer Atlas/],
    ['a system or home folder', { errorCode: 'root-rejected', errorMessage: 'root is /' }, /can't be used as a map/],
    ['access that is only paused', { status: 'permission-needed', errorCode: null }, /access is paused/],
  ])('explains %s by its own sentence, without the raw cause', (_, folder, sentence) => {
    expect(said(folder)).toMatch(sentence);
    if (folder.errorMessage) expect(said(folder)).not.toContain(folder.errorMessage);
  });

  it('names the cause of any other failure, and says when none was given instead of drawing empty brackets', () => {
    expect(said({ errorMessage: 'disk went away' })).toContain('(disk went away)');
    expect(said({ errorMessage: null })).toMatch(/no reason was given/);
  });
});
