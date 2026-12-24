import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { SummaryCollector } from '@/tests/fixtures/sent-log-reader.v2.17.13';

/** The list of release 2.17.13: the last five lines it takes for a request. */
function listed(log: string, limit = 5) {
  const collector = new SummaryCollector(limit);
  collector.push(log);
  const { total, entries } = collector.finish();
  return { total, rows: entries.map((entry) => `${entry.host ?? entry.provider} ${entry.purpose} ${entry.outcome}`) };
}

const lines = readFileSync('tests/fixtures/llm-audit-log.sample.jsonl', 'utf8').trimEnd().split('\n');
const isEnd = (line: string) => 'closes' in JSON.parse(line);

// Its reader takes a line for a request only when `provider` is a string, so the `host` of an end gives it no row.
describe('the sent log this build writes, read by release 2.17.13', () => {
  it('counts and shows every request once, without its outcome, and none is hidden', () => {
    const { total, rows } = listed(`${lines.join('\n')}\n`, 50);
    expect(total).toBe(11);
    expect(rows).toHaveLength(11);
    expect(rows.filter((row) => row.endsWith(' unknown'))).toEqual([
      'api.anthropic.com verify unknown',
      '127.0.0.1:11434 embed-query unknown',
      'api.anthropic.com verify unknown',
      'api.anthropic.com agent unknown',
    ]);
  });

  it('gives an end no row and no place among the five', () => {
    const ends = lines.filter(isEnd);
    expect(ends).toHaveLength(3);
    const requests = lines.filter((line) => !isEnd(line));
    const log = [...requests, ...ends, ...ends].join('\n');
    expect(listed(log)).toEqual(listed(requests.join('\n')));
  });
});
