import { expect, it } from 'vitest';
import { mapCensusOf } from './map-census';

it('counts what the map draws, a concept without a document of its own included, and names what it leaves out', () => {
  const nodes = [
    { id: 'domain:orders', kind: 'domain' },
    { id: 'capability:pay', kind: 'capability' },
    { id: 'element:cart-session', kind: 'element' },
    { id: 'feature:unknown-kind', kind: 'feature' },
  ];
  const edges = [
    { from: 'domain:orders', to: 'capability:pay' },
    { from: 'feature:unknown-kind', to: 'domain:orders' },
  ];
  expect(mapCensusOf({ nodes, edges })).toEqual({ concepts: 3, relations: 1, offMap: 1 });
});
