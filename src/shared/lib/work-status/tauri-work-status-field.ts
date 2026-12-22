import { invoke } from '@tauri-apps/api/core';

import { isWorkStatusAvailable, type HandKey } from './tauri-work-status';

/** Mirrors `src-tauri/src/work_status/field/`, which owns the contract. */
export interface FieldFolder {
  /** From the repository's top; '' for a pooled plate. */
  path: string;
  /** What is drawn on the plate; '' for a pooled plate. */
  name: string;
  kind: 'folder' | 'other' | 'loose';
  /** 1: a root plate. 2: a plate inside one. */
  level: 1 | 2;
  /** px in the asked size. */
  x: number;
  y: number;
  w: number;
  h: number;
  files: number;
  /** Its dots are `firstDot` to `firstDot + dots - 1`; a level 1 run holds its level 2 runs. */
  firstDot: number;
  dots: number;
}

/** One leaf grid, for the size of a dot and a light. */
export interface FieldLeaf {
  firstDot: number;
  dots: number;
  pitch: number;
}

export interface FieldRead {
  /** `failed`: Git listed no names; every other field is then empty or 0. */
  status: 'read' | 'failed';
  /** Rises when a dot's index means another file; a resize that keeps `filesPerDot` keeps it. */
  generation: number;
  files: number;
  filesPerDot: 1 | 2 | 4 | 8;
  folders: FieldFolder[];
  leaves: FieldLeaf[];
  /** Base64 of little-endian u16 pairs x, y in 1/16 px, by dot. 65535, 65535: a hole. */
  positions: string;
  /** Worktrees whose names could not be read or passed 100,000, and those past the 64 read. */
  leftOut: string[];
}

export interface FieldLightHand extends HandKey {
  readAtMs: number | null;
  changedAtMs: number | null;
}

export interface FieldUncommitted {
  worktreeId: string;
  changedAtMs: number | null;
}

/** One lit file. Two or more `uncommitted` draw the ring. */
export interface FieldLight {
  dot: number;
  path: string;
  /** Newest act first, one entry a hand. */
  hands: FieldLightHand[];
  uncommitted: FieldUncommitted[];
  /** Not in Git yet. */
  isNew: boolean;
  /** An untracked folder, drawn as one dot. */
  isFolder: boolean;
}

export interface FieldLightsRead {
  /** The field's current generation. When it is not the page's, `lights` is empty and the page asks the field again. */
  generation: number;
  serial: number;
  whole: boolean;
  /** Changed since `since`, newest act first; at most 2,000 are lit in all. */
  lights: FieldLight[];
  /** Paths no longer lit. */
  gone: string[];
  /** Lit files past 2,000. */
  more: number;
  /** Worktrees with over 5,000 uncommitted files, and those past the 64 read, left out of the rings. */
  leftOut: string[];
}

/** The field of `worktreeIds` laid out in `width` by `height` px, rounded here and held to 64 to 4,095 in Rust. */
export async function readField(repositoryPath: string, worktreeIds: readonly string[], width: number, height: number): Promise<FieldRead | null> {
  if (!isWorkStatusAvailable()) return null;
  return invoke<FieldRead | null>('work_status_field', { repositoryPath, worktreeIds, width: Math.round(width), height: Math.round(height) });
}

/** The files one dot stands for, 8 at most; `null` when `generation` is no longer the field's. */
export async function readFieldNames(repositoryPath: string, generation: number, dot: number): Promise<string[] | null> {
  return isWorkStatusAvailable() ? invoke<string[] | null>('work_status_field_names', { repositoryPath, generation, dot }) : null;
}

/** The lights that changed after the answer of serial `since`, on the dots of field `generation`. */
export async function readFieldLights(repositoryPath: string, generation: number, since: number | null): Promise<FieldLightsRead | null> {
  return isWorkStatusAvailable() ? invoke<FieldLightsRead | null>('work_status_field_lights', { repositoryPath, generation, since }) : null;
}
