import { expect, it } from 'vitest';

import { withoutOwnFolder } from './own-folder';

it.each([
  ['/w/shop', 'cd /w/shop && pnpm test', 'pnpm test'],
  ['/w/shop', 'cd "/w/shop" && pnpm test && ls', 'pnpm test && ls'],
  ['/w/my shop', "cd '/w/my shop' && ls", 'ls'],
])('of a command in %s leaves out the step into it: %s', (folder, command, rest) => {
  expect(withoutOwnFolder(command, folder)).toBe(rest);
});

it.each([
  ['/w/shop', 'cd /w/shop/src && ls'],
  ['/w/shop', 'cd /w/shop-old && ls'],
  ['/w/shop', 'cd /w/shop/../other && ls'],
  ['/w/shop', 'cd /w/shop; ls'],
  ['/w/shop', 'cd /w/shop && '],
  ['/w/shop', 'cd /w/shop'],
  ['/w/$shop', 'cd /w/$shop && ls'],
  ['/w/$shop', 'cd "/w/$shop" && ls'],
  ['', 'cd  && ls'],
])('with the task in %s keeps every letter of: %s', (folder, command) => {
  expect(withoutOwnFolder(command, folder)).toBe(command);
});
