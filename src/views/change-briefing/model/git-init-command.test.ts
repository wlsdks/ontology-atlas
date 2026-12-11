import { describe, expect, it } from 'vitest';
import { gitInitCommand, plainFolderPath } from './git-init-command';

describe('gitInitCommand', () => {
  it('names a plain folder in one double-quoted command', () => {
    expect(gitInitCommand('/Users/me/My Shop (v2)')).toBe('git -C "/Users/me/My Shop (v2)" init');
    expect(gitInitCommand('/Users/me/가게')).toBe('git -C "/Users/me/가게" init');
  });

  it.each([
    "/Users/me/x';open -a Calculator;#",
    "/Users/me/x\\';open -a Calculator;#",
    '/Users/me/a$(calc)',
    '/Users/me/a`calc`',
    'C:\\code\\a&calc&b',
    '/Users/me/50%off',
    '/Users/me/wow!',
    '/Users/me/back\\\\slash',
    'relative/shop',
  ])('offers no one-line command for a path a shell might read: %s', path => {
    expect(gitInitCommand(path)).toBeNull();
  });

  it("drops Windows' extended-length prefix", () => {
    expect(gitInitCommand('\\\\?\\C:\\Users\\me\\shop')).toBe('git -C "C:\\Users\\me\\shop" init');
    expect(plainFolderPath('\\\\?\\UNC\\server\\share\\shop')).toBe('\\\\server\\share\\shop');
  });
});
