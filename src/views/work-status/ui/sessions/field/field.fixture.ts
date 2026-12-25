import type { FieldLight, FieldRead } from '@/shared/lib/work-status/tauri-work-status-field';

import { openGeometry, type FieldGeometry } from './field-geometry';

const PITCH = 8;

/** Two root plates side by side, each 300 by 200 px with one grid of 30 columns, 8 px apart. */
export function readOfTwoFolders({ files = 13_000, hole }: { files?: number; hole?: number } = {}): FieldRead {
  const steps = [0, 1].flatMap(plate => Array.from({ length: 600 }, (_, dot) => (plate * 600 + dot === hole ? [0xffff, 0xffff] : [(plate * 300 + 20 + (dot % 30) * PITCH) * 16, (30 + Math.floor(dot / 30) * PITCH) * 16]))).flat();
  const bytes = new Uint8Array(Uint16Array.from(steps).buffer);
  const plate = (index: number) => ({ path: `folder-${index}`, name: `folder-${index}`, kind: 'folder' as const, level: 1 as const, x: index * 300, y: 0, w: 300, h: 200, files: 600, firstDot: index * 600, dots: 600 });
  return {
    status: 'read', generation: 1, files, filesPerDot: 1, folders: [plate(0), plate(1)], leaves: [{ firstDot: 0, dots: 1200, pitch: PITCH }],
    positions: btoa(String.fromCharCode(...bytes)), leftOut: [],
  };
}

export const twoFolders = (of?: Parameters<typeof readOfTwoFolders>[0]): FieldGeometry => openGeometry(readOfTwoFolders(of));

/** The dot in `column` and `row` of a plate's grid. */
export const dotAt = (column: number, row: number, plate = 0) => plate * 600 + row * 30 + column;

export const lightOf = (dot: number, patch: Partial<FieldLight> = {}): FieldLight => ({ dot, path: `folder-0/file-${dot}.ts`, uncommitted: [], isNew: false, isFolder: false, ...patch });

/** Files not committed in `worktreeId`, last written at `changedAtMs`. */
export const changedIn = (worktreeId: string, changedAtMs: number) => ({ worktreeId, changedAtMs });
