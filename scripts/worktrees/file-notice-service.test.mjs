import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { it } from 'node:test';

import { serviceMegabytes, sessionStartText } from './file-notice-service.mjs';

const listing = (kilobytes) => [
  '  1024 /usr/libexec/logd',
  ` ${kilobytes} /System/Library/Frameworks/CoreServices.framework/Versions/A/Frameworks/FSEvents.framework/Versions/A/Support/fseventsd`,
  ' 99999999 /Applications/reads-fseventsd-logs',
].join('\n');

it('says so when the service holds far too much, and nothing while it is healthy or not there', () => {
  assert.match(sessionStartText(serviceMegabytes(listing(14_380_432))), /at least 14043 MB/);
  assert.equal(sessionStartText(serviceMegabytes(listing(48_000))), '');
  assert.equal(sessionStartText(serviceMegabytes('  1024 /usr/libexec/logd')), '');
});

it('finds the service this Mac runs', { skip: process.platform !== 'darwin' && 'macOS only' }, () => {
  const read = serviceMegabytes(spawnSync('/bin/ps', ['-axo', 'rss=,comm='], { encoding: 'utf8' }).stdout);
  assert.equal(typeof read, 'number');
});
