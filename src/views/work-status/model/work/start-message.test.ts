import { expect, it } from 'vitest';

import { startMessage } from './start-message';

const place = { title: 'Desktop download', folder: 'src/views/download' };

it('names the chosen place behind the words, where a branch name is not read from it', () => {
  expect(startMessage('Shorten the note.\n', place)).toBe('Shorten the note.\n\nPlace: Desktop download (src/views/download)');
});

it('sends the words as they were typed where no place was chosen, and no place without words', () => {
  expect(startMessage('Shorten the note.\n', null)).toBe('Shorten the note.\n');
  expect(startMessage('  ', place)).toBe('  ');
});
