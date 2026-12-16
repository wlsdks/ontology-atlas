/** The multiset hash of file stamps that tells whether a vault changed, kept without sorting. */

/**
 * What tells one version of a file from another without reading it. The time alone cannot: two files
 * unpacked from one archive share it and may swap names. `fileId` is the system's number for the
 * file, which moves with it; Windows gives none, so there an equal time and size read as unchanged.
 */
export interface FileStamp {
  lastModified: number;
  size?: number;
  fileId?: number;
}

/** A stamp missing a part the other has proves nothing, so the file is read. */
export function sameStamp(known: FileStamp, found: Partial<FileStamp>): boolean {
  return (
    found.lastModified !== undefined &&
    known.lastModified === found.lastModified &&
    known.size === found.size &&
    known.fileId === found.fileId
  );
}

export interface FingerprintSum {
  count: number;
  a: number;
  b: number;
}

/** Murmur3's finalizer: spreads every input bit over the word. */
function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function addStamp(sum: FingerprintSum, relativePath: string, { lastModified, size, fileId }: FileStamp, sign: 1 | -1): void {
  // NFC here too, or native NFD names would report a change on every focus.
  const stamp = `${relativePath.normalize('NFC')}@${lastModified}:${size ?? ''}:${fileId ?? ''}`;
  let a = 0x811c9dc5;
  let b = 0x9747b28c;
  for (let at = 0; at < stamp.length; at += 1) {
    const code = stamp.charCodeAt(at);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x5bd1e995);
    b ^= b >>> 15;
  }
  sum.count += sign;
  sum.a = (sum.a + sign * fmix32(a)) >>> 0;
  sum.b = (sum.b + sign * fmix32(b ^ stamp.length)) >>> 0;
}

export function fingerprintText(sum: FingerprintSum): string {
  return sum.count === 0 ? '' : `${sum.count}.${sum.a.toString(16)}.${sum.b.toString(16)}`;
}

export function parseFingerprint(text: string): FingerprintSum | null {
  if (text === '') return { count: 0, a: 0, b: 0 };
  const [count, a, b] = text.split('.');
  const sum = { count: Number(count), a: parseInt(a, 16), b: parseInt(b, 16) };
  return Number.isInteger(sum.count) && Number.isInteger(sum.a) && Number.isInteger(sum.b) ? sum : null;
}

/**
 * Order-free, so neither a build nor a path delta sorts 50,000 stamps: a delta adds and removes
 * only the stamps it touched. Two different stamp sets collide with probability about 2^-64,
 * and the next change or focus check repairs a collision.
 */
export function fingerprintFromEntries(
  entries: ReadonlyArray<{ relativePath: string } & FileStamp>,
): string {
  const sum: FingerprintSum = { count: 0, a: 0, b: 0 };
  for (const entry of entries) addStamp(sum, entry.relativePath, entry, 1);
  return fingerprintText(sum);
}
