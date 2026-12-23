import { invoke } from '@tauri-apps/api/core';

import type { FieldLightsRead, FieldRead } from '@/shared/contract/work-status';

import { isWorkStatusAvailable } from './tauri-work-status';

export type { FieldFolder, FieldLight, FieldLightsRead, FieldRead } from '@/shared/contract/work-status';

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
