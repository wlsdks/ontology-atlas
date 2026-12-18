// The manifest shape `scripts/docs-vault/build-docs-vault.mjs` emits.

import type { FolderContents, NotMappedAreas } from '@/shared/lib/open-vault/open-vault-protocol';

export interface VaultHeading {
  depth: number;
  text: string;
  slug: string;
}

/** What lists, the graph and the map need of every document; detail is read from the file on demand. */
export interface VaultDoc {
  slug: string;
  path: string;
  title: string;
  description?: string;
  tags: string[];
  frontmatter: Record<string, unknown>;
  /** Parser diagnostics are retained so health cannot hide malformed metadata. */
  diagnostics?: Array<{
    code: string;
    line: number;
    message: string;
  }>;
  /** The whole first paragraph (`readLeadParagraph`); a concept's summary on every surface. */
  definitionPreview?: string;
  /** No `definitionPreview`, yet the body holds prose where a definition belongs. Absent in the bundled manifest. */
  definitionUnread?: boolean;
  /** Source paths from the project competency block; derived at load, never written back. */
  meaningEvidencePaths?: string[];
  /** The codes of what a concept's body leaves unsaid. Absent: not a concept, or the bundled manifest. */
  meaningFindings?: string[];
  /**
   * Whether a capability's body cites read lines (`path:L12`); kept instead of the body. Absent:
   * not a capability, or a manifest built without it (the bundled one), so nothing was measured.
   */
  citesReadLines?: boolean;
  /**
   * A project's `Not mapped yet: N of M areas, R of T abilities.` line under `## Uncertainty` (`meaning-findings`).
   * Absent: not a project, no such line, or a manifest built without it (the bundled one).
   */
  notMappedAreas?: NotMappedAreas;
  updatedAt: string;
  revision?: number;
  linksOut: string[];
  /** `file.lastModified` in local mode, passed back as `expectedMtime` to detect outside edits. */
  mtime?: number;
}

/** A raw file under `sources/`, known from its directory entry only and never opened. */
export interface VaultSourceFile {
  path: string;
  name: string;
  format: string;
  bytes: number;
  mtime: number;
}

export interface VaultTreeNode {
  name: string;
  path: string;
  type: 'dir' | 'doc';
  slug?: string;
  title?: string;
  children?: VaultTreeNode[];
}

export interface VaultManifest {
  version: string;
  generatedAt: string;
  walkTruncated?: boolean;
  prunedDirs?: string[];
  /** Pruned build output folders (`out`, `build`, `dist`) that hold notes the walk did not read. */
  skippedNoteDirs?: string[];
  /** Source files passed over unread; present only when nonzero. */
  sourceFileCount?: number;
  docs: VaultDoc[];
  /** What the folder holds, counted by Rust; the bundled manifests have none. */
  contents?: FolderContents;
  /** `{ oldSlug: newSlug }` from `docs/.moved.json`, so old links still open; bundled manifest only. */
  aliases?: Record<string, string>;
  /** Raw sources, kept beside `docs` and never in it so nothing downstream treats one as a concept. */
  sources?: VaultSourceFile[];
  /** Per target slug, the documents that link to it or name it in a relation, by `compareCollated`. */
  backlinkSources: Record<string, string[]>;
  tags: Record<string, string[]>;
  tree: VaultTreeNode;
}
