import { describe, expect, it } from 'vitest';

import { readVaultMapSummary, summarizeVaultMap, type MapSummaryDoc } from '@/shared/lib/vault-folder/map-summary/map-summary';

import { folderPreviewRows, type NewFolderHolds } from '@/widgets/new-folder';

import { boxesOverlap, codeScene, emptyScene, exampleScene, fitRowText, labelBox, markBox, markScale, organizationScene, placeholderScene, summaryScene, unreachedScene, vacantScene, type PanelRowInput, type ScenePicture } from './door-scene';

const BOXES = [
  [536, 468],
  [536, 512],
  [552, 568],
  [928, 748],
  [1976, 1288],
] as const;

const NAMES = {
  customer: 'Customer', operations: 'Operations', operationsHead: 'Operations head', orderClerk: 'Order clerk', orderLedger: 'Order ledger',
  orderIntake: 'Order intake', lateOrders: 'Late orders', weeklyCounts: 'Weekly counts', shipFast: 'Ship in two days',
};

/** The creation step's rows as the stage receives them, notes in English. */
function previewRows(kind: 'organization' | 'empty', folderName: string, holds: NewFolderHolds = 'map'): PanelRowInput[] {
  return folderPreviewRows(kind, holds).map((row) => ({
    id: row.path || 'root', text: row.depth === 0 ? `${folderName}/` : row.name, depth: row.depth, icon: row.icon,
    written: row.written, note: row.note, holds: row.holds,
  }));
}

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
  vacant: (width, height) => vacantScene(width, height),
  unreached: (width, height) => unreachedScene('Could not reach this folder', width, height),
  code: (width, height) => codeScene(width, height),
  organization: (width, height) => organizationScene(previewRows('organization', 'customer-organization'), NAMES, width, height),
  longName: (width, height) => organizationScene(previewRows('organization', 'customer-organization-claims-onboarding-2026'), NAMES, width, height),
  empty: (width, height) => emptyScene(previewRows('empty', 'my-ontology'), width, height),
  wiki: (width, height) => emptyScene(previewRows('empty', 'my-ontology', 'wiki'), width, height),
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

      it(`${name} keeps every name clear of the others and of every other mark in a ${width} x ${height} box`, () => {
        const picture = compose(width, height);
        const named = picture.nodes.flatMap((node) => {
          const box = labelBox(node);
          return box ? [{ node, box }] : [];
        });
        for (const [index, { node, box }] of named.entries()) {
          for (const other of named.slice(index + 1)) expect(boxesOverlap(box, other.box), `${node.label} / ${other.node.label}`).toBe(false);
          for (const mark of picture.nodes) {
            if (mark !== node) expect(boxesOverlap(box, markBox(mark)), `${node.label} over ${mark.id}`).toBe(false);
          }
        }
      });

      it(`${name} walks its light only along relations it draws in a ${width} x ${height} box`, () => {
        const picture = compose(width, height);
        const drawn = new Set(picture.edges.flatMap((edge) => [`${edge.from}>${edge.to}`, `${edge.to}>${edge.from}`]));
        for (let index = 1; index < picture.tour.length; index += 1) {
          const hop = `${picture.tour[index - 1]}>${picture.tour[index]}`;
          expect(drawn.has(hop), hop).toBe(true);
        }
      });
    }
  }

  it('fills the box rather than sitting small in its middle', () => {
    for (const name of ['example', 'placeholder'] as const) {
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

  it('draws a dot round the hub for each concept the folder last counted, within a bound', () => {
    expect(placeholderScene(0, 928, 748).nodes).toHaveLength(1);
    expect(placeholderScene(4, 928, 748).nodes).toHaveLength(5);
    expect(placeholderScene(85, 928, 748).nodes).toHaveLength(86);
    expect(placeholderScene(5000, 928, 748).nodes).toHaveLength(160);
    expect(placeholderScene(null, 928, 748).nodes).toHaveLength(25);
  });

  it('draws a folder map with no concepts, one concept, no project, or only relations without failing', () => {
    const summary = (docs: MapSummaryDoc[]) => readVaultMapSummary(summarizeVaultMap(docs))!;
    const empty = summary([]);
    expect(summaryScene(empty, 536, 512).nodes).toEqual([]);
    expect(summaryScene(empty, 536, 512).tour).toEqual([]);
    expect(Number.isFinite(summaryScene(empty, 536, 512).end)).toBe(true);

    const single = summaryScene(summary([{ slug: 'project', frontmatter: { kind: 'project' } }]), 536, 512);
    expect(single.nodes).toHaveLength(1);
    expect(single.tour).toEqual([]);

    const hubless = summaryScene(summary([
      { slug: 'domains/a', frontmatter: { kind: 'domain', capabilities: ['capabilities/a1'] } },
      { slug: 'capabilities/a1', frontmatter: { kind: 'capability' } },
    ]), 536, 512);
    expect(hubless.nodes.some((node) => node.hub)).toBe(false);
    expect(hubless.islands!.islands.map((island) => island.members)).toEqual([['1']]);
    // No hub, no spokes: the light has no drawn relation to walk.
    expect(hubless.tour).toEqual([]);

    const relationsOnly = summaryScene({ ...shopSummary(), treeEdgeCount: 0 }, 536, 512);
    expect(relationsOnly.edges.every((edge) => edge.tier === 'main')).toBe(true);
    expect(relationsOnly.nodes).toHaveLength(shopSummary().nodes.length);
  });

  it('draws a folder with no concepts as its hub and three vacant places, and one not reached as a dashed hub in a dashed disc', () => {
    const vacant = vacantScene(928, 748);
    expect(vacant.nodes).toHaveLength(1);
    expect(vacant.islands!.islands.every((island) => island.ghost)).toBe(true);
    expect(vacant.islands!.islands).toHaveLength(3);
    const unreached = unreachedScene('not reached', 928, 748);
    expect(unreached.nodes.map((node) => node.ghost)).toEqual([true]);
    expect(unreached.islands!.islands).toHaveLength(1);
    expect(unreached.islands!.note!.text).toBe('not reached');
    expect(unreached.islands!.note!.y).toBeGreaterThan(unreached.nodes[0].y + unreached.nodes[0].halfHeight);
  });

  it('shows every organization document type once its folder unfolds', () => {
    const picture = organizationScene(previewRows('organization', 'acme'), NAMES, 928, 748);
    expect(new Set(picture.nodes.map((node) => node.shape))).toEqual(new Set(['unit', 'role', 'system', 'work', 'decision', 'commitment', 'goal']));
  });

  it('cuts a row to the room it has by whole characters, a folder keeping its slash', () => {
    expect(fitRowText('claims/', 200)).toBe('claims/');
    const latin = fitRowText(`${'a'.repeat(60)}/`, 120);
    expect(latin.endsWith('…/')).toBe(true);
    expect(latin.length).toBeLessThan(25);
    const hangulName = '고객사-클레임-온보딩-프로젝트-폴더/';
    const hangul = fitRowText(hangulName, 120);
    expect(hangul.endsWith('…/')).toBe(true);
    // A Hangul syllable is about as wide as two Latin letters, so it keeps fewer characters than Latin.
    expect(Array.from(hangul).length).toBeLessThan(Array.from(latin).length);
    const emoji = fitRowText('🚀🚀🚀🚀🚀🚀🚀🚀🚀🚀🚀🚀🚀🚀', 60);
    expect(emoji).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u);
  });

  it('sizes a preview panel to its widest row, lets a long folder name widen it only a little, and shows notes only where they fit', () => {
    const picture = emptyScene(previewRows('empty', 'my-ontology'), 928, 748);
    expect(picture.rows.find((row) => row.id === 'capabilities/example-capability.md')!.text).toBe('example-capability.md');
    expect(picture.rows.some((row) => row.note)).toBe(true);
    expect(emptyScene(previewRows('empty', 'my-ontology'), 536, 512).rows.every((row) => row.note === null)).toBe(true);
    const long = organizationScene(previewRows('organization', 'a'.repeat(60)), NAMES, 928, 748);
    expect(long.panel!.width).toBe(organizationScene(previewRows('organization', 'b'.repeat(90)), NAMES, 928, 748).panel!.width);
    expect(long.rows[0].text.endsWith('…/')).toBe(true);
  });

  it('leaves every place vacant for a folder that holds no starter concept', () => {
    const picture = emptyScene(previewRows('empty', 'notes', 'wiki'), 928, 748);
    expect(picture.nodes.every((node) => node.ghost && node.label === null)).toBe(true);
    expect(picture.leads).toEqual([]);
  });
});
