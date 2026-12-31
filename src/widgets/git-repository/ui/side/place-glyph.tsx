import { Archive, Bot, CirclePlay, Cloud, FileDiff, Folder, GitBranch, GitCommitHorizontal, History, Package, Tag, Waypoints, type LucideIcon } from "lucide-react";

import type { GitPlace } from "../../lib/git-place";
import type { SideSection } from "../../lib/side-rows";

/** One mark for each place and each section; what stands in a section carries the section's own in the head over its list. */
export const SECTION_GLYPH: Readonly<Record<SideSection, LucideIcon>> = {
  branches: GitBranch,
  remotes: Cloud,
  tags: Tag,
  stashes: Archive,
  worktrees: Folder,
  submodules: Package,
};

export const PLACE_GLYPH: Readonly<Record<GitPlace["kind"], LucideIcon>> = {
  changes: FileDiff,
  history: History,
  agents: Bot,
  github: CirclePlay,
  ontology: Waypoints,
  branch: SECTION_GLYPH.branches,
  remote: SECTION_GLYPH.remotes,
  tag: SECTION_GLYPH.tags,
  stash: SECTION_GLYPH.stashes,
  worktree: SECTION_GLYPH.worktrees,
  left: GitCommitHorizontal,
};
