/** Immutable records and ledgers: decisions, changelog, and the development-checks reference. */

export const rules = [
  {
    order: 150,
    command: 'pnpm test:records',
    reason: 'immutable record composition or writers changed',
    matches: [/^scripts\/(?:lib\/records\/(?:record-ledgers|po-pilot-records|experiment-posts)|records\/(?:new-record|list-experiments|experiment-env|publish-check))(?:\.test)?\.mjs$/, /^docs\/records\//],
  },
  {
    order: 540,
    // The finder is the only retrieval the ledger has; its parser is pinned
    // against the live label census, so its own edits re-run that pin.
    command: 'pnpm test:decisions',
    reason: 'the decision-ledger finder, its record template, or the gate that applies them changed',
    matches: [
      /^scripts\/records\/decisions-find(?:\.test)?\.mjs$/,
      /^scripts\/lib\/records\/decision-record-template(?:\.test)?\.mjs$/,
      /^scripts\/records\/check-decision-record(?:\.test)?\.mjs$/,
    ],
  },
  {
    order: 545,
    command: 'pnpm experiments:list',
    reason: 'an experiment post was added or appended; its frontmatter must stay readable as metrics',
    matches: [/^docs\/experiments\/\d{4}-\d{2}-\d{2}-[^/]+\.md$/],
  },
  {
    order: 550,
    command: 'pnpm changelog:check',
    reason: 'a changelog entry was added or edited; it must fit the entry template',
    matches: [/^docs\/CHANGELOG\.md$/, /^docs\/records\/(?:changes|releases)\//],
  },
  {
    order: 560,
    command: 'pnpm dev-checks:check',
    reason: 'the development-checks reference or its command table changed; the table stays in command order and every pnpm name is a real script',
    matches: [/^docs\/DEVELOPMENT-CHECKS\.md$/],
  },
  {
    order: 570,
    command: 'pnpm test:dev-checks',
    reason: 'the command-registry gate changed',
    matches: [/^scripts\/lib\/records\/dev-checks-template(?:\.test)?\.mjs$/, /^scripts\/records\/check-dev-checks\.mjs$/],
  },
  {
    order: 580,
    command: 'pnpm test:changelog',
    reason: 'the changelog entry template or its gate changed',
    matches: [/^scripts\/lib\/records\/changelog-entry-template(?:\.test)?\.mjs$/, /^scripts\/records\/check-changelog\.mjs$/],
  },
  {
    order: 1040,
    command: 'pnpm decisions:check',
    reason: 'a route or design-spec surface moved, a record was appended, or an experiment post changed: the ledger must move with the surface, a new record must fit the template, and a committed post only gains a Follow-up line',
    matches: [/^src\/app\/routes\/(?:[^/-][^/]*\/)*[^/-][^/]*(?<!\.test)\.tsx$/, /^docs\/DECISIONS\.md$/, /^docs\/experiments\/\d{4}-\d{2}-\d{2}-[^/]+\.md$/],
  },
];
