import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';

import { FAKE_ORGANIZATION_ROOT, FAKE_SOURCE_ROOT, FAKE_VAULT_ROOT, MTIME, REPO, VAULT_DIR, sha256 } from './capture-context.mjs';
import { listDirectory, readText, realPath } from './fake-filesystem.mjs';
import { DOOR_MEASURES, matchPanelParts, organizationMapChanges, pathMiddle, planDoorPieces } from './door-states.mjs';
import { strayChanges } from './door-pieces.mjs';
import { checkMark, holdsPoint, organizationAnswers, organizationFolder } from './organization-folder.mjs';
import { vaultTextFrames } from './native-bridge.mjs';
import { changeEntry, relativeTime } from './repo-history.mjs';
import { PAGES, wikiPage } from './sample-library.mjs';

describe('fake roots', () => {
  it('maps the fake vault root to docs/ontology and the fake source root to the repository', () => {
    assert.equal(realPath(FAKE_VAULT_ROOT, '/capabilities/').full, path.join(VAULT_DIR, 'capabilities'));
    assert.equal(realPath(FAKE_SOURCE_ROOT, 'AGENTS.md').full, path.join(REPO, 'AGENTS.md'));
  });

  it('refuses an unknown root and a path that climbs out of the repository', () => {
    assert.throws(() => realPath('/home/someone', 'x'), /unknown root/);
    assert.throws(() => realPath(FAKE_SOURCE_ROOT, '../../outside'), /outside the repository/);
    assert.throws(() => realPath(FAKE_SOURCE_ROOT, `../${path.basename(REPO)}-sibling/x`), /outside the repository/);
  });

  it('lists overlay files as entries of the vault root, with their folder as a directory', () => {
    const overlay = new Map([['wiki/page.md', 'text'], ['loose.md', 'text']]);
    const entries = new Map(listDirectory(FAKE_VAULT_ROOT, '', overlay).map(({ name, kind }) => [name, kind]));
    assert.equal(entries.get('wiki'), 'directory');
    assert.equal(entries.get('loose.md'), 'file');
    assert.deepEqual(listDirectory(FAKE_VAULT_ROOT, 'wiki', overlay), [{ name: 'page.md', kind: 'file' }]);
  });

  it('hides build and dependency folders of the checkout, and fails on a missing directory', () => {
    const names = listDirectory(FAKE_SOURCE_ROOT, '', new Map()).map(({ name }) => name);
    assert.equal(names.includes('node_modules'), false);
    assert.equal(names.includes('.git'), false);
    assert.equal(names.includes('package.json'), true);
    assert.throws(() => listDirectory(FAKE_SOURCE_ROOT, 'no-such-folder', new Map()), /missing directory/);
  });
});

describe('git history shaping', () => {
  it('maps git status codes and derives kind and slug from the vault path', () => {
    assert.deepEqual(changeEntry('docs/ontology/domains/a.md', 'A', null), {
      path: 'domains/a.md',
      status: 'added',
      kind: 'domain',
      slug: 'domains/a',
      renamedFrom: null,
    });
    assert.equal(changeEntry('docs/ontology/ontology-atlas.md', 'M', null).kind, 'project');
    assert.equal(changeEntry('docs/ontology/loose.md', 'D', null).kind, null);
    assert.equal(changeEntry('docs/ontology/x/y.md', 'T', null).status, 'modified');
  });

  it('keeps the old vault path of a rename', () => {
    const entry = changeEntry('docs/ontology/domains/b.md', 'R100', 'docs/ontology/capabilities/b.md');
    assert.equal(entry.status, 'renamed');
    assert.equal(entry.renamedFrom, 'capabilities/b.md');
  });

  it('words ages against the fixed picture day, in days then weeks', () => {
    assert.equal(relativeTime('2026-09-24T08:00:00Z'), 'today');
    assert.equal(relativeTime('2026-09-23T09:00:00Z'), 'yesterday');
    assert.equal(relativeTime('2026-09-21T09:00:00Z'), '3 days ago');
    assert.equal(relativeTime('2026-09-17T09:00:00Z'), '1 week ago');
    assert.equal(relativeTime('2026-09-03T09:00:00Z'), '3 weeks ago');
  });
});

describe('vault text frames', () => {
  const readU32 = (buffer, offset) => buffer.readUInt32LE(offset);

  it('lays out a count, then per file a flag, its path and either a stamped text or an error', () => {
    const frames = vaultTextFrames([
      { relativePath: 'a.md', text: 'hi', error: null },
      { relativePath: 'b.md', text: null, error: 'boom' },
    ]);
    assert.equal(readU32(frames, 0), 2);
    let offset = 4;
    assert.equal(frames[offset], 0);
    offset += 1;
    assert.equal(readU32(frames, offset), 4);
    assert.equal(frames.subarray(offset + 4, offset + 8).toString('utf8'), 'a.md');
    offset += 8;
    assert.equal(frames.readDoubleLE(offset), MTIME);
    offset += 8;
    assert.equal(readU32(frames, offset), 2);
    assert.equal(frames.subarray(offset + 4, offset + 6).toString('utf8'), 'hi');
    offset += 6;
    assert.equal(frames[offset], 1);
    offset += 1;
    assert.equal(frames.subarray(offset + 4, offset + 8).toString('utf8'), 'b.md');
    offset += 8;
    assert.equal(frames.subarray(offset + 4, offset + 8).toString('utf8'), 'boom');
    assert.equal(offset + 8, frames.length);
  });
});

describe('compiled sample pages', () => {
  it('records each cited source hash, and zeros for the page the shelf shows as drifted', () => {
    const fresh = wikiPage(PAGES.find((page) => !page.stale), 'en');
    const stale = wikiPage(PAGES.find((page) => page.stale), 'en');
    assert.match(fresh, /\.md: [0-9a-f]{64}|\.txt: [0-9a-f]{64}|\.csv: [0-9a-f]{64}/);
    assert.doesNotMatch(fresh, /: 0{64}/);
    assert.match(stale, /: 0{64}/);
    assert.equal(sha256('x').length, 64);
  });

  it('puts a line that cites no source in the summary, not in the facts', () => {
    const page = wikiPage(PAGES.find((candidate) => candidate.slug === 'release-overview'), 'en');
    const [, summary, facts] = page.split(/^## (?:Summary|Facts)$/m);
    assert.match(summary, /\[\[capabilities\/ontology-map\]\]/);
    assert.doesNotMatch(facts, /capabilities\/ontology-map/);
  });

  it('titles the Korean set from its fixture', () => {
    assert.match(wikiPage(PAGES[0], 'ko'), /^title: 릴리스 개요$/m);
    assert.match(wikiPage(PAGES[0], 'en'), /^title: Release overview$/m);
  });
});

describe('the FDE door picture', () => {
  const crop = { x: 470, y: 0, width: 630, height: 489 };

  it('refuses a crop that leaves the open document outside, or at its very edge', () => {
    assert.equal(holdsPoint(crop, { x: 600, y: 300 }, 24), true);
    assert.equal(holdsPoint(crop, { x: 430, y: 300 }, 24), false);
    assert.equal(holdsPoint(crop, { x: 600, y: 480 }, 24), false);
    assert.equal(holdsPoint(crop, { x: 480, y: 300 }, 24), false);
  });

  it('fails a shot whose mark was not found or sits outside the crop, before the shutter', () => {
    assert.throws(() => checkMark('door-organization', crop, null, 24), /not found/);
    assert.throws(() => checkMark('door-organization', crop, { x: 430, y: 300 }, 24), /outside the crop/);
    assert.doesNotThrow(() => checkMark('door-organization', crop, { x: 600, y: 300 }, 24));
  });

  it('opens an organization folder held only in memory, never a path on disk', () => {
    const folder = organizationFolder();
    assert.deepEqual(listDirectory(FAKE_ORGANIZATION_ROOT, '', folder), [{ name: 'organization', kind: 'directory' }]);
    assert.match(readText(FAKE_ORGANIZATION_ROOT, 'organization/roles/claims-team-lead.md', folder), /^type: role$/m);
    assert.throws(() => readText(FAKE_ORGANIZATION_ROOT, 'AGENTS.md', folder), /missing/);
  });

  it('draws the crate fixture that holds Refund threshold, its accounts differing on who decides', () => {
    const answers = organizationAnswers();
    const map = answers.organization_map({ held: [] });
    assert.ok(map.documents.some((document) => document.slug === 'organization/decisions/refund-threshold'));
    const differs = answers.organization_overview().accountsDiffer;
    assert.ok(differs.some((row) => row.slug === 'organization/decisions/refund-threshold'));
  });
});

const REFUND_THRESHOLD = 'organization/decisions/refund-threshold';
const MEETING_NOTE = 'sources/2026-11-12-finance-meeting.md';

describe('the doors\' before states', () => {
  it('reads Refund threshold as before the meeting note: one account of who decides, no line to the finance lead', () => {
    const before = organizationAnswers({ unread: { slug: REFUND_THRESHOLD, source: MEETING_NOTE } });
    const document = before.organization_overview().documents.find((candidate) => candidate.slug === REFUND_THRESHOLD);
    const decidedBy = document.relations.find((relation) => relation.says === 'decided_by');
    assert.deepEqual(decidedBy.answers.map((answer) => answer.answer), ['Claims team lead']);
    assert.ok(!JSON.stringify(document).includes(MEETING_NOTE));
    assert.ok(!before.organization_overview().accountsDiffer.some((row) => row.slug === REFUND_THRESHOLD));
    const after = organizationAnswers();
    const changes = organizationMapChanges(before.organization_map({}).links, after.organization_map({}).links, REFUND_THRESHOLD);
    assert.deepEqual(changes.added, [{ from: REFUND_THRESHOLD, to: 'organization/roles/finance-lead' }]);
    assert.deepEqual(changes.differs.map((link) => link.to).sort(), ['organization/roles/claims-team-lead', 'organization/roles/finance-lead']);
  });

  it('refuses a source the document never cites, so a renamed fixture cannot shoot two equal states', () => {
    assert.throws(() => organizationAnswers({ unread: { slug: REFUND_THRESHOLD, source: 'sources/none.md' } }), /says nothing/);
  });
});

describe('planning a door\'s pieces from DOM rects', () => {
  const clip = { x: 100, y: 0, width: 630, height: 489 };
  const rect = (x, y, w, h) => ({ x, y, w, h });
  const part = (selector, key, r) => ({ selector, key, rect: r });
  const [label, answer, source] = DOOR_MEASURES.fde.items;
  const panel = rect(330, 16, 384, 728);
  const map = { kind: 'organization', links: [], labels: [], documents: [], titles: [] };
  const before = {
    panel,
    figures: [],
    map,
    items: [
      part(label, 'Who decides', rect(347, 119, 112, 28)),
      part(answer, 'Claims team lead', rect(471, 119, 226, 28)),
      part(label, 'Applies when1 earlier', rect(347, 151, 112, 42)),
      part(source, 'Nov 20', rect(347, 269, 350, 36)),
      part(source, 'Manual', rect(347, 317, 350, 36)),
    ],
  };
  const after = {
    panel,
    figures: [{ selector: DOOR_MEASURES.fde.figures[0], rect: rect(347, 142, 12, 12) }],
    map,
    items: [
      part(label, 'Who decidesAccounts differ', rect(347, 119, 112, 56)),
      part(answer, 'Claims team lead', rect(471, 119, 226, 28)),
      part(answer, 'Finance lead', rect(471, 147, 226, 28)),
      part(label, 'Applies when2 earlier', rect(347, 179, 112, 42)),
      part(source, 'Nov 20', rect(347, 297, 350, 36)),
      part(source, 'Nov 12', rect(347, 345, 350, 36)),
      part(source, 'Manual', rect(347, 393, 350, 36)),
    ],
  };

  it('tells moved parts from new rows and from words changed in place', () => {
    const { anchors, swaps, inserts } = matchPanelParts(before.items, after.items);
    assert.equal(anchors.length, 3);
    assert.deepEqual(inserts.map((insert) => insert.y), [147, 345]);
    assert.deepEqual(swaps.map((swap) => swap.after.y - swap.before.y), [0, 28]);
  });

  it('cuts the panel into new rows and bands that slide by the room each row opens, in crop pixels', () => {
    const plan = planDoorPieces({ door: 'fde', before, after, clip });
    const of = (kind) => plan.pieces.filter((piece) => piece.kind === kind);
    assert.deepEqual(of('insert').map((piece) => [piece.at.x, piece.at.y, piece.at.h]), [[230, 147, 28], [230, 345, 48]]);
    assert.deepEqual(of('band').map((piece) => [piece.src.y, piece.at.y, piece.move]), [[147, 175, 28], [317, 393, 76]]);
    assert.equal(of('band').at(-1).src.y + of('band').at(-1).src.h, 489, 'the last band reaches the crop\'s bottom');
    assert.deepEqual(plan.plate, { x: 232, y: 147, w: 380, h: 342 });
    assert.deepEqual(of('figure').map((piece) => [piece.at.x, piece.scale]), [[247, 'mark']]);
  });

  it('refuses a panel part that leaves, which a door cannot play', () => {
    assert.throws(() => matchPanelParts(before.items, after.items.slice(0, 2)), /left the picture/);
  });

  it('sets a ≠ mark at its line\'s middle sample', () => {
    assert.deepEqual(pathMiddle([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]), { x: 2, y: 2 });
  });
});

describe('checking two shots against a plan', () => {
  it('counts only the changed pixels outside every piece', () => {
    const width = 4;
    const height = 1;
    const before = Buffer.alloc(width * height * 4);
    const after = Buffer.from(before);
    after[0] = 255;
    after[3 * 4] = 255;
    const { count, box } = strayChanges(before, after, width, height, [{ left: 0, top: 0, right: 2, bottom: 1 }]);
    assert.equal(count, 1);
    assert.deepEqual(box, { left: 3, top: 0, right: 4, bottom: 1 });
  });
});
