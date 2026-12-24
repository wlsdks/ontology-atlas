import { defineConfig, mergeConfig } from 'vitest/config';
import { parseCLI } from 'vitest/node';

import { shareOfMachine } from './scripts/lib/heavy-slots.mjs';
import { DurationShardSequencer, VitestTimingsReporter } from './scripts/ci/vitest-shard-sequencer.mjs';
import viteConfig from './vite.config.ts';

// Only these contract files render components; source/parser guards need no DOM.
const domContracts = [
  'tests/contract/map/node-kind-shape-parity.contract.test.ts',
];
/*
 * `src` `.ts` tests run in plain Node: a jsdom environment and its setup cost a file about 0.4 s on a
 * laptop and 1 s on a CI runner before its first test. These need a DOM (`window`, `document`, storage,
 * canvas, or a runtime probe that reads `window`) and run with the `.tsx` files in jsdom. A new `.ts`
 * test that needs one joins this list.
 */
const domUnitFiles = [
  'src/app/library-workspace/panel-arrival.test.ts',
  'src/entities/knowledge-graph/lib/ontology-tree/changes/change-baseline-store.test.ts',
  'src/entities/docs-vault/lib/editor-draft.test.ts',
  'src/entities/local-fs-handle/api/store.test.ts',
  'src/entities/vault-session/model/local-vault/use-local-vault.test.ts',
  'src/entities/vault-session/model/vault-opening/use-vault-create-flow.test.ts',
  'src/entities/vault-session/model/vault-provider/use-open-folder-manifest.test.ts',
  'src/entities/vault-session/model/vault-source/use-data-source-mode.test.ts',
  'src/entities/vault-session/model/vault-source/use-vault-identity-scope.test.ts',
  'src/features/acp-session/model/permissions/refuse-open-ask.test.ts',
  'src/features/acp-session/model/session-choices/remembered-choices.test.ts',
  'src/features/acp-session/model/trouble/use-adapter-diagnostics.test.ts',
  'src/features/agent-activity/model/inbox-tab.test.ts',
  'src/features/agent-activity/model/read-at-storage.test.ts',
  'src/features/app-update/model/update-state.test.ts',
  'src/features/app-update/model/use-app-update.test.ts',
  'src/features/first-run-starter/model/use-build-from-code.test.ts',
  'src/features/first-run-starter/model/use-first-run-no-folder-settled.test.ts',
  'src/features/first-run-starter/model/use-first-run-starter.test.ts',
  'src/features/first-run-starter/model/vault-guide-auto-open.test.ts',
  'src/features/library/lib/sources/declined-candidates.test.ts',
  'src/features/mcp-connectors/model/use-vault-connectors.test.ts',
  'src/features/project-data-source/model/use-project-mutations.test.ts',
  'src/features/vault-vectors/lib/use-byte-rate.test.ts',
  'src/features/vault-vectors/lib/use-read-feed.test.ts',
  'src/features/vault-vectors/model/search-failure.test.ts',
  'src/features/vault-vectors/model/use-vector-search.warm.test.ts',
  'src/features/vault-vectors/model/vector-store.test.ts',
  'src/shared/lib/agent-chat/agent-chat-intent.test.ts',
  'src/shared/lib/agent-chat/use-typewriter-reveal.test.ts',
  'src/shared/lib/agent-undo/undo-turns.test.ts',
  'src/shared/lib/clipboard/copy-text.test.ts',
  'src/shared/lib/clipboard/use-copy-feedback.test.ts',
  'src/shared/lib/connectors/machine-approvals.test.ts',
  'src/shared/lib/connectors/tauri-connector-secrets.test.ts',
  'src/shared/lib/desktop-shell/desktop-shell.test.ts',
  'src/shared/lib/desktop-shell/tauri-external-link.test.ts',
  'src/shared/lib/git/tauri-change-briefing.test.ts',
  'src/shared/lib/git/tauri-pr-inventory.test.ts',
  'src/shared/lib/harness-scopes/tauri-harness-scopes.test.ts',
  'src/shared/lib/keyboard/ime-composition.test.ts',
  'src/shared/lib/keyboard/shell-key-claims.test.ts',
  'src/shared/lib/keyboard/surface-requests.test.ts',
  'src/shared/lib/keyboard/use-destination-shortcuts.test.ts',
  'src/shared/lib/keyboard/menu-keys.test.ts',
  'src/shared/lib/keyboard/use-typing-shortcut.test.ts',
  'src/shared/lib/list-rows/use-windowed-rows.test.ts',
  'src/shared/lib/llm-connection/local-endpoint.test.ts',
  'src/shared/lib/llm-connection/tauri-secrets.test.ts',
  'src/shared/lib/map-canvas/focus-map-canvas.test.ts',
  'src/shared/lib/map-canvas/map-layout-morph-store.test.ts',
  'src/shared/lib/map-canvas/webgl-probe.test.ts',
  'src/shared/lib/meaning-transition/tauri-meaning-transition-archive.test.ts',
  'src/shared/lib/merge-refs.test.ts',
  'src/shared/lib/navigation/route-crossfade.test.ts',
  'src/shared/lib/open-vault/git-look.test.ts',
  'src/shared/lib/open-vault/use-held-answer.test.ts',
  'src/shared/lib/preferences/agent-activity-preferences.test.ts',
  'src/shared/lib/preferences/agent-default-preferences.test.ts',
  'src/shared/lib/preferences/audience-preference.test.ts',
  'src/shared/lib/preferences/canvas-appearance-preferences.test.ts',
  'src/shared/lib/preferences/compile-brain-preference.test.ts',
  'src/shared/lib/preferences/first-run-seen.test.ts',
  'src/shared/lib/preferences/guide-auto-start.test.ts',
  'src/shared/lib/preferences/map-navigation-speed-preferences.test.ts',
  'src/shared/lib/preferences/map-view-preferences.test.ts',
  'src/shared/lib/preferences/organization-seat-preference.test.ts',
  'src/shared/lib/preferences/preference-storage-keys.test.ts',
  'src/shared/lib/preferences/preference-storage/browser-storage.test.ts',
  'src/shared/lib/preferences/preference-storage/define-preference.test.ts',
  'src/shared/lib/preferences/preference-storage/preference-change-event.test.ts',
  'src/shared/lib/preferences/preference-storage/stored-snapshot.test.ts',
  'src/shared/lib/preferences/text-size.test.ts',
  'src/shared/lib/preferences/work-status-preferences.test.ts',
  'src/shared/lib/public-pages/use-document-title.test.ts',
  'src/shared/lib/render-timing/use-count-up.test.ts',
  'src/shared/lib/use-media-query.test.ts',
  'src/shared/lib/use-viewport-below.test.ts',
  'src/shared/lib/vault-folder/native-vault/tauri-audit-source.test.ts',
  'src/shared/lib/vault-folder/native-vault/tauri-library-collections.test.ts',
  'src/shared/lib/vault-folder/native-vault/tauri-map-analysis-record.test.ts',
  'src/shared/lib/vault-folder/native-vault/tauri-project-source.test.ts',
  'src/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns.test.ts',
  'src/shared/lib/vault-folder/native-vault/tauri-vault-fingerprint.test.ts',
  'src/shared/lib/vault-folder/native-vault/tauri-vault-files.test.ts',
  'src/shared/lib/vault-folder/native-vault/tauri-vault-handle.test.ts',
  'src/shared/lib/vault-folder/native-vault/tauri-vault-location.test.ts',
  'src/shared/lib/vault-folder/native-vault/tauri-vault-runtime.test.ts',
  'src/shared/lib/vault-folder/vault-index/tauri-vault-index.test.ts',
  'src/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors.test.ts',
  'src/shared/lib/vault-folder/vault-vectors/vault-vector-source.test.ts',
  'src/shared/lib/work-status/signals/load-history.test.ts',
  'src/shared/lib/work-status/tauri-work-status.test.ts',
  'src/shared/lib/work-status/late-read.test.ts',
  'src/shared/lib/work-status/use-agent-sessions.test.ts',
  'src/shared/motion/shared-element.test.ts',
  'src/shared/ui/routing/stand-in-focus-handoff.test.ts',
  'src/views/architecture/model/use-harness-fix-draft.test.ts',
  'src/views/change-briefing/model/use-briefing.test.ts',
  'src/views/docs-vault/lib/doc-tabs/doc-tabs.test.ts',
  'src/views/docs-vault/lib/doc-tabs/use-open-doc-tabs.test.ts',
  'src/views/docs-vault/lib/persistence.test.ts',
  'src/views/docs-vault/lib/vault-source/use-docs-vault-persistence.test.ts',
  'src/views/home/lib/keyboard/topology-focus-return.test.ts',
  'src/views/home/model/agent/use-agent-connect-model.test.ts',
  'src/views/home/model/inspector/use-full-detail-model.test.ts',
  'src/views/home/model/inspector/use-node-datasheet-model.test.ts',
  'src/views/home/model/map-canvas/flat-placed-store.test.ts',
  'src/views/home/model/map-canvas/hex-board-placement-store.test.ts',
  'src/views/home/model/map-canvas/use-body-label-font.test.ts',
  'src/views/home/model/map-canvas/use-flat-placed-store.test.ts',
  'src/views/home/model/map-canvas/use-spotlight-fit-transition.test.ts',
  'src/views/home/model/map-readouts/use-held-flag.test.ts',
  'src/views/home/model/project-source/use-unbound-project-source.test.ts',
  'src/views/home/model/route-state/use-map-view-sync.test.ts',
  'src/views/home/model/trail/session-trail-store.test.ts',
  'src/views/home/model/trail/use-footprint-trail.test.ts',
  'src/views/home/model/use-map-waits-for-folder.test.ts',
  'src/views/library/lib/compile/use-compile-batch.test.ts',
  'src/views/library/lib/compile/writing-run.test.ts',
  'src/views/library/lib/wiki/use-observed-wiki-work.test.ts',
  'src/views/library/model/home/library-toast-offsets.test.ts',
  'src/views/library/model/library-selection.test.ts',
  'src/views/library/model/reader/reader-landing.test.ts',
  'src/views/library/model/sources/use-continue-press.test.ts',
  'src/views/library/model/sources/use-source-pick.test.ts',
  'src/views/library/ui/index-column/keep-focus.test.ts',
  'src/views/organization-measures/model/use-find-measures.test.ts',
  'src/views/organization-today/model/use-keep-note.test.ts',
  'src/views/organization/model/use-meeting-brief.test.ts',
  'src/views/organization/model/use-organization-overview.test.ts',
  'src/views/organization/model/use-organization-report.test.ts',
  'src/views/unknowns/model/use-recorded-unknowns.test.ts',
  'src/views/work-status/model/use-file-pulse.test.ts',
  'src/views/work-status/model/use-session-state-since.test.ts',
  'src/views/work-status/model/use-work-status.test.ts',
  'src/views/work-status/model/use-worktree-load.test.ts',
  'src/widgets/acp-chat-panel/model/kept-panels.test.ts',
  'src/widgets/acp-chat-panel/model/organization-turn/use-organization-request-press.test.ts',
  'src/widgets/acp-chat-panel/model/use-mapping-run.test.ts',
  'src/widgets/acp-chat-panel/ui/chat-panel/composer/use-opening-request.test.ts',
  'src/widgets/acp-chat-panel/ui/chat-panel/transcript-pane/use-transcript-signals.test.ts',
  'src/widgets/acp-chat-panel/ui/chat-panel/turn/use-turn-timing.test.ts',
  'src/widgets/app-settings-menu/model/agent-setup/use-agent-setup-copy.test.ts',
  'src/widgets/app-settings-menu/model/catalog/gathered-handles.test.ts',
  'src/widgets/app-settings-menu/model/settings-search.test.ts',
  'src/widgets/app-settings-menu/model/use-running-version.test.ts',
  'src/widgets/app-settings-menu/ui/model-connections/use-panel-state.test.ts',
  'src/widgets/doc-reading-pane/lib/use-back-to-top.test.ts',
  'src/widgets/docs-quick-drawer/lib/pinned-docs-storage.test.ts',
  'src/widgets/docs-vault/lib/use-vault-text-search.test.ts',
  'src/widgets/global-search/lib/use-global-search-hotkey.test.ts',
  'src/widgets/global-search/model/use-ontology-search-page.test.ts',
  'src/widgets/new-folder/ui/focus-after-paint.test.ts',
  'src/widgets/ontology-map/board/board-paint.test.ts',
  'src/widgets/ontology-map/dial/fit.test.ts',
  'src/widgets/ontology-map/dial/tokens.test.ts',
  'src/widgets/ontology-map/interaction/free-area.test.ts',
  'src/widgets/ontology-map/light/light-frame-stage.test.ts',
  'src/widgets/ontology-map/light/light-probe.test.ts',
  'src/widgets/ontology-map/morph/hex-marks.test.ts',
  'src/widgets/ontology-map/morph/map-marks.test.ts',
  'src/widgets/ontology-map/neural-gl/neural-gl-stage.test.ts',
  'src/widgets/ontology-map/render/labels.test.ts',
  'src/widgets/ontology-map/tokens/read-map-tokens.test.ts',
  'src/widgets/ontology-map/ui/input/topology-pointer-handlers.branch-members.test.ts',
  'src/widgets/ontology-map/ui/input/topology-pointer-handlers.navigation-speed.test.ts',
  'src/widgets/project-drawer/lib/drawer-interaction.test.ts',
  'src/widgets/vault-agent-panel/model/panel-dismissal.test.ts',
  'src/widgets/vault-agent-panel/model/use-vault-agent.test.ts',
  'src/widgets/topology-controls/model/start-steps-dismiss.test.ts',
];
/*
 * `unit-node` runs its files in one module graph per worker thread, so a module, a global, the
 * environment or the clock one file replaces is what the next file reads. These replace one (or a
 * worker thread cannot do what they do, such as move the time zone) and run in `unit-node-isolated`,
 * each in a fresh graph in a child process. `vitest-shared-context.contract.test.ts` reads every
 * `unit-node` file for the shapes that put a file here.
 */
const isolatedUnitFiles = [
  'src/app/routes/$locale/_app/project/-fallback-route.test.ts',
  'src/app/routes/-site/changelog-loader.test.ts',
  'src/app/routes/-site/sitemap-entries.test.ts',
  'src/entities/docs-vault/lib/bundled-vault/load-static-vault-source.test.ts',
  'src/entities/harness-conflicts/model/use-harness-conflicts.test.ts',
  'src/entities/harness-improve/model/use-harness-improve.test.ts',
  'src/entities/library-round/model/round-record.test.ts',
  'src/entities/vault-session/model/local-vault/vault-sidecars.agent-configs.test.ts',
  'src/entities/meaning-transition/lib/meaning-transition-coordinator.test.ts',
  'src/entities/meaning-transition/lib/meaning-transition-store.test.ts',
  'src/entities/vault-session/model/held-folder/held-open.test.ts',
  'src/entities/vault-session/model/local-vault/vault-handle.test.ts',
  'src/entities/vault-session/model/local-vault/vault-starter-scaffold.test.ts',
  'src/entities/vault-session/model/local-vault/vault-starter.test.ts',
  'src/entities/vault-session/model/use-summary-freshness.test.ts',
  'src/entities/vault-session/model/vault-opening/vault-load-progress.test.ts',
  'src/features/acp-session/model/acp-client.test.ts',
  'src/features/acp-session/model/analysis-capture/analysis-capture-origin.test.ts',
  'src/features/acp-session/model/analysis-capture/analysis-capture.test.ts',
  'src/features/acp-session/model/permissions/ask-permission.test.ts',
  'src/features/acp-session/model/tauri-task-baseline.test.ts',
  'src/features/acp-session/model/turns/turn-undo.test.ts',
  'src/features/agent-attention/model/use-attention-readiness.test.ts',
  'src/features/library-rounds/model/pass-pages.test.ts',
  'src/features/library-rounds/model/recheck-apply.test.ts',
  'src/features/library/lib/answer-language-briefs.test.ts',
  'src/features/library/lib/questions/answer-page.test.ts',
  'src/features/library/lib/questions/answer-revision-store.test.ts',
  'src/features/library/lib/questions/answer-revision.test.ts',
  'src/features/library/lib/questions/question-desk.test.ts',
  'src/features/library/lib/sources/add-sources-feedback.test.ts',
  'src/features/library/lib/sources/source-copy-job.test.ts',
  'src/features/library/lib/wiki/tauri-wiki-judgement.test.ts',
  'src/features/library/lib/wiki/write-wiki-file.test.ts',
  'src/features/mcp-connectors/model/connector-secrets.test.ts',
  'src/features/ontology-reset/model/move-concept-documents.test.ts',
  'src/features/vault-agent/model/compile/run-compile-turn.test.ts',
  'src/features/vault-vectors/model/use-vector-search.test.ts',
  'src/features/work-run/model/meaning-run-store.test.ts',
  'src/shared/lib/agent-chat/tauri-acp.test.ts',
  'src/shared/lib/atlas-client/call.test.ts',
  'src/shared/lib/automations/tauri-map-check.test.ts',
  'src/shared/lib/connectors/connector-setup.test.ts',
  'src/shared/lib/connectors/tauri-connectors.test.ts',
  'src/shared/lib/desktop-shell/native-invoke.test.ts',
  'src/shared/lib/desktop-shell/tauri-app-logs.test.ts',
  'src/shared/lib/edit-provenance/edit-age.test.ts',
  'src/shared/lib/failures/report-webview-error.test.ts',
  'src/shared/lib/git/repository/commit.test.ts',
  'src/shared/lib/git/repository/discard.test.ts',
  'src/shared/lib/git/repository/identity.test.ts',
  'src/shared/lib/git/repository/merge.test.ts',
  'src/shared/lib/git/tauri-git.test.ts',
  'src/shared/lib/git/repository/repository.test.ts',
  'src/shared/lib/harness-improve/tauri-harness-improve.test.ts',
  'src/shared/lib/llm-connection/llm-audit-summary.test.ts',
  'src/shared/lib/llm-connection/tauri-agent-turn.test.ts',
  'src/shared/lib/locale-text/calendar-days.test.ts',
  'src/shared/lib/locale-text/format-date.test.ts',
  'src/shared/lib/navigation/map-navigation-pending.test.ts',
  'src/shared/lib/open-vault/flat-layout-client.test.ts',
  'src/shared/lib/open-vault/tauri-open-vault-evidence.test.ts',
  'src/shared/lib/open-vault/tauri-open-vault-library.test.ts',
  'src/shared/lib/open-vault/tauri-open-vault.test.ts',
  'src/shared/lib/open-vault/view-layout/map-model-client.test.ts',
  'src/shared/lib/open-vault/view-layout/view-layout-client.test.ts',
  'src/shared/lib/project-source/tauri-agent-file-scan.test.ts',
  'src/shared/lib/vault-folder/idb-kv.test.ts',
  'src/views/change-briefing/model/briefing-model.test.ts',
  'src/views/change-briefing/model/recheck-settle.test.ts',
  'src/views/docs-vault/lib/vault-source/dogfood-vault-path.test.ts',
  'src/views/home/lib/inspector/format-updated-ago.test.ts',
  'src/views/home/model/agent/agent-marks/agent-work.test.ts',
  'src/views/library/lib/rounds/headless-turn.test.ts',
  'src/views/library/lib/rounds/map-check-pass.test.ts',
  'src/views/library/lib/rounds/recheck-candidates.test.ts',
  'src/views/library/lib/rounds/recheck-pass.test.ts',
  'src/views/library/lib/sources/source-read-path.test.ts',
  'src/views/library/model/turns/report-citations.test.ts',
  'src/widgets/acp-chat-panel/ui/group-events.test.ts',
  'src/widgets/app-nav-rail/model/use-harness-improve-count.test.ts',
  'src/widgets/atlas-git-panel/model/git-workspace-read.test.ts',
  'src/widgets/docs-quick-drawer/lib/doc-catalog.test.ts',
  'src/widgets/docs-vault/lib/mention-relation.test.ts',
  'src/widgets/git-repository/model/next-commit.test.ts',
  'src/widgets/library-import/model/import-flow.test.ts',
  'src/widgets/ontology-map/flat-graph/agent/agent-motion.test.ts',
  'src/widgets/ontology-map/flat-graph/arrival/arrival-motion.test.ts',
  'src/widgets/ontology-map/flat-graph/flat-graph.test.ts',
  'src/widgets/ontology-map/flat-graph/selection-ends.test.ts',
  'src/widgets/ontology-map/light/light-sources.test.ts',
  'src/widgets/ontology-map/model/dome-view/neural-cloud.test.ts',
  'src/widgets/ontology-map/neural-gl/neural-gl-buffers.test.ts',
  'src/widgets/ontology-map/ui/camera/branch-frame/graph-selection-zoom.test.ts',
  'src/widgets/ontology-map/ui/camera/branch-frame/selection-margin.test.ts',
  'src/widgets/ontology-map/ui/camera/branch-frame/target.test.ts',
  'src/widgets/ontology-map/ui/frame-draw/labels/caption-memory.test.ts',
  'src/widgets/ontology-map/ui/frame-draw/neural/neural-frame.test.ts',
  'src/widgets/ontology-map/ui/frame-draw/neural/neural-names.test.ts',
  'src/widgets/ontology-map/ui/frame-loop/topology-dome-frame-stage.test.ts',
  'src/widgets/ontology-map/ui/frame-loop/topology-frame-gate.test.ts',
  'src/widgets/ontology-map/ui/frame-loop/topology-physics-step.ambient-sleep.test.ts',
  'src/widgets/ontology-map/ui/frame-loop/topology-physics-step.focus-leash.test.ts',
  'src/widgets/ontology-map/ui/frame-loop/topology-world-motion-frame-stage.test.ts',
  'src/widgets/ontology-map/ui/input/topology-pointer-handlers.contextmenu.test.ts',
  'src/widgets/ontology-map/ui/input/topology-pointer-handlers.cursor.test.ts',
  'src/widgets/ontology-map/ui/input/topology-pointer-handlers.dome-grab.test.ts',
  'src/widgets/ontology-map/ui/input/topology-pointer-handlers.double-tap.test.ts',
  'src/widgets/ontology-map/ui/input/topology-pointer-handlers.momentum-interrupt.test.ts',
  'src/widgets/ontology-map/ui/input/topology-pointer-handlers.wheel-dismiss.test.ts',
  'src/widgets/ontology-map/ui/world/lifecycle/crowded-settle.test.ts',
  'src/widgets/ontology-map/ui/world/topology-world.test.ts',
  'src/widgets/organization-map/ui/paint-organization-map.test.ts',
  'src/widgets/shortcut-sheet/lib/shortcut-scope.test.ts',
  'src/widgets/vault-agent-panel/model/write-gate.test.ts',
];
/*
 * `jsdom` runs in worker threads, which keep each file's fresh module graph but cannot move the
 * time zone: `process.env.TZ` set in a thread never reaches its date formatting. These do.
 */
const forkedDomFiles = [
  'src/views/library/lib/rounds/use-rounds-runner.test.tsx',
  'src/views/library/ui/questions/LibraryQuestionDesk.test.tsx',
  'src/views/docs-vault/ui/document-head/DocumentEnd.zone.test.tsx',
];
/*
 * `contract-node` shares one module graph per worker thread too. These replace a module, a global,
 * the environment or the clock (or only name such a shape, as the gate's own test does) and run in
 * `contract-node-isolated`, each in a fresh graph in a child process.
 */
const isolatedContractFiles = [
  'tests/contract/agent-chat/agent-first-words-local.contract.test.ts',
  'tests/contract/analysis/evidence-text-surfaces.contract.test.ts',
  'tests/contract/ci-gates/e2e-change-scope.contract.test.ts',
  'tests/contract/ci-gates/e2e-suite-split.contract.test.ts',
  'tests/contract/ci-gates/unit-test-load-safety.contract.test.ts',
  'tests/contract/ci-gates/vitest-shared-context.contract.test.ts',
  'tests/contract/motion/reduced-motion-equivalent.contract.test.ts',
  'tests/contract/release/release-asset-paths.contract.test.ts',
  'tests/contract/security/llm-audit-log.contract.test.ts',
];
// Vitest (4 and 5) does not forward CLI exclude options into inline projects.
// Use its own parser and carry the exclusions into both project inventories.
const cli = parseCLI(['vitest', ...process.argv.slice(2)], { allowUnknownOptions: true });
const cliExcludes = cli.options.exclude ?? [];

/** Measurement files, owned by the `perf` project below and kept out of every sharded sweep. */
const PERF_FILES = ['src/**/*.perf.test.{ts,tsx}'];

/**
 * A ratio of times means nothing beside a folder of other tests on a busy computer, so a run started
 * here measures only when it names a measurement: the file, or the project. CI always measures.
 */
const measures = Boolean(process.env.CI) || cli.filter.some((name) => name.includes('.perf.')) || [cli.options.project ?? []].flat().includes('perf');

/*
 * Every run formats dates in UTC, CI's zone, set before any worker starts (a thread cannot move it);
 * a test about another zone sets its own in a forked file. Why:
 * `docs/records/decisions/2026-12-15-tests-run-in-utc-cb23eb46-4e72-4a07-9640-b5d34b43ca7e.md`.
 */
process.env.TZ = 'UTC';

// The Vite config supplies the transform, the path aliases and the build's variables, so a test reads the code as the build does.
export default defineConfig((env) => mergeConfig(viteConfig(env), {
  test: {
    // A run started by hand takes the share a heavy step gets, not every core; CI takes them all.
    maxWorkers: Number(shareOfMachine().VITEST_MAX_WORKERS) || undefined,
    globals: true,
    /*
     * A hang detector, not a budget: the 5,000 ms default has no headroom on starved runners. One value
     * for every invocation including CI; no test narrows it, and product timing claims belong in a
     * measured budget (`.claude/rules/testing.md`).
     */
    testTimeout: 30_000,
    // `--shard` splits by measured seconds (`scripts/data/vitest-file-durations.json`), not count.
    sequence: { sequencer: DurationShardSequencer },
    // CI sets the file to collect per-file costs for the next rebalance (`pnpm unit:durations`).
    ...(process.env.VITEST_TIMINGS_FILE
      ? { reporters: ['default', new VitestTimingsReporter()] }
      : {}),
    // Composes messages/<locale>.json from its parts before any test imports it.
    globalSetup: ['./scripts/i18n/build-messages.mjs', './scripts/packaging/site-data.global-setup.mjs'],
    projects: [
      {
        extends: true,
        test: {
          name: 'unit-node',
          environment: 'node',
          // `vitest.setup.ts` only serves rendering: DOM stubs, matchers and the sample vault.
          setupFiles: [],
          /*
           * One module graph per worker thread, as `contract-node` below; the files that replace
           * what another file reads are `isolatedUnitFiles`. 1,019 files isolated in forks:
           * 39 s / 259 s CPU on a laptop.
           */
          isolate: false,
          pool: 'threads',
          include: ['src/**/*.test.ts'],
          exclude: [...PERF_FILES, ...domUnitFiles, ...isolatedUnitFiles, ...cliExcludes],
        },
      },
      {
        extends: true,
        test: {
          name: 'unit-node-isolated',
          environment: 'node',
          setupFiles: [],
          include: [...isolatedUnitFiles],
          exclude: [...cliExcludes],
        },
      },
      {
        extends: true,
        test: {
          name: 'contract-node',
          environment: 'node',
          setupFiles: [],
          /*
           * Files share one module graph per worker thread, as a Spring context is shared across tests:
           * a contract reads files and starts children and keeps no module state another relies on.
           * 256 files: 20.0 s / 128 s CPU isolated in forks, 13.5 s / 82 s here, with every test's
           * verdict the same in three shuffled file orders. A contract that needs a fresh module or a
           * `process.chdir` (refused in a worker thread) is `isolatedContractFiles`.
           */
          isolate: false,
          pool: 'threads',
          // Builds a missing or stale MCP program before the contracts that start it; a no-op in CI.
          globalSetup: ['./tests/contract/support/mcp-program.global-setup.mjs'],
          include: ['tests/contract/**/*.test.ts'],
          exclude: [...domContracts, ...isolatedContractFiles, ...cliExcludes],
        },
      },
      {
        extends: true,
        test: {
          name: 'contract-node-isolated',
          environment: 'node',
          setupFiles: [],
          include: [...isolatedContractFiles],
          exclude: [...cliExcludes],
        },
      },
      {
        extends: true,
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          setupFiles: ['./vitest.setup.ts'],
          // Each file still gets a fresh module graph; a thread starts cheaper than a child process.
          pool: 'threads',
          include: [
            'src/**/*.test.tsx',
            'src/**/*.spec.{ts,tsx}',
            ...domUnitFiles,
            ...domContracts,
          ],
          exclude: ['tests/e2e/**', ...PERF_FILES, ...forkedDomFiles, ...cliExcludes],
        },
      },
      {
        extends: true,
        test: {
          name: 'jsdom-forks',
          environment: 'jsdom',
          setupFiles: ['./vitest.setup.ts'],
          include: [...forkedDomFiles],
          exclude: [...cliExcludes],
        },
      },
      /*
       * A performance file runs alone: its result is a ratio and the side holding memory pays for company
       * in GC. `fileParallelism: false` keeps sibling workers off the machine.
       */
      {
        extends: true,
        test: {
          name: 'perf',
          environment: 'jsdom',
          setupFiles: ['./vitest.setup.ts'],
          include: measures ? [...PERF_FILES] : [],
          exclude: ['tests/e2e/**', ...cliExcludes],
          fileParallelism: false,
        },
      },
    ],
  },
}));
