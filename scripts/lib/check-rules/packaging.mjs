/** Package manifests and release contracts. */

export const rules = [
  {
    order: 1290,
    command: 'pnpm test:mcp:package',
    reason: 'package or release contract changed',
    matches: [
      /^package\.json$/,
      /^pnpm-lock\.yaml$/,
      /^mcp\/package\.json$/,
      /^\.github\/workflows\/(?:release-macos|build-release-files(?:-macos)?)\.yml$/,
      /^\.github\/PULL_REQUEST_TEMPLATE\.md$/,
      /^scripts\/packaging\/check-package-contracts\.(?:mjs|test\.mjs)$/,
    ],
  },
];

export const escalations = [
  {
    order: 10,
    command: 'pnpm package:check',
    reason: 'package manifests, docs contracts, or release scripts changed',
    matches: [
      /^package\.json$/,
      /^pnpm-lock\.yaml$/,
      /^mcp\/package\.json$/,
      /^\.github\/workflows\/(?:release-macos|build-release-files(?:-macos)?)\.yml$/,
      /^\.github\/PULL_REQUEST_TEMPLATE\.md$/,
      /^scripts\/packaging\/check-package-contracts\.(?:mjs|test\.mjs)$/,
    ],
  },
  {
    command: 'pnpm exec node --test scripts/worktrees/seed-rust-crates.test.mjs',
    reason: 'the hook runs the seeding script through a shell, which no import shows',
    matches: [/^\.githooks\/post-checkout$/],
  },
  {
    command: 'pnpm exec node --test scripts/brand/build-brand-raster.test.mjs',
    reason: 'the brand images are drawn from this page',
    matches: [/^scripts\/brand\/brand-raster-page\.html$/],
  },
];
