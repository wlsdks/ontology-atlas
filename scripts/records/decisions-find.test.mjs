import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { citedBy, findRecord, formatRecord, overturnedBy, parseLedger, priorTargets, resolveRef, searchRecords } from './decisions-find.mjs';

/**
 * The fixture mirrors the two shapes the real ledger carries: numbered English
 * records with `**Decision**` / `**Falsifier**` labels, and unnumbered Korean
 * records with the Korean falsifier label. Retrieval that only understood one of them would
 * silently hide half the ledger, which is the failure this file guards.
 */
const LEDGER = `# Decisions

## 이 원장의 계약 (읽지 않으면 존재 이유가 없다)

Preamble that is not a record.

## 2026-08-16 (2) — Inside the vault auto-allow, outside ask

**Decision**: a tool call whose path is inside the vault is auto-allowed. Title strings are never a gate.

**반증 조건**: an unasked write inside the vault that a person would have refused.

## 2026-08-24 (111) — Codex leaves in-app chat until MCP writes have a gate

**Prior decisions**: 2026-08-16 (2) treated session mode as a gate. This record overturns only that claim.

**Observed falsifier**: an installed-app probe wrote a relation with no permission card.

**Decision (accountable: owner)**: remove codex-acp from the guarded table. Do not call a session mode a write gate.

**Dissent and falsifier**: if a Codex build ships a write gate, restore the row.

## 2026-09-01 — Inside-the-vault auto-allow narrows to read-only tool kinds

**Prior decision**: 2026-08-16 (2) §3 said inside the vault auto-allow, outside ask. Decisions (111) and (113) later set the standard this record applies.

**Decision**: a non-Atlas tool is auto-allowed only when its path is inside the vault AND its kind is read-only.

**Falsifier**: two weeks of real sessions in which the permission card fires for a read the person would have allowed.

## 2026-07-27 — 웹과 앱은 같은 화면을 약속하지 않는다

**결정**: 웹은 관문이고 앱이 볼트의 집이다. 화면이 같다고 약속하지 않는다.

**반증 조건**: 설치한 앱에서만 되는 능력이 웹 사용자에게 필요해지면 이 결정을 뒤집는다.
`;

describe('decision ledger retrieval', () => {
  const records = parseLedger(LEDGER);

  it('splits the ledger into dated records and drops the preamble', () => {
    assert.deepEqual(
      records.map((r) => [r.line, r.date, r.number]),
      [
        [7, '2026-08-16', 2],
        [13, '2026-08-24', 111],
        [23, '2026-09-01', null],
        [31, '2026-07-27', null],
      ],
    );
  });

  /**
   * A CRLF checkout made `HEADING`'s `(.+)$` unmatchable (`\r` is a regex line
   * terminator), so the whole ledger parsed as zero records. Found on v1.2.2's Windows
   * job; this file's own "hundreds of records" floor is what caught it rather than a
   * silent pass, which is why that floor stays.
   */
  it('splits the same ledger on a CRLF checkout', () => {
    const crlf = parseLedger(LEDGER.replace(/\n/g, '\r\n'));
    assert.equal(crlf.length, records.length);
    assert.deepEqual(crlf.map((r) => [r.date, r.number, r.title]), records.map((r) => [r.date, r.number, r.title]));
    assert.deepEqual(crlf.map((r) => r.fields), records.map((r) => r.fields));
  });

  it('reads decision and falsifier fields under English and Korean labels alike', () => {
    assert.match(records[0].fields.decision, /^a tool call whose path/);
    assert.match(records[0].fields.falsifier, /^an unasked write/);
    assert.match(records[1].fields.decision, /^remove codex-acp/);
    assert.match(records[1].fields.falsifier, /^an installed-app probe/, 'the first falsifier-shaped label wins');
    assert.match(records[1].fields.dissent, /^if a Codex build/);
    assert.match(records[3].fields.decision, /^웹은 관문이고/);
    assert.match(records[3].fields.falsifier, /^설치한 앱에서만/);
  });

  it('extracts the records a record cites, by date-and-number or bare number', () => {
    assert.deepEqual(records[1].refs, [{ date: '2026-08-16', number: 2 }]);
    assert.deepEqual(records[2].refs, [
      { date: '2026-08-16', number: 2 },
      { number: 111 },
      { number: 113 },
    ]);
  });

  it('answers who cites a record later, the cheapest sign it may be overturned', () => {
    const later = citedBy(records, records[0]).map((r) => r.line);
    assert.deepEqual(later, [13, 23]);
    assert.deepEqual(citedBy(records, records[1]).map((r) => r.line), [23]);
  });

  it('ranks a record matching every term above one matching a single term many times', () => {
    const hits = searchRecords(records, ['auto-allow', 'read-only']);
    assert.equal(hits[0].line, 23);
    assert.equal(hits[1].line, 7);
    assert.equal(hits.length, 2, 'the Codex record mentions neither term');
  });

  it('honours --since and returns nothing rather than something for an unmatched query', () => {
    assert.deepEqual(searchRecords(records, ['auto-allow'], { since: '2026-09-01' }).map((r) => r.line), [23]);
    assert.deepEqual(searchRecords(records, ['nonexistent-surface']), []);
  });

  it('finds one record by number, by date, or by both', () => {
    assert.equal(findRecord(records, '111').line, 13);
    assert.equal(findRecord(records, '2026-09-01').line, 23);
    assert.equal(findRecord(records, '2026-08-16 (2)').line, 7);
    assert.equal(findRecord(records, '2026-08-16 (3)'), null);
  });

  it('prints a record as a clickable line, its decision, its falsifier, and who cites it', () => {
    const text = formatRecord(records[0], records);
    assert.match(text, /^docs\/DECISIONS\.md:7  2026-08-16 \(2\)  Inside the vault auto-allow, outside ask$/m);
    assert.match(text, /^  decision:  a tool call whose path is inside the vault is auto-allowed\.$/m);
    assert.match(text, /^  falsifier: an unasked write inside the vault that a person would have refused\.$/m);
    assert.match(text, /cited by:  2026-08-24 \(111\), 2026-09-01 — read these/);
  });

  it('resolves a bare number to the nearest earlier record when numbers repeat', () => {
    const repeated = parseLedger(
      `## 2026-08-01 (5) — first five\n\n**Decision**: a.\n\n## 2026-08-10 (5) — second five\n\n**Decision**: b.\n\n## 2026-08-20 — cites five\n\n**Decision**: applies (5).\n`,
    );
    assert.equal(resolveRef(repeated, { number: 5 }, repeated[2]).line, 5, 'the 08-10 record, not the 08-01 one');
    assert.deepEqual(citedBy(repeated, repeated[0]), []);
    assert.deepEqual(citedBy(repeated, repeated[1]).map((r) => r.line), [9]);
  });

  it('parses the real ledger: hundreds of records, most with a decision and a falsifier', () => {
    const real = parseLedger(readFileSync('docs/DECISIONS.md', 'utf8'));
    assert.ok(real.length > 400, `expected hundreds of records, parsed ${real.length}`);
    // Decision numbers repeat in this ledger (record 96 says so); the finder
    // must cope, which the test above pins, rather than assume uniqueness.
    const withDecision = real.filter((r) => r.fields.decision).length;
    const withFalsifier = real.filter((r) => r.fields.falsifier).length;
    // The margin catches a label census the parser stopped understanding, not a handful of records
    // written without one.
    assert.ok(withDecision / real.length > 0.8, `only ${withDecision}/${real.length} records expose a decision label`);
    assert.ok(withFalsifier / real.length > 0.7, `only ${withFalsifier}/${real.length} records expose a falsifier label`);
  });
});

/**
 * Records written as fragments cite each other by id, not by ledger number, so
 * `citedBy` never warned about them: an agent read an overturned record as
 * standing. The fixture copies the shape of a real pair (Unknowns folded into
 * Review), including the two traps: a reason clause naming a third record that
 * stays standing, and a narrowing beside an overturn in one Prior field.
 */
const FRAGMENTS = `## 2026-12-04 — Unknowns is a rail destination

**Decision**: \`/unknowns/\` is on the rail.

## 2026-12-14 — Changes opens on what to recheck

**Prior**: Narrows 4ee43750: Changes keeps \`/changes\`.

**Decision**: Changes lists what to recheck.

## 2026-12-14 — The rail groups read and work

**Decision**: the rail reads first.

## 2026-12-19 — Review holds what an agent's work left

**Prior**: overturns 5b7d268c's standalone Unknowns destination and its "fold into the Documents view" clause, folding it into Review instead because 11505f44 already gathered what to look at again there; narrows aa85e40e's grouping. Keeps 2026-08-16 (2). Applies 2026-12-14 (\`decisions/2026-12-14-rail-11505f44-d4b1-4ec4-9c19-c22cd1567629.md\`).

**Decision**: Unknowns becomes a tab of Review.

## 2026-12-20 — A later record names the older one in full

**Prior**: 2026-12-04 \`5b7d268c-2cbb-485d-bdd9-2fff5b59f5b9\` is superseded for the rail order.

**Decision**: nothing else.
`;

describe('records a later Prior field overturns or narrows', () => {
  const records = parseLedger(FRAGMENTS);
  const ids = ['5b7d268c-2cbb-485d-bdd9-2fff5b59f5b9', '11505f44-d4b1-4ec4-9c19-c22cd1567629', 'aa85e40e-0000-4000-8000-000000000000', '25afd00f-0000-4000-8000-000000000000', '7c0ffee0-0000-4000-8000-000000000000'];
  records.forEach((record, i) => Object.assign(record, { id: ids[i] }));
  const [unknowns, changes, rail, review, later] = records;
  const relations = (target) => overturnedBy(records, target).map(({ by, relation }) => [relation, by.id.slice(0, 8)]);

  it('reads which record each relation verb governs, and stops at a reason or a standing verb', () => {
    assert.deepEqual(
      priorTargets(review.fields.prior).map((t) => [t.relation, t.key]),
      [['overturned', '5b7d268c'], ['narrowed', 'aa85e40e']],
    );
  });

  it('derives overturned, narrowed and passive superseded links by id prefix or full UUID', () => {
    assert.deepEqual(relations(unknowns), [['overturned', '25afd00f'], ['superseded', '7c0ffee0']]);
    assert.deepEqual(relations(rail), [['narrowed', '25afd00f']]);
    assert.deepEqual(relations(changes), [], 'a reason clause and an applied record leave it standing');
    assert.deepEqual(relations(later), []);
  });

  it('prints the warning beside an unnumbered record', () => {
    assert.match(formatRecord(unknowns, records), /^  overturned by: 25afd00f \(2026-12-19\) — read it before citing this as standing$/m);
    assert.match(formatRecord(rail, records), /^  narrowed by:   25afd00f \(2026-12-19\)/m);
    assert.doesNotMatch(formatRecord(changes, records), /by:/);
  });

  it('keeps the warning on a search hit, which is a copy of the record', () => {
    const [hit] = searchRecords(records, ['rail destination']);
    assert.match(formatRecord(hit, records), /overturned by: 25afd00f/);
  });
});
