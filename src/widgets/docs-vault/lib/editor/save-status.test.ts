import { expect, it } from 'vitest';
import { saveStateOf } from './save-status';

it('says one thing about the text, and never that words which are in no file are saved', () => {
  expect(saveStateOf({ saving: false, dirty: false, failed: false })).toBe('saved');
  expect(saveStateOf({ saving: false, dirty: true, failed: false })).toBe('unsaved');
  expect(saveStateOf({ saving: true, dirty: true, failed: true })).toBe('saving');
  expect(saveStateOf({ saving: false, dirty: true, failed: true })).toBe('failed');
});

it('forgets a failure once the text is the file again', () => {
  expect(saveStateOf({ saving: false, dirty: false, failed: true })).toBe('saved');
});
