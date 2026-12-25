/** Design gates: tokens, the design-system document, the ontology design surface, and design proof routing. */
import { fileURLToPath } from 'node:url';

import { appSource, areaCrates } from '../area-crates.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

const UI_AUDIT_PATHS = [
  /^scripts\/design\/ui-(?:audit|look)(?:\.test)?\.mjs$/,
  /^scripts\/design\/look\/[^/]+\.mjs$/,
  /^scripts\/lib\/design\/ui-audit-(?:probe|checks)\.mjs$/,
];

const UI_COUNT_PATH = /^scripts\/design\/ui-count(?:\.test)?\.mjs$/;
const UI_VALUES_PATH = /^scripts\/design\/ui-values(?:\.test)?\.mjs$/;

export const rules = [
  {
    order: 90,
    command: 'pnpm check:tokens',
    reason: 'styles or ramp registries changed — the raw-color and token gates apply',
    matches: [/^app\/(?:globals|styles\/[^/]+)\.css$/, /^src\/.+\.css$/, /^src\/shared\/lib\/cn\.ts$/],
  },
  {
    order: 100,
    command: 'pnpm design:toc:check',
    reason: 'the design system document changed and its table of contents is generated',
    matches: [/^docs\/DESIGN-SYSTEM\.md$/],
  },
  {
    order: 105,
    command: 'pnpm test:design:tokens',
    reason: 'the token printer or its tests changed',
    matches: [/^scripts\/design\/design-tokens(?:\.test)?\.mjs$/],
  },
  {
    order: 107,
    command: 'pnpm test:persona:ask',
    reason: 'the persona panel, its cards or its runner changed',
    matches: [/^scripts\/design\/persona-ask(?:\.test)?\.mjs$/, /^docs\/design\/persona-panel\.md$/],
  },
  {
    order: 108,
    command: 'pnpm test:walk',
    reason: 'the hidden walk app is built from edits that must fit this source and close every way to the screen',
    matches: [/^scripts\/walk\//, appSource(areaCrates(ROOT)), /^src-tauri\/Cargo\.toml$/],
  },
  {
    order: 110,
    command: 'pnpm test:ui:audit',
    reason: 'the rendered audit collector, its numerical judge, the screen count or the value view changed',
    matches: [...UI_AUDIT_PATHS, UI_COUNT_PATH, UI_VALUES_PATH],
  },
  {
    order: 115,
    command: 'pnpm exec playwright test tests/e2e/design-audits/ui-audit-probe.spec.ts',
    reason: 'audit reachability and visibility need real DOM geometry with planted defects',
    matches: UI_AUDIT_PATHS,
  },
  {
    order: 116,
    command: 'pnpm exec playwright test tests/e2e/design-audits/ui-count.spec.ts',
    reason: 'which text a screen shows is decided by a real browser',
    matches: [UI_COUNT_PATH],
  },
  {
    order: 360,
    command: 'pnpm design:ontology',
    reason: 'ontology workbench design surface or its guard changed',
    matches: [
      /^scripts\/design\/check-ontology-design-surface\.(?:mjs|test\.mjs)$/,
      /^scripts\/quality\/source-language\/(?:inventory|source-paths)\.mjs$/,
    ],
  },
];
