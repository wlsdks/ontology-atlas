import { describe, expect, it } from 'vitest';

import { readVaultMapSummary, summarizeVaultMap, type MapSummaryDoc } from '@/shared/lib/vault-folder/map-summary/map-summary';

import { codeScene, emptyScene, exampleScene, markScale, organizationScene, placeholderScene, rootRowText, summaryScene, type ScenePicture } from './door-scene';

const BOXES = [
  [552, 568],
  [928, 748],
  [1976, 1288],
] as const;

const NAMES = {
  customer: 'Customer', operations: 'Operations', operationsHead: 'Operations head', orderClerk: 'Order clerk', orderLedger: 'Order ledger',
  orderIntake: 'Order intake', lateOrders: 'Late orders', weeklyCounts: 'Weekly counts', shipFast: 'Ship in two days',
};

function shopSummary() {
  const docs: MapSummaryDoc[] = [{ slug: 'project', frontmatter: { kind: 'project', domains: ['domains/a', 'domains/b'] } }];
  for (const domain of ['a', 'b']) {
    docs.push({ slug: `domains/${domain}`, title: `Domain ${domain}`, frontmatter: { kind: 'domain', capabilities: [`capabilities/${domain}1`, `capabilities/${domain}2`] } });
    for (const capability of [`${domain}1`, `${domain}2`]) docs.push({ slug: `capabilities/${capability}`, frontmatter: { kind: 'capability' } });
  }
  return readVaultMapSummary(summarizeVaultMap(docs))!;
}

const SCENES: Record<string, (width: number, height: number) => ScenePicture> = {
  example: (width, height) => exampleScene({ project: 'shop', domains: ['payments', 'orders', 'catalog', 'accounts', 'shipping'] }, width, height),
  summary: (width, height) => summaryScene(shopSummary(), width, height),
  placeholder: (width, height) => placeholderScene(85, width, height),
  code: (width, height) => codeScene(width, height),
  organization: (width, height) => organizationScene('customer-organization', NAMES, width, height),
  empty: (width, height) => emptyScene('my-ontology', width, height),
};

describe('the door stage pictures', () => {
  for (const [name, compose] of Object.entries(SCENES)) {
    for (const [width, height] of BOXES) {
      it(`${name} stays inside a ${width} x ${height} box, whole by its last step`, () => {
        const picture = compose(width, height);
        const ids = new Set(picture.nodes.map((node) => node.id));
        for (const node of picture.nodes) {
          expect(node.x - node.halfWidth, node.id).toBeGreaterThanOrEqual(0);
          expect(node.x + node.halfWidth, node.id).toBeLessThanOrEqual(width);
          expect(node.y - node.halfHeight, node.id).toBeGreaterThanOrEqual(0);
          expect(node.y + node.halfHeight, node.id).toBeLessThanOrEqual(height);
          expect(node.at, node.id).toBeLessThanOrEqual(picture.end);
        }
        for (const edge of picture.edges) {
          expect(ids.has(edge.from) && ids.has(edge.to), `${edge.from}-${edge.to}`).toBe(true);
          expect(edge.at).toBeLessThanOrEqual(picture.end);
        }
        for (const id of picture.tour) expect(ids.has(id), id).toBe(true);
        for (const row of picture.rows) expect(row.at).toBeLessThanOrEqual(picture.end);
      });
    }
  }

  it('fills the box rather than sitting small in its middle', () => {
    for (const name of ['example', 'summary', 'placeholder'] as const) {
      const [width, height] = BOXES[2];
      const picture = SCENES[name](width, height);
      const ys = picture.nodes.map((node) => node.y);
      const xs = picture.nodes.map((node) => node.x);
      const spread = Math.max((Math.max(...xs) - Math.min(...xs)) / width, (Math.max(...ys) - Math.min(...ys)) / height);
      expect(spread, name).toBeGreaterThan(0.6);
    }
  });

  it('grows its marks with the box, within a bound', () => {
    expect(markScale(928, 748)).toBeGreaterThan(markScale(552, 568));
    expect(markScale(400, 400)).toBe(1);
    expect(markScale(4000, 3000)).toBe(1.75);
  });

  it('lifts every code element out of the file it names, after that file is read', () => {
    const picture = codeScene(928, 748);
    for (const lead of picture.leads) {
      const row = picture.rows.find((candidate) => candidate.id === lead.row)!;
      const node = picture.nodes.find((candidate) => candidate.id === lead.node)!;
      expect(row.litAt).not.toBeNull();
      expect(node.at).toBeGreaterThan(row.litAt!);
      expect(node.travel).toBe(true);
    }
    expect(picture.leads).toHaveLength(6);
  });

  it('draws as many unknown concepts as the folder last counted', () => {
    expect(placeholderScene(85, 928, 748).nodes).toHaveLength(85);
    expect(placeholderScene(null, 928, 748).nodes).toHaveLength(24);
  });

  it('shows every organization document type once its folder unfolds', () => {
    const picture = organizationScene('acme', NAMES, 928, 748);
    expect(new Set(picture.nodes.map((node) => node.shape))).toEqual(new Set(['unit', 'role', 'system', 'work', 'decision', 'commitment', 'goal']));
  });

  it('cuts a long typed folder name to the panel, keeping a short one whole', () => {
    expect(rootRowText('claims')).toBe('claims/');
    expect(rootRowText('a'.repeat(40))).toBe(`${'a'.repeat(21)}…/`);
  });
});
