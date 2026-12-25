import { describe, expect, it } from 'vitest';

import {
  DISCOVERY_MIN_FILE_BYTES,
  discoveryAcceptsDirectory,
  discoveryAcceptsFile,
  discoveryExtension,
  discoveryOffersNote,
  discoverySkipReason,
  discoveryVaultOwns,
} from '../../e2e/source-discovery-rules';
import offered from '../../../src-tauri/crates/source-library/src/library/source_discovery/fixtures/offered-sources.json';
import discoveryCases from '../../fixtures/source-discovery-cases.json';

/** The TypeScript rules judge the shared table as the Rust walk does (`tests.rs` under `src-tauri/crates/source-library/src/library/`). */
describe('discovery proposes ordinary project documents', () => {
  it.each(['Requirements.pdf', 'quarter plan.docx', 'numbers.xlsx', 'deck.pptx', 'notes.txt'])(
    'accepts %s',
    (name) => {
      expect(discoveryAcceptsFile(name)).toBe(true);
    },
  );

  it('reads the extension case-insensitively', () => {
    expect(discoveryExtension('Plan.PDF')).toBe('pdf');
    expect(discoveryExtension('LICENSE')).toBe('');
    expect(discoveryAcceptsFile('Plan.PDF')).toBe(true);
  });
});

describe('the shared discovery table (tests/fixtures/source-discovery-cases.json)', () => {
  it.each(discoveryCases.directories)(
    'judges the folder $path the same with either separator',
    ({ path, descends }) => {
      expect(discoveryAcceptsDirectory(path)).toBe(descends);
    },
  );

  /** What the walk offers: every folder on the way accepted, the name accepted, and big enough. */
  const offeredByTheRules = (row: { path: string; bytes: number }) => {
    const parts = row.path.split('/');
    const foldersAccepted = parts
      .slice(0, -1)
      .every((_, at) => discoveryAcceptsDirectory(parts.slice(0, at + 1).join('/')));
    return foldersAccepted && discoveryAcceptsFile(parts[parts.length - 1]!) && row.bytes >= DISCOVERY_MIN_FILE_BYTES;
  };

  it('offers exactly the rows the table keeps', () => {
    for (const row of discoveryCases.files) {
      expect(offeredByTheRules(row), row.path).toBe(row.offered);
    }
  });

  const namesRefusedBy = (rule: string) =>
    discoveryCases.files.filter((row) => row.rule === rule).map((row) => row.path.split('/').at(-1)!);

  it('refuses password, key and hidden files by their names, not by a format it does not know', () => {
    const [secrets, hidden] = [namesRefusedBy('credential'), namesRefusedBy('dotfile')];
    expect(secrets).not.toEqual([]);
    expect(hidden).not.toEqual([]);
    for (const name of secrets) expect(discoverySkipReason(name), name).toBe('secretName');
    for (const name of hidden) expect(name.startsWith('.') && !discoveryAcceptsFile(name), name).toBe(true);
  });

  it("offers none of the owner's three junk files", () => {
    for (const row of discoveryCases.ownerReport) {
      expect(offeredByTheRules(row), row.path).toBe(false);
    }
  });
});

it('offers from the open folder what the app offers, with nothing brought in yet', () => {
  const open = Object.entries(offered.open).filter(([path, text]) => {
    const parts = path.split('/');
    return parts.slice(0, -1).every((_, at) => discoveryAcceptsDirectory(parts.slice(0, at + 1).join('/')))
      && !discoveryVaultOwns(path) && discoveryOffersNote(path, text)
      && discoveryAcceptsFile(parts.at(-1)!) && text.length >= DISCOVERY_MIN_FILE_BYTES;
  });
  const recorded = offered.offered.filter((key) => key.startsWith('/open\0')).map((key) => key.slice('/open\0'.length));
  expect(open.map(([path]) => path).filter((path) => !offered.imported.includes(path)).sort()).toEqual(recorded);
});
