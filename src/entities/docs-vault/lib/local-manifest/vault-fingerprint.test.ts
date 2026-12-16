import { describe, expect, it } from 'vitest';
import {
  addStamp,
  fingerprintFromEntries,
  fingerprintText,
  parseFingerprint,
  sameStamp,
  type FingerprintSum,
} from './vault-fingerprint';

const stamps = [
  { relativePath: 'a.md', lastModified: 1 },
  { relativePath: 'notes/b.md', lastModified: 2 },
  { relativePath: 'notes/c.md', lastModified: 3 },
];

describe('fingerprint of stamps', () => {
  it('does not depend on the order the stamps are added in', () => {
    expect(fingerprintFromEntries([...stamps].reverse())).toBe(fingerprintFromEntries(stamps));
  });

  it('changes when a file path or a modified time changes', () => {
    const base = fingerprintFromEntries(stamps);
    expect(fingerprintFromEntries([{ ...stamps[0], lastModified: 9 }, ...stamps.slice(1)])).not.toBe(base);
    expect(fingerprintFromEntries([{ ...stamps[0], relativePath: 'z.md' }, ...stamps.slice(1)])).not.toBe(base);
  });

  it('changes when two files with one modified time swap names, by size or by file id', () => {
    const at = (size: number, fileId?: number) => ({ lastModified: 1, size, fileId });
    const pair = (a: ReturnType<typeof at>, b: ReturnType<typeof at>) =>
      fingerprintFromEntries([{ relativePath: 'a.md', ...a }, { relativePath: 'b.md', ...b }]);
    expect(pair(at(5), at(6))).not.toBe(pair(at(6), at(5)));
    expect(pair(at(5, 1), at(5, 2))).not.toBe(pair(at(5, 2), at(5, 1)));
  });

  it('returns to the earlier sum when a stamp is removed after it was added', () => {
    const sum: FingerprintSum = { count: 0, a: 0, b: 0 };
    for (const stamp of stamps) addStamp(sum, stamp.relativePath, stamp, 1);
    const withThree = fingerprintText(sum);
    addStamp(sum, 'extra.md', { lastModified: 7 }, 1);
    expect(fingerprintText(sum)).not.toBe(withThree);
    addStamp(sum, 'extra.md', { lastModified: 7 }, -1);
    expect(fingerprintText(sum)).toBe(withThree);
  });

  it('reads a native decomposed name and its precomposed form as the same file', () => {
    expect(fingerprintFromEntries([{ relativePath: '한글.md'.normalize('NFD'), lastModified: 1 }])).toBe(
      fingerprintFromEntries([{ relativePath: '한글.md'.normalize('NFC'), lastModified: 1 }]),
    );
  });

  it('is the empty text for no files', () => {
    expect(fingerprintFromEntries([])).toBe('');
  });
});

describe('parseFingerprint', () => {
  it('round-trips the text of a sum', () => {
    const text = fingerprintFromEntries(stamps);
    const sum = parseFingerprint(text);
    expect(sum).not.toBeNull();
    expect(fingerprintText(sum!)).toBe(text);
  });

  it('reads the empty text as the sum of no files', () => {
    expect(parseFingerprint('')).toEqual({ count: 0, a: 0, b: 0 });
  });

  it('refuses text that is not three numbers', () => {
    expect(parseFingerprint('not-a-fingerprint')).toBeNull();
    expect(parseFingerprint('3.zz')).toBeNull();
  });
});

describe('sameStamp', () => {
  const known = { lastModified: 5, size: 100, fileId: 7 };

  it('holds only when the time, the size and the file id are all the known ones', () => {
    expect(sameStamp(known, { ...known })).toBe(true);
    expect(sameStamp(known, { ...known, lastModified: 4 })).toBe(false);
    expect(sameStamp(known, { ...known, size: 101 })).toBe(false);
    expect(sameStamp(known, { ...known, fileId: 8 })).toBe(false);
  });

  it('does not hold when either side misses a part the other has', () => {
    expect(sameStamp(known, {})).toBe(false);
    expect(sameStamp(known, { lastModified: 5, size: 100 })).toBe(false);
    expect(sameStamp({ lastModified: 5 }, known)).toBe(false);
  });

  it('goes by the time and the size where the system gives no file id', () => {
    expect(sameStamp({ lastModified: 5, size: 100 }, { lastModified: 5, size: 100 })).toBe(true);
  });
});
