import { describe, expect, it } from 'vitest';
import { plainFolderPath } from './plain-folder-path';

describe('plainFolderPath', () => {
  it("drops Windows' extended-length prefix and leaves any other path alone", () => {
    expect(plainFolderPath('\\\\?\\C:\\Users\\me\\shop')).toBe('C:\\Users\\me\\shop');
    expect(plainFolderPath('\\\\?\\UNC\\server\\share\\shop')).toBe('\\\\server\\share\\shop');
    expect(plainFolderPath('/Users/me/shop')).toBe('/Users/me/shop');
  });
});
