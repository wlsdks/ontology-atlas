import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { readVaultMapSummary } from '@/shared/lib/vault-folder/map-summary';
import { mapSummaryOf, type WrittenNote } from '@/tests/helpers/ontology-through-rust';

import { folderPreviewRows, type NewFolderHolds } from '@/widgets/new-folder';

import en from '../../../../../messages/en/firstRun.json';
import ja from '../../../../../messages/ja/firstRun.json';
import ko from '../../../../../messages/ko/firstRun.json';
import zh from '../../../../../messages/zh/firstRun.json';

import { DOOR_EXAMPLES, exampleScene } from './door-examples';
import { boxesOverlap, codeScene, emptyScene, fitRowText, LABEL_PAD_PX, labelBox, LIGHT_GLOW_PX, markBox, markScale, namesOverRelations, organizationFolderScene, organizationFolderWords, organizationScene, placeholderScene, segmentBetween, segmentCrossesBox, summaryScene, unreachedScene, vacantScene, type OrganizationFolderInput, type PanelRowInput, type SceneBox, type ScenePicture } from './door-scene';

const LOCALE_MESSAGES: Record<string, { examples: Record<string, Record<string, string>> }> = { en, ja, ko, zh };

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

const STARTER = { project: 'My project', domain: 'Example domain', capability: 'Example capability', element: 'Example element' };

/** The creation step's rows as the stage receives them, notes in English. */
function previewRows(kind: 'organization' | 'empty', folderName: string, holds: NewFolderHolds = 'map'): PanelRowInput[] {
  return folderPreviewRows(kind, holds).map((row) => ({
    id: row.path || 'root', text: row.depth === 0 ? `${folderName}/` : row.name, depth: row.depth, icon: row.icon,
    written: row.written, note: row.note, holds: row.holds,
  }));
}

const JOBS = ['거래처 발주서', '단체주문 견적', '리뷰 답글', '매장 공지문', '신메뉴 소개글', '아르바이트 근무표 안내', '예약 문의 답장', '원두 납품 확인', '주간 재고 보고', '컴플레인 답장', '택배 지연 안내와 환불 절차 설명', '행사 협찬 제안 답장'];

/** An organization folder of `jobs` taught jobs, named as its record names them. */
function organizationFolder(jobs: number, over: Partial<OrganizationFolderInput> = {}): OrganizationFolderInput {
  return {
    jobNames: JOBS.slice(0, jobs), jobCount: jobs, documentCount: 0,
    words: { noJob: 'No job taught yet', noJobNext: 'Open the folder to teach the first one', jobs: `${jobs} taught jobs`, moreJobs: 'and more', documents: 'Organization documents' },
    ...over,
  };
}

const ORGANIZATION_FOLDERS: Record<string, OrganizationFolderInput> = {
  oneJob: organizationFolder(1),
  threeJobs: organizationFolder(3),
  twelveJobs: organizationFolder(12),
  thirteenJobs: organizationFolder(13),
  jobsAndDocuments: organizationFolder(12, { documentCount: 140 }),
  documentsAlone: organizationFolder(0, { documentCount: 14 }),
  noJob: organizationFolder(0),
  namesNotRead: organizationFolder(3, { jobNames: null }),
};

async function shopPicture() {
  const docs: WrittenNote[] = [{ slug: 'project', frontmatter: { kind: 'project', domains: ['domains/a', 'domains/b'] } }];
  for (const domain of ['a', 'b']) {
    docs.push({ slug: `domains/${domain}`, title: `Domain ${domain}`, frontmatter: { kind: 'domain', capabilities: [`capabilities/${domain}1`, `capabilities/${domain}2`] } });
    for (const capability of [`${domain}1`, `${domain}2`]) docs.push({ slug: `capabilities/${capability}`, frontmatter: { kind: 'capability' } });
  }
  return readVaultMapSummary(await mapSummaryOf(docs))!;
}

const SHOP = await shopPicture();

const SCENES: Record<string, (width: number, height: number) => ScenePicture> = {
  ...Object.fromEntries(
    DOOR_EXAMPLES.flatMap((example) =>
      Object.entries(LOCALE_MESSAGES).map(([locale, messages]) => {
        const names = messages.examples[example.id];
        return [`${example.id} (${locale})`, (width: number, height: number) => exampleScene(example, { project: names.project, domains: example.domainKeys.map((key) => names[key]) }, width, height)];
      }),
    ),
  ),
  summary: (width, height) => summaryScene(SHOP, width, height),
  placeholder: (width, height) => placeholderScene(85, width, height),
  ...Object.fromEntries(Object.entries(ORGANIZATION_FOLDERS).map(([name, input]) => [name, (width: number, height: number) => organizationFolderScene(input, width, height)])),
  vacant: (width, height) => vacantScene(width, height),
  unreached: (width, height) => unreachedScene('Could not reach this folder', width, height),
  code: (width, height) => codeScene(width, height),
  organization: (width, height) => organizationScene(previewRows('organization', 'customer-organization'), NAMES, width, height),
  longName: (width, height) => organizationScene(previewRows('organization', 'customer-organization-claims-onboarding-2026'), NAMES, width, height),
  empty: (width, height) => emptyScene(previewRows('empty', 'my-ontology'), STARTER, width, height),
  wiki: (width, height) => emptyScene(previewRows('empty', 'my-ontology', 'wiki'), STARTER, width, height),
};

/** The pictures that build themselves mark by mark: the examples, the starters' previews and an organization folder. */
const STARTERS = new Set(['code', 'organization', 'longName', 'empty', 'wiki']);
const BUILT = Object.entries(SCENES).filter(([name]) => STARTERS.has(name) || name in ORGANIZATION_FOLDERS || DOOR_EXAMPLES.some((example) => name.startsWith(`${example.id} (`)));

/** The tokens the stage runs on: `--motion-fast` (one step) and `--motion-slow`; a mark rises over three steps or travels over five. */
const STEP_MS = 120;
const SLOW_MS = 360;
const RISE_STEPS = 3;
const TRAVEL_STEPS = 5;
/** A name fades in two steps after its mark unless the picture says otherwise, over three. */
const NAME_DELAY_STEPS = 2;
const NAME_FADE_STEPS = 3;
/** `--motion-ease-place` and `--motion-ease`. */
const EASE_PLACE = [0.34, 1.28, 0.64, 1] as const;
const EASE = [0.25, 0.1, 0.25, 1] as const;
/** The halo's radius over the hub's half width, at its rest size (the walk's halo; the reading light's swells no further). */
const HALO_REACH = 3;

/** `cubic-bezier(x1, y1, x2, y2)` at time share `t`, by bisection on x. */
function bezier([x1, y1, x2, y2]: readonly [number, number, number, number], t: number): number {
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 40; step += 1) {
    const mid = (low + high) / 2;
    if (at(x1, x2, mid) < t) low = mid;
    else high = mid;
  }
  return at(y1, y2, (low + high) / 2);
}

function nameShows(node: ScenePicture['nodes'][number]): number {
  return (node.labelAt ?? node.at + NAME_DELAY_STEPS) * STEP_MS;
}

/** Every mark on screen at `ms` as its box, mid-flight included; and the light, where it is crossing. */
function marksAt(picture: ScenePicture, ms: number): { id: string; box: SceneBox }[] {
  const out: { id: string; box: SceneBox }[] = [];
  for (const node of picture.nodes) {
    const start = node.at * STEP_MS;
    if (ms < start) continue;
    const duration = (node.travel ? TRAVEL_STEPS : RISE_STEPS) * STEP_MS;
    const progress = ms >= start + duration ? 1 : bezier(EASE_PLACE, (ms - start) / duration);
    const x = node.x + node.fromX * (1 - progress);
    const y = node.y + node.fromY * (1 - progress);
    const size = 0.4 + 0.6 * progress;
    out.push({ id: node.id, box: { left: x - node.halfWidth * size, right: x + node.halfWidth * size, top: y - node.halfHeight * size, bottom: y + node.halfHeight * size } });
  }
  if (picture.pathAt !== undefined) {
    const byId = new Map(picture.nodes.map((node) => [node.id, node]));
    const glow = LIGHT_GLOW_PX * picture.scale;
    for (let index = 1; index < picture.tour.length; index += 1) {
      const start = picture.pathAt * STEP_MS + (index - 1) * SLOW_MS;
      if (ms < start || ms > start + SLOW_MS) continue;
      const hop = segmentBetween(byId.get(picture.tour[index - 1])!, byId.get(picture.tour[index])!);
      const run = hop.length * bezier(EASE, (ms - start) / SLOW_MS);
      const radians = (hop.angleDeg * Math.PI) / 180;
      const x = hop.x + Math.cos(radians) * run;
      const y = hop.y + Math.sin(radians) * run;
      out.push({ id: 'light', box: { left: x - glow, right: x + glow, top: y - glow, bottom: y + glow } });
    }
  }
  return out;
}

function lastMoveMs(picture: ScenePicture): number {
  const marks = picture.nodes.map((node) => (node.at + (node.travel ? TRAVEL_STEPS : RISE_STEPS)) * STEP_MS);
  const names = picture.nodes.filter((node) => node.label).map((node) => nameShows(node) + NAME_FADE_STEPS * STEP_MS);
  const walk = picture.pathAt === undefined ? 0 : picture.pathAt * STEP_MS + picture.tour.length * SLOW_MS;
  return Math.max(picture.end * STEP_MS, ...marks, ...names, walk);
}

describe('the pictures that build themselves', () => {
  for (const [name, compose] of BUILT) {
    it(`${name} never moves a mark or the light under a name that is showing, sampled every 8 ms`, () => {
      // Hundreds of thousands of pairs are sampled per picture: collect the overlaps and assert once,
      // since one `expect` and its message per pair was nearly all of this file's time.
      const overlaps: string[] = [];
      // A job's dot overshoots into the empty padding before its own name, never onto its letters.
      const padding = name in ORGANIZATION_FOLDERS ? LABEL_PAD_PX : 0;
      for (const [width, height] of BOXES) {
        const picture = compose(width, height);
        const names = picture.nodes.flatMap((node) => {
          const box = labelBox(node);
          return box ? [{ label: node.label, shows: nameShows(node), box: { ...box, left: box.left + padding, right: box.right - padding } }] : [];
        });
        for (let ms = 0; ms <= lastMoveMs(picture); ms += 8) {
          const marks = marksAt(picture, ms);
          for (const shown of names.filter((entry) => ms >= entry.shows)) {
            for (const mark of marks) {
              if (boxesOverlap(mark.box, shown.box)) overlaps.push(`${mark.id} under ${shown.label} at ${ms} ms (${width} x ${height})`);
            }
          }
        }
      }
      expect(overlaps, 'a mark or the light under a name that is showing').toEqual([]);
    });

    it(`${name} walks no ringed light: a light only where its data defines an order, and no plate inside a glow`, () => {
      for (const [width, height] of BOXES) {
        const picture = compose(width, height);
        if (STARTERS.has(name) || name in ORGANIZATION_FOLDERS) expect(picture.tour, 'neither has an order to walk').toEqual([]);
        else if (picture.tour.length > 0) expect(picture.pathAt, 'an example walks the plain path').toBeDefined();
        const hub = picture.nodes.find((node) => node.hub);
        const glows = hub && picture.pathAt !== undefined && picture.tour[0] === hub.id;
        if (!glows) continue;
        const reach = hub.halfWidth * HALO_REACH;
        const halo = { left: hub.x - reach, right: hub.x + reach, top: hub.y - reach, bottom: hub.y + reach };
        const plated = namesOverRelations(picture);
        for (const node of picture.nodes) {
          const box = labelBox(node);
          if (box && boxesOverlap(box, halo)) expect(plated.has(node.id), `${node.label} sits on a plate inside the glow`).toBe(false);
        }
      }
    });
  }
});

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
    }
  }

  /* A walk names the same marks in every box and language, so one box shows it. */
  it('walks its light only along relations it draws, in every picture that has a walk', () => {
    const walks = Object.entries(SCENES).map(([name, compose]) => ({ name, ...compose(...BOXES[0]) })).filter(({ tour }) => tour.length > 1);
    expect(walks.map(({ name }) => name)).toEqual(expect.arrayContaining(['sales-pipeline (en)', 'fde-logistics (en)', 'summary']));
    for (const { name, edges, tour } of walks) {
      const drawn = new Set(edges.flatMap((edge) => [`${edge.from}>${edge.to}`, `${edge.to}>${edge.from}`]));
      for (const [index, to] of tour.entries()) if (index > 0) expect(drawn.has(`${tour[index - 1]}>${to}`), `${name}: ${tour[index - 1]}>${to}`).toBe(true);
    }
  });

  it('fills the box rather than sitting small in its middle', () => {
    for (const name of [...DOOR_EXAMPLES.map((example) => `${example.id} (ko)`), 'placeholder']) {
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
    // Every element lifts out of its file, with or without a lead drawn to it.
    expect(picture.nodes.filter((node) => node.shape === 'element' && node.travel)).toHaveLength(6);
  });

  for (const name of ['code', 'organization', 'longName', 'empty', 'wiki']) {
    for (const [width, height] of BOXES) {
      it(`${name}'s leads cross no concept or name but their own in a ${width} x ${height} box`, () => {
        const picture = SCENES[name](width, height);
        for (const lead of picture.leads) {
          const radians = (lead.angleDeg * Math.PI) / 180;
          for (const node of picture.nodes) {
            if (node.id === lead.node) continue;
            // Clear by a margin, so a lead never reads as touching a concept it passes.
            for (const box of [markBox(node), labelBox(node)].filter((candidate) => candidate !== null).map((candidate) => ({ left: candidate.left - 8, right: candidate.right + 8, top: candidate.top - 8, bottom: candidate.bottom + 8 }))) {
              expect(segmentCrossesBox(lead.x, lead.y, Math.cos(radians), Math.sin(radians), lead.length, box), `${lead.row} -> ${lead.node} over ${node.id}`).toBe(false);
            }
          }
        }
      });

      it(`${name}'s relations to a lifted concept wait until it has all but landed in a ${width} x ${height} box`, () => {
        const picture = SCENES[name](width, height);
        const byId = new Map(picture.nodes.map((node) => [node.id, node]));
        for (const edge of picture.edges) {
          for (const end of [byId.get(edge.from)!, byId.get(edge.to)!]) {
            if (end.travel) expect(edge.at, `${edge.from} -> ${edge.to}`).toBeGreaterThanOrEqual(end.at + 3);
          }
          expect(edge.at + 3).toBeLessThanOrEqual(picture.end);
        }
      });
    }
  }

  it('draws a dot round the hub for each concept the folder last counted, within a bound', () => {
    expect(placeholderScene(0, 928, 748).nodes).toHaveLength(1);
    expect(placeholderScene(4, 928, 748).nodes).toHaveLength(5);
    expect(placeholderScene(85, 928, 748).nodes).toHaveLength(86);
    expect(placeholderScene(5000, 928, 748).nodes).toHaveLength(160);
    expect(placeholderScene(null, 928, 748).nodes).toHaveLength(25);
  });

  it('turns two unread folders of one count into different spirals, each stable across draws', () => {
    const marks = (path: string) => placeholderScene(12, 928, 748, path).nodes.map((node) => [Math.round(node.x), Math.round(node.y)]);
    expect(marks('/Users/dana/shop')).toEqual(marks('/Users/dana/shop'));
    expect(marks('/Users/dana/shop')).not.toEqual(marks('/Users/dana/claims'));
  });

  it('blooms a large map by spiral band, a few animations per island, and a small one member by member', async () => {
    const large: WrittenNote[] = [{ slug: 'project', frontmatter: { kind: 'project' } }];
    [130, 96, 84, 70, 66, 58, 40, 34, 18].forEach((size, d) => {
      large.push({ slug: `domains/d${d}`, title: `Domain ${d}`, frontmatter: { kind: 'domain' } });
      for (let m = 0; m < size; m += 1) large.push({ slug: `capabilities/d${d}-${m}`, frontmatter: { kind: 'capability', domain: `domains/d${d}` } });
    });
    const scene = summaryScene(readVaultMapSummary(await mapSummaryOf(large))!, 928, 668);
    const islands = scene.islands!.islands;
    expect(islands.reduce((sum, island) => sum + island.members.length, 0)).toBeGreaterThan(80);
    for (const island of islands) {
      expect(island.bands!.length).toBeLessThanOrEqual(4);
      expect(island.bands!.flatMap((band) => band.members)).toEqual(island.members);
    }
    expect(islands.reduce((sum, island) => sum + island.bands!.length, 0)).toBeLessThanOrEqual(80);
    expect(summaryScene(SHOP, 928, 668).islands!.islands.every((island) => island.bands === null)).toBe(true);
  });

  it('draws a folder map with no concepts, one concept, no project, or only relations without failing', async () => {
    const summary = async (docs: WrittenNote[]) => readVaultMapSummary(await mapSummaryOf(docs))!;
    const empty = await summary([]);
    expect(summaryScene(empty, 536, 512).nodes).toEqual([]);
    expect(summaryScene(empty, 536, 512).tour).toEqual([]);
    expect(Number.isFinite(summaryScene(empty, 536, 512).end)).toBe(true);

    const single = summaryScene(await summary([{ slug: 'project', frontmatter: { kind: 'project' } }]), 536, 512);
    expect(single.nodes).toHaveLength(1);
    expect(single.tour).toEqual([]);

    const hubless = summaryScene(await summary([
      { slug: 'domains/a', frontmatter: { kind: 'domain', capabilities: ['capabilities/a1'] } },
      { slug: 'capabilities/a1', frontmatter: { kind: 'capability' } },
    ]), 536, 512);
    expect(hubless.nodes.some((node) => node.hub)).toBe(false);
    expect(hubless.islands!.islands.map((island) => island.members)).toEqual([['1']]);
    // No hub, no spokes: the light has no drawn relation to walk.
    expect(hubless.tour).toEqual([]);

    const relationsOnly = summaryScene({ ...SHOP, treeEdgeCount: 0 }, 536, 512);
    expect(relationsOnly.edges.every((edge) => edge.tier === 'main')).toBe(true);
    expect(relationsOnly.nodes).toHaveLength(SHOP.nodes.length);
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

  const labels = (picture: ScenePicture) => picture.nodes.map((node) => node.label).filter((label) => label !== null);
  const drawn = (name: string, width = 928, height = 748) => organizationFolderScene(ORGANIZATION_FOLDERS[name], width, height);

  it.each([1, 3, 12])('names each of %i taught jobs beside a dot of its own, joined to the folder', (jobs) => {
    const picture = organizationFolderScene(organizationFolder(jobs), 928, 748);
    expect(labels(picture)).toEqual(JOBS.slice(0, jobs));
    expect(picture.nodes.map((node) => node.shape)).toEqual(['project', ...Array(jobs).fill('job')]);
    expect(picture.edges.map((edge) => edge.to)).toEqual(picture.nodes.slice(1).map((node) => node.id));
    expect(organizationFolderWords(organizationFolder(jobs))).toEqual(JOBS.slice(0, jobs));
  });

  it('says how many jobs are left past eleven names when there are thirteen', () => {
    const picture = drawn('thirteenJobs');
    expect(labels(picture)).toEqual([...JOBS.slice(0, 11), 'and more']);
    expect(picture.nodes.at(-1)).toMatchObject({ shape: 'more' });
    expect(picture.edges).toHaveLength(12);
  });

  it('gathers the documents on one counted disc left of the folder, a dot each up to 200', () => {
    const dotsOf = (documentCount: number) => organizationFolderScene(organizationFolder(3, { documentCount }), 928, 748).nodes.find((node) => node.shape === 'documents')!;
    const disc = dotsOf(14);
    expect(disc).toMatchObject({ label: 'Organization documents', count: 14, dots: { filled: false } });
    expect(disc.x).toBeLessThan(drawn('jobsAndDocuments').nodes[0].x);
    expect(disc.dots!.path.match(/M/g)).toHaveLength(14);
    expect(dotsOf(900).dots!.path.match(/M/g)).toHaveLength(200);
    // Rings would touch on a small disc, so filled dots stand there.
    expect(organizationFolderScene(ORGANIZATION_FOLDERS.jobsAndDocuments, 536, 512).nodes[1].dots!.filled).toBe(true);
    expect(drawn('documentsAlone').nodes.map((node) => node.shape)).toEqual(['project', 'documents']);
  });

  it('says a folder without a job has none, counts jobs whose names are not read, and claims nothing of one never counted', () => {
    expect(drawn('noJob').nodes[1]).toMatchObject({ ghost: true, label: 'No job taught yet', note: 'Open the folder to teach the first one' });
    expect(drawn('noJob').edges.map((edge) => edge.tier)).toEqual(['ghost']);
    expect(labels(drawn('namesNotRead'))).toEqual(['3 taught jobs']);
    expect(organizationFolderWords(ORGANIZATION_FOLDERS.namesNotRead)).toEqual([]);
    expect(organizationFolderScene(organizationFolder(0, { jobCount: null, jobNames: null }), 928, 748).nodes).toHaveLength(1);
  });

  it('gives way with the disc first, then the lines, and holds a name to the box last', () => {
    const long = '택배가 늦어질 때 보내는 안내와 환불 절차 설명';
    const input = organizationFolder(1, { jobNames: [long], documentCount: 14 });
    const at = (width: number) => {
      const picture = organizationFolderScene(input, width, 512);
      const [hub, disc, job] = picture.nodes;
      return { disc: disc.halfWidth, line: job.x - hub.x - hub.halfWidth, job };
    };
    const roomy = at(928);
    const smallerDisc = at(810);
    const shorterLines = at(740);
    const cut = at(500);
    expect(smallerDisc.disc).toBeLessThan(roomy.disc);
    expect(smallerDisc.disc).toBeGreaterThan(40);
    expect(smallerDisc.job.labelRoom).toBeUndefined();
    expect(shorterLines.disc).toBe(40);
    expect(shorterLines.line).toBeLessThan(smallerDisc.line);
    expect(shorterLines.job.labelRoom).toBeUndefined();
    expect(cut.line).toBeCloseTo(80);
    expect(cut.job.label).toBe(long);
    expect(labelBox(cut.job)!.right).toBeLessThanOrEqual(500);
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
    const picture = emptyScene(previewRows('empty', 'my-ontology'), STARTER, 928, 748);
    expect(picture.rows.find((row) => row.id === 'capabilities/example-capability.md')!.text).toBe('example-capability.md');
    expect(picture.rows.some((row) => row.note)).toBe(true);
    expect(emptyScene(previewRows('empty', 'my-ontology'), STARTER, 536, 512).rows.every((row) => row.note === null)).toBe(true);
    const long = organizationScene(previewRows('organization', 'a'.repeat(60)), NAMES, 928, 748);
    expect(long.panel!.width).toBe(organizationScene(previewRows('organization', 'b'.repeat(90)), NAMES, 928, 748).panel!.width);
    expect(long.rows[0].text.endsWith('…/')).toBe(true);
  });

  it('leaves every place vacant for a folder that holds no starter concept', () => {
    const picture = emptyScene(previewRows('empty', 'notes', 'wiki'), STARTER, 928, 748);
    expect(picture.nodes.every((node) => node.ghost && node.label === null)).toBe(true);
    expect(picture.leads).toEqual([]);
  });

  it.each(['en', 'ko', 'ja', 'zh'])('names the starter in %s as the map of the folder it makes does', (locale) => {
    const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
    const shown = JSON.parse(read(`messages/${locale}/firstRun.json`)).preview.starterNames;
    const files = { project: 'project.md', domain: 'domains/example-domain.md', capability: 'capabilities/example-capability.md', element: 'elements/example-element.md' };
    for (const [concept, file] of Object.entries(files)) {
      const frontmatter = read(`templates/starter-vault/${locale === 'ko' ? 'ko' : 'en'}/${file}`);
      const named = frontmatter.match(new RegExp(`^display_${locale}: (.+)$`, 'm')) ?? frontmatter.match(/^title: (.+)$/m);
      expect(shown[concept], file).toBe(named![1]);
    }
  });
});
