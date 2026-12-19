import { layOutNeuralCloud } from '@/tests/helpers/neural-cloud';

import { DOME_PLANE, TAU, type DomeModel, type DomeViewKind } from './dome-shapes';
import { flatAnchorOf } from './flat-anchor';

export interface DomeInputNode {
  id: string;
  kind: DomeViewKind;
  x: number;
  y: number;
  parentId: string | null;
}

/** Every concept on its kind's own plane, dealt round the ring: known places for the camera's arithmetic. */
export function standDome(nodes: readonly DomeInputNode[]): DomeModel {
  const coords = new Map(
    nodes.map(({ id, kind }, at) => {
      const { y, r } = DOME_PLANE[kind];
      const bearing = (at / nodes.length) * TAU;
      return [id, { px: Math.cos(bearing) * r, py: y, pz: Math.sin(bearing) * r }] as const;
    }),
  );
  return { ...flatAnchorOf(nodes), coords };
}

/** The cloud the app draws of these concepts, each held by its `parentId`; any other relation is a dependency. */
export function layOutDome(nodes: readonly DomeInputNode[], dependencies: readonly { sourceId: string; targetId: string }[] = []): DomeModel {
  const { coords } = layOutNeuralCloud(
    nodes.map(({ id, kind }) => ({ id, label: id, kind })),
    [
      ...nodes.flatMap(({ id, parentId }) => (parentId === null ? [] : [{ source: parentId, target: id, relationType: 'contains' }])),
      ...dependencies.map(({ sourceId, targetId }) => ({ source: sourceId, target: targetId, relationType: 'depends_on' })),
    ],
  );
  return { ...flatAnchorOf(nodes), coords };
}
