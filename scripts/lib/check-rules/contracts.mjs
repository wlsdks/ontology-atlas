/** The architecture profile, and every contract test for every change. */

export const rules = [
  {
    order: 410,
    command: 'pnpm test:architecture',
    reason: 'an architecture profile the MCP architecture brief reads changed',
    matches: [/^docs\/ontology\/architecture\//],
  },
  {
    order: 440,
    command: 'pnpm test:contracts',
    /*
     * Never a list of paths or of files: a contract that reads the tree from disk judges changes no
     * pattern names. The whole suite takes about 25 s on an 18-core Mac (2026-12-19).
     */
    reason: 'every change runs every contract test',
    matches: [/./],
  },
];
