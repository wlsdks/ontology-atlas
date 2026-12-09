import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

import { parseFrontmatter } from '@/shared/lib/vault-document/parse-frontmatter';
import { readVaultMapSummary, summarizeVaultMap, type MapSummaryDoc } from '@/shared/lib/vault-folder/map-summary/map-summary';

import { segmentBetween, summaryScene } from './door-scene';
import { boxesMeet, boxMeetsCircle, ISLAND_CORE_UNITS, islandScene, type IslandLayout } from './island-layout';

/** The repository's own ontology, read as the app reads a folder: every Markdown file with its frontmatter. */
function dogfoodDocs(root = join(process.cwd(), 'docs/ontology')): MapSummaryDoc[] {
  const docs: MapSummaryDoc[] = [];
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.md')) {
        const { frontmatter } = parseFrontmatter(readFileSync(path, 'utf8'));
        const slug = relative(root, path).replace(/\.md$/, '');
        docs.push({ slug, title: typeof frontmatter.title === 'string' ? frontmatter.title : undefined, frontmatter });
      }
    }
  };
  walk(root);
  return docs;
}

/** A project with one domain per size, each holding that many capabilities and elements, related inside and across. */
function syntheticDocs(sizes: readonly number[], options: { loose?: number; capabilityShare?: number; names?: readonly string[] } = {}): MapSummaryDoc[] {
  const docs: MapSummaryDoc[] = [{ slug: 'project', title: 'Project', frontmatter: { kind: 'project' } }];
  const share = options.capabilityShare ?? 0.32;
  sizes.forEach((size, d) => {
    docs.push({ slug: `domains/d${d}`, title: options.names?.[d] ?? `Domain ${d}`, frontmatter: { kind: 'domain' } });
    for (let m = 0; m < size; m += 1) {
      const kind = m < size * share ? 'capability' : 'element';
      const relates = [`${kind === 'capability' ? 'capabilities' : 'elements'}/d${d}-${(m + 3) % size}`];
      if (m % 9 === 0 && sizes.length > 1) relates.push(`capabilities/d${(d + 1) % sizes.length}-0`);
      docs.push({ slug: `${kind === 'capability' ? 'capabilities' : 'elements'}/d${d}-${m}`, frontmatter: { kind, domain: `domains/d${d}`, relates } });
    }
  });
  for (let m = 0; m < (options.loose ?? 0); m += 1) {
    docs.push({ slug: `capabilities/loose-${m}`, frontmatter: { kind: m < (options.loose ?? 0) * share ? 'capability' : 'element', relates: [`capabilities/loose-${(m + 2) % (options.loose ?? 1)}`] } });
  }
  return docs;
}

/** Stage boxes from the 1040 px window to a 2560 px one. */
const BOXES = [
  [456, 488],
  [928, 668],
  [1816, 1208],
] as const;

const HUB_HALF_PX = 18.75;

const pictures = {
  dogfood: () => readVaultMapSummary(summarizeVaultMap(dogfoodDocs()))!,
  one: () => readVaultMapSummary(summarizeVaultMap(syntheticDocs([23])))!,
  two: () => readVaultMapSummary(summarizeVaultMap(syntheticDocs([21, 14])))!,
  nine: () => readVaultMapSummary(summarizeVaultMap(syntheticDocs([130, 96, 84, 70, 66, 58, 40, 34, 18])))!,
  bare: () => readVaultMapSummary(summarizeVaultMap(syntheticDocs([], { loose: 26 })))!,
  /* A domain far bigger than the rest shrinks the pitch until pixel pads outweigh the gap between discs. */
  giant: () => readVaultMapSummary(summarizeVaultMap(syntheticDocs([5000, 30, 20, 10])))!,
  thousand: () => readVaultMapSummary(summarizeVaultMap(syntheticDocs([1000, 30, 20, 10])))!,
  lopsided: () => readVaultMapSummary(summarizeVaultMap(syntheticDocs([5000, 4, 3, 2, 1])))!,
  englishNames: () => readVaultMapSummary(summarizeVaultMap(syntheticDocs([40, 30, 25, 20, 18, 15, 12, 10, 8, 6, 5, 4], { names: ['Payments', 'Order management', 'Settlement and refunds', 'Members', 'Shipment tracking', 'Product catalog', 'Notifications', 'Search', 'Reviews and ratings', 'Coupons', 'Inventory', 'Customer support'] })))!,
  koreanNames: () => readVaultMapSummary(summarizeVaultMap(syntheticDocs([130, 96, 84, 70, 66, 58, 40, 34, 18], { names: ['결제', '주문 관리', '정산과 환불', '회원', '배송 추적', '상품 카탈로그', '알림', '검색', '리뷰와 평점'] })))!,
  capitals: () => readVaultMapSummary(summarizeVaultMap(syntheticDocs([60, 50, 40, 30, 20, 10], { names: ['MEMBERSHIP WORKFLOW', 'BILLING LEDGER', 'ACCESS CONTROL', 'DATA EXPORT', 'AUDIT TRAIL', 'WEBHOOKS'] })))!,
};

function discsOf(layout: IslandLayout) {
  return layout.hubDisc.radius > 0 ? [...layout.islands, layout.hubDisc] : layout.islands;
}

describe('islandScene', () => {
  it('draws the dogfood ontology as its four domains, every relation and spoke short', () => {
    const picture = pictures.dogfood();
    for (const [width, height] of BOXES) {
      const scene = summaryScene(picture, width, height);
      expect(scene.islands!.islands.filter((island) => island.domain !== null)).toHaveLength(picture.counts.domain);
      const limit = 0.35 * Math.hypot(width, height);
      const byId = new Map(scene.nodes.map((node) => [node.id, node]));
      for (const edge of scene.edges) expect(segmentBetween(byId.get(edge.from)!, byId.get(edge.to)!).length, `spoke ${edge.to}`).toBeLessThanOrEqual(limit);
      for (const island of scene.islands!.islands) {
        for (const relation of island.relations) {
          const from = byId.get(relation.from)!;
          const to = byId.get(relation.to)!;
          expect(Math.hypot(from.x - to.x, from.y - to.y), `relation ${relation.from}-${relation.to}`).toBeLessThanOrEqual(limit);
        }
      }
      const layout = islandScene(picture, width, height, HUB_HALF_PX);
      for (const bridge of layout.bridges.filter((candidate) => candidate.straight)) {
        expect(Math.hypot(bridge.x2 - bridge.x1, bridge.y2 - bridge.y1)).toBeLessThanOrEqual(limit);
      }
    }
  });

  for (const [name, compose] of Object.entries(pictures)) {
    for (const [width, height] of BOXES) {
      it(`keeps ${name}'s discs apart, each member on its own disc, inside a ${width} x ${height} box`, () => {
        const layout = islandScene(compose(), width, height, HUB_HALF_PX);
        const discs = discsOf(layout);
        if (layout.hubNode >= 0) {
          for (const island of layout.islands) expect(Math.hypot(island.x - layout.hubX, island.y - layout.hubY), 'an island over the hub mark').toBeGreaterThan(island.radius + HUB_HALF_PX * layout.scale);
        }
        for (const [index, disc] of discs.entries()) {
          expect(disc.x - disc.radius).toBeGreaterThanOrEqual(0);
          expect(disc.x + disc.radius).toBeLessThanOrEqual(width);
          expect(disc.y - disc.radius).toBeGreaterThanOrEqual(0);
          expect(disc.y + disc.radius).toBeLessThanOrEqual(height);
          for (const other of discs.slice(index + 1)) expect(Math.hypot(disc.x - other.x, disc.y - other.y)).toBeGreaterThan(disc.radius + other.radius);
          for (const member of disc.members) {
            const markHalf = (layout.dots ? 1.6 : 5.5) * layout.scale;
            expect(Math.hypot(layout.x[member] - disc.x, layout.y[member] - disc.y) + markHalf, `member ${member}`).toBeLessThanOrEqual(disc.radius);
          }
          for (let speck = 0; speck < disc.specks.length; speck += 2) {
            expect(Math.hypot(disc.specks[speck] - disc.x, disc.specks[speck + 1] - disc.y)).toBeLessThanOrEqual(disc.radius);
          }
        }
      });

      it(`sets ${name}'s names clear of each other, of other discs, of the hub and of the edge in a ${width} x ${height} box`, () => {
        const layout = islandScene(compose(), width, height, HUB_HALF_PX);
        const hubHalf = HUB_HALF_PX * layout.scale;
        const hubBox = { left: layout.hubX - hubHalf, right: layout.hubX + hubHalf, top: layout.hubY - hubHalf, bottom: layout.hubY + hubHalf };
        // Every island keeps a name, shortened if it must be.
        expect(layout.names.map((name) => name.island).sort((a, b) => a - b)).toEqual(layout.islands.flatMap((island, index) => (island.label ? [index] : [])));
        for (const name of layout.names) expect(layout.islands[name.island].label!.startsWith(name.text.replace(/…$/, ''))).toBe(true);
        for (const [index, name] of layout.names.entries()) {
          const { box } = name;
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(width);
          expect(box.top).toBeGreaterThanOrEqual(0);
          expect(box.bottom).toBeLessThanOrEqual(height);
          for (const other of layout.names.slice(index + 1)) expect(boxesMeet(box, other.box), `${name.island} / ${other.island}`).toBe(false);
          for (const [discIndex, disc] of discsOf(layout).entries()) {
            if (discIndex !== name.island) expect(boxMeetsCircle(box, disc.x, disc.y, disc.radius), `${name.island} over disc ${discIndex}`).toBe(false);
          }
          if (layout.hubNode >= 0) expect(boxesMeet(box, hubBox), `${name.island} over the hub`).toBe(false);
        }
      });
    }
  }

  it("gives each domain a disc whose area beyond its core follows its total, within 15 %", () => {
    for (const compose of [pictures.dogfood, pictures.two, pictures.nine]) {
      const layout = islandScene(compose(), 928, 668, HUB_HALF_PX);
      const ratios = layout.islands.map((island) => (Math.PI * (island.units ** 2 - ISLAND_CORE_UNITS ** 2)) / island.total);
      const mean = ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length;
      for (const ratio of ratios) expect(Math.abs(ratio / mean - 1)).toBeLessThanOrEqual(0.15);
    }
  });

  it('draws members of every one of nine domains on a 600-concept folder, and stipples the rest', () => {
    const layout = islandScene(pictures.nine(), 928, 668, HUB_HALF_PX);
    expect(layout.islands).toHaveLength(9);
    for (const island of layout.islands) {
      expect(island.members.length, island.label ?? '').toBeGreaterThanOrEqual(1);
      expect(island.specks.length / 2).toBe(island.total - island.members.length);
    }
  });

  it('joins every island to the hub only when every disc touches it, and drops the curves through the hub otherwise', () => {
    const near = islandScene(pictures.dogfood(), 928, 668, HUB_HALF_PX);
    expect(near.spokes).toBe(true);
    const far = islandScene(pictures.nine(), 928, 668, HUB_HALF_PX);
    expect(far.spokes).toBe(false);
    expect(far.bridges.every((bridge) => bridge.straight)).toBe(true);
    for (const bridge of far.bridges) expect(bridge.width).toBeLessThanOrEqual(4);
  });

  it('stands a folder with no domain on one hub disc, and draws members as dots only when marks would be too small', () => {
    const bare = islandScene(pictures.bare(), 928, 668, HUB_HALF_PX);
    expect(bare.islands).toHaveLength(0);
    expect(bare.hubDisc.members).toHaveLength(26);
    expect(bare.dots).toBe(false);
    const tiny = islandScene(pictures.nine(), 456, 488, HUB_HALF_PX);
    expect(tiny.dots).toBe(tiny.pitch / 22 < 0.7);
  });

  it('folds domains past the 24th into the hub disc', () => {
    const sizes = Array.from({ length: 30 }, (_, index) => 2 + (index % 5));
    const layout = islandScene(readVaultMapSummary(summarizeVaultMap(syntheticDocs(sizes)))!, 1816, 1208, HUB_HALF_PX);
    expect(layout.islands.length).toBeLessThanOrEqual(24);
    expect(layout.hubDisc.members.length).toBeGreaterThan(0);
  });

  it('stands the hub at the box centre whatever the islands, so swapping pictures never shows two hubs', () => {
    for (const make of [pictures.dogfood, pictures.nine, pictures.bare]) {
      for (const [width, height] of [[456, 488], [928, 668], [1816, 1208]]) {
        const layout = islandScene(make(), width, height, HUB_HALF_PX);
        expect(layout.hubX).toBeCloseTo(width / 2, 6);
        expect(layout.hubY).toBeCloseTo(height / 2, 6);
      }
    }
  });

  it('is the same layout for the same picture', () => {
    const one = islandScene(pictures.dogfood(), 928, 668, HUB_HALF_PX);
    const other = islandScene(pictures.dogfood(), 928, 668, HUB_HALF_PX);
    expect([...one.x]).toEqual([...other.x]);
    expect(one.names).toEqual(other.names);
  });
});
