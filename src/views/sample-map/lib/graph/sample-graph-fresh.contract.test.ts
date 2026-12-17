import { expect, it } from 'vitest';

import { SAMPLE_GRAPH_COMMAND, SAMPLE_GRAPH_LOCALES, staleSampleGraphs } from '../../../../../scripts/web/sample-graph/write-sample-graph.mjs';
import { SAMPLE_LAYOUT_FRAMES } from '../layout/sample-layout-frames';

/**
 * `/sample` draws a graph Rust read from `samples/storefront` ahead of time, so every locale's file
 * must have been written from the notes as they are. Reads files only; no program runs.
 */
it("every /sample graph file was written from today's notes", () => {
  expect([...SAMPLE_GRAPH_LOCALES]).toEqual(Object.keys(SAMPLE_LAYOUT_FRAMES));
  expect(staleSampleGraphs(), `run \`${SAMPLE_GRAPH_COMMAND}\`, then \`pnpm sample:layout\`, and commit the files they write`).toEqual([]);
});
