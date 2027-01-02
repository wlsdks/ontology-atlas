import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { LAST_PLACE_KEYS } from "@/shared/lib/navigation/last-place";
import { HOME_QUERY_KEYS } from "@/shared/lib/navigation/screen-searches";
import { VAULT_SCOPED_HOME_QUERY_KEYS } from "@/views/home/model/route-state/vault-scoped-keys.fixture";
/**
 * Registry gate for state that outlives its scope: every URL query key and persistent storage
 * key has one row. A key missing from registry or code fails; a `vault-scoped` key must be protected.
 */
/**
 * Scope providers that separate vaults **exactly**. They distinguish both
 * `local:<folder>` and `sample:<sample>`.
 */
const EXACT_SCOPE_PROVIDERS = [
    "vaultIdentityScope",
    "useVaultIdentityScope",
    "setChangeBaselineScope",
    "growthProjectKey",
    "documentDraftScope"
] as const;
/**
 * ⚠️ **`vaultScopeKey()` alone is not a scope.**
 *
 * That function is for the **storage namespace**, so it collapses both samples
 * (dogfood and the example storefront) into a single `'server'`. Using it to decide
 * "did the vault change" means **a sample-to-sample switch is not seen as a change**,
 * and this gate would **certify** the very defect it exists to block.
 *
 * Widening `vaultScopeKey` is not the answer either — that would **move the storage
 * location** of pins, recents, and open tabs, orphaning users' existing lists instead
 * of fixing anything. So only the four already-shipped sites below may use this
 * coarse scope, and **the list is frozen**: a new key can only join by editing this
 * paragraph.
 */
const FROZEN_COARSE_SCOPE_KEYS = new Set([
    "demo:docs-vault:pinned:v1:",
    "demo:docs-vault:recent:v2:",
    "docsVault:openTabs:",
    "docsVault:activeTab:"
]);

type Scope = "global" | "vault-scoped";

/**
 * `global` = the value is a **fixed enumeration**, so it means the same in any vault.
 * `vault-scoped` = the value is **a name from this vault**, so after a vault change it
 * points at nothing. `place` = the key is part of the map's last place, which a reopened
 * folder puts back on the address (`last-place.ts`); an intent, a panel, a view or an old
 * alias is not.
 */
const URL_KEY_REGISTRY: Record<string, { scope: Scope; place?: true; note: string;
}> = {
  p: { scope: "vault-scoped", place: true, note: "selected node/project slug" },
  c: { scope: "vault-scoped", place: true, note: "project category value" },
  hub: { scope: "vault-scoped", note: "hub node slug (zero consumers today, so dormant)" },
  pathFrom: { scope: "vault-scoped", place: true, note: "path start slug" },
  pathTo: { scope: "vault-scoped", place: true, note: "path end slug" },
  from: { scope: "vault-scoped", note: "old alias of pathFrom" },
  to: { scope: "vault-scoped", note: "old alias of pathTo" },
  open: { scope: "vault-scoped", place: true, note: "list of expanded parent slugs" },
  realm: { scope: "vault-scoped", place: true, note: "realm root slug" },
  constellation: { scope: "vault-scoped", note: "saved constellation folder UUID, or the intent of a new constellation" },
  impact: { scope: "global", place: true, note: "none|upstream|downstream|network" },
  pulse: { scope: "global", note: "all|7d|30d" },
  mode: { scope: "global", place: true, note: "overview|focus|path|health" },
  create: { scope: "global", note: "intent flag with the concept as its only value" },
  workbench: { scope: "global", note: "edit|create workbench intent" },
  edit: { scope: "vault-scoped", note: "relation type and target node slug" },
  index: { scope: "global", note: "expanded|collapsed" },
  recent: { scope: "global", place: true, note: "auto|1|7|30" },
  ask: { scope: "global", note: "enumeration of intent kinds" },
  view: { scope: "global", note: "map view enumeration: hex, neural; coupling reads as neural, and a retired view as the flat map" },
  lens: { scope: "global", place: true, note: "workarounds or outside: the lens over the flat map, counted for each folder" },
  lensPlace: { scope: "vault-scoped", place: true, note: "the place chosen in the workarounds lens: a concept or a folder of this repository" },
  line: { scope: "vault-scoped", place: true, note: "the line chosen in the outside lens: two places of this repository, concepts or folders" },
};

interface StorageEntry {
  key: string;
  /**
   * `storage` is a localStorage/sessionStorage/IndexedDB key (or prefix); `event` is a window event name
   * sharing the namespace; `legacy` is an old key never read back, only cleaned up once.
   */
  kind: "storage" | "event" | "legacy";
  scope: Scope;
  /** The function name through which a `vault-scoped` storage key receives its scope. */
  scopedBy?: string;
  /** The file declaring the key literal — the "did the declaration move" check reads this. */
  file?: string;
  /**
   * The test file that asserts a value written in vault A is not visible in vault B. Finding the scope
   * function name in source does not prove protection.
   */
  provenBy?: string;
  note: string;
}

const STORAGE_KEY_REGISTRY: StorageEntry[] = [
  // State about the app itself (vault-independent)
  { key: "app-update:dismissed-version", kind: "storage", scope: "global", note: "dismissed update version" },
  { key: "app-update:dismissed-at", kind: "storage", scope: "global", note: "when that version was put off" },
  { key: "app-update:last-check", kind: "storage", scope: "global", note: "time of the last update check" },
  { key: "app-update:auto-check", kind: "storage", scope: "global", file: "src/features/app-update/model/update-state.ts", note: "Automatic update check on this computer: on (default) or off" },
  { key: "ontology-atlas:claude-versions-seen:v1", kind: "storage", scope: "global", file: "src/shared/lib/claude-versions.ts", note: "The version of each Claude model name last seen answering on this computer" },
  { key: "ontology-atlas:last-screen:v1", kind: "storage", scope: "global", file: "src/shared/lib/preferences/last-screen.ts", note: "The folder and screen the app was closed on" },
  { key: "atlas.site.opening", kind: "storage", scope: "global", file: "src/views/download/lib/scene/openings.ts", note: "The picture /download opened on last, so that the next visit shows another" },
  { key: "atlas.site.left", kind: "storage", scope: "global", file: "src/app/document/newer-page.ts", note: "The version of the website this tab has already left for a newer one, so it never goes round" },
  { key: "atlas.appearance.text-size", kind: "storage", scope: "global", file: "src/shared/lib/preferences/text-size.ts", note: "Text size: default, large or larger" },
  { key: "atlas.appearance.rail-names", kind: "storage", scope: "global", file: "src/shared/lib/preferences/rail-names.ts", note: "What the left rail draws: icons alone (default) or icons with names" },
  { key: "atlas.door.example", kind: "storage", scope: "global", file: "src/views/first-run/ui/stage/example-choice.ts", note: "The first-run example map shown last, so the next launch draws another" },
  { key: "library.wikiWriteMode", kind: "storage", scope: "global", file: "src/shared/lib/preferences/library-preferences.ts", note: "How an agent's wiki page lands on this computer: auto or ask" },
  { key: "atlas.agents.askBeforeEveryWrite", kind: "storage", scope: "global", file: "src/shared/lib/preferences/agent-write-preferences.ts", note: "Ask before every agent write on this computer: off (default, Markdown writes in the folder apply without a card) or on" },
  { key: "ontology-atlas:task-agent:v1", kind: "storage", scope: "global", file: "src/shared/lib/started-work/task-agents.ts", note: "Who works on the next new task of Work: the agent a person picked last, by the word that starts it" },
  { key: "atlas.chat.textSize", kind: "storage", scope: "global", file: "src/shared/lib/preferences/text-size.ts", note: "Text size of conversations over the app's own: default, large or larger" },
  { key: "atlas.chat.sendKey", kind: "storage", scope: "global", file: "src/shared/lib/preferences/agent-default-preferences.ts", note: "The key that sends a message: Enter (default) or the command key with Enter" },
  { key: "atlas.appearance.frameMeter", kind: "storage", scope: "global", note: "frame meter display preference" },
  { key: "atlas.appearance.view3d", kind: "storage", scope: "global", note: "Neural view flag, off (2D) by default; on without Neural's arrangement it opens the flat map" },
  { key: "atlas.appearance.structure", kind: "storage", scope: "global", note: "Retired view preference, never read; removed on the next pick" },
  { key: "atlas.appearance.galaxy", kind: "storage", scope: "global", note: "Retired view preference, never read; removed on the next pick" },
  { key: "atlas.appearance.territories", kind: "storage", scope: "global", note: "Retired view preference, never read; removed on the next pick" },
  { key: "ontology-atlas:canvas-background:v1", kind: "storage", scope: "global", file: "src/shared/lib/preferences/retired-preference-keys.ts", note: "Retired setting, never read; removed when Atlas opens" },
  { key: "ontology-atlas:expand:v1", kind: "storage", scope: "global", file: "src/shared/lib/preferences/retired-preference-keys.ts", note: "Retired setting, never read; removed when Atlas opens" },
  { key: "ontology-atlas:footprint:v1", kind: "storage", scope: "global", file: "src/shared/lib/preferences/retired-preference-keys.ts", note: "Retired setting, never read; removed when Atlas opens" },
  { key: "ontology-atlas:glyph-set:v1", kind: "storage", scope: "global", file: "src/shared/lib/preferences/retired-preference-keys.ts", note: "Retired setting, never read; removed when Atlas opens" },
  { key: "ontology-atlas:guide-auto-start:v1", kind: "storage", scope: "global", file: "src/shared/lib/preferences/retired-preference-keys.ts", note: "Retired setting, never read; removed when Atlas opens" },
  { key: "vault-open-guide:auto:v1", kind: "storage", scope: "global", file: "src/shared/lib/preferences/retired-preference-keys.ts", note: "Retired setting, never read; removed when Atlas opens" },
  { key: "atlas.appearance.hex-board", kind: "storage", scope: "global", note: "Hex board view preference (one tile per capability) — off by default" },
  { key: "atlas.appearance.hex-relief", kind: "storage", scope: "global", note: "Hex board relief pose preference — off by default" },
  { key: "atlas.appearance.map-arrangement", kind: "storage", scope: "global", note: "With the 3D flag on, coupling opens Neural and any other value the flat map; removed by every pick but Neural" },
  { key: "atlas.appearance.map-drag-speed", kind: "storage", scope: "global", note: "Map drag speed (0.5x-2x, default 1x), a hand preference of this machine" },
  { key: "atlas.appearance.map-zoom-speed", kind: "storage", scope: "global", note: "Map zoom speed (0.5x-2x, default 1x), a hand preference of this machine" },
  { key: "atlas.agentActivity.status", kind: "storage", scope: "global", note: "status chip on/off preference" },
  { key: "atlas.agentActivity.notifications", kind: "storage", scope: "global", note: "whether the map offers the agent changes" },
  { key: "atlas.agentActivity.kinds", kind: "storage", scope: "global", note: "kinds left out of the agent changes" },
  { key: "atlas.features.newestVersion", kind: "storage", scope: "global", file: "src/shared/lib/features/retired-feature-keys.ts", note: "The newest app version that has started here; an older one clears no feature's stored choices" },
  { key: "atlas.features.unlistedSince", kind: "storage", scope: "global", file: "src/shared/lib/features/retired-feature-keys.ts", note: "When each feature that left the list was first missed; its stored choices go 30 days later" },
  { key: "ontology-atlas:agent-defaults:v1", kind: "storage", scope: "global", file: "src/shared/lib/preferences/agent-default-preferences.ts", note: "default agent and model for new conversations and automations on this computer; a folder's last choice still wins" },
  { key: "ontology-atlas:dock-answerer", kind: "storage", scope: "global", file: "src/shared/lib/llm-connection/dock-answerer.ts", note: "who answers in the map's agent dock (coding agent, a vendor key or the local model), chosen in its picker; keys and the local model belong to this computer, not to a folder" },
  { key: "ontology-atlas:agent-defaults-change", kind: "event", scope: "global", file: "src/shared/lib/preferences/agent-default-preferences.ts", note: "Same-tab change of the agent defaults" },
  { key: "atlas.autoClear.offer", kind: "storage", scope: "global", note: "Whether Atlas may still say that build cache piled up: whoever pressed or closed it knows it for every folder" },
  { key: "atlas.menuBar.planUse", kind: "storage", scope: "global", note: "Whether the menu bar panel shows how much of the agents' plans is used, and asks Codex for it: a choice about this machine's accounts, not about any folder" },
  { key: "atlas.workStatus.sessionListRead", kind: "storage", scope: "global", note: "Whether Work status runs the person's Claude Code for its session list: a choice about this machine's program, not about any folder" },
  { key: "atlas.workStatus.sessionNames", kind: "storage", scope: "global", note: "Whether Work status shows each agent session's own name: a reading preference of this machine, not a fact about any folder" },
  { key: "atlas.workStatus.filePulse", kind: "storage", scope: "global", note: "Whether Work status watches worktree folders for file-change counts: a choice about this machine, not about any folder" },
  { key: "atlas.workStatus.loadRead", kind: "storage", scope: "global", note: "Whether Work status reads process memory, CPU and GPU use: a choice about this machine, not about any folder" },
  { key: "atlas.workStatus.stepsRead", kind: "storage", scope: "global", note: "Whether Work status reads each agent's steps, question and context size into memory: a choice about this machine, not about any folder" },
  { key: "atlas.workStatus.wordsRead", kind: "storage", scope: "global", note: "Whether Work reads the latest request and answer of the session a person opened into memory: a choice about this machine, not about any folder" },
  { key: "atlas.workStatus.cleanupPlanSeen", kind: "storage", scope: "global", note: "Whether this Mac's person has seen the cleanup plan once, so later presses remove at once, but after one that was cut off: a fact about this machine, never a branch or path" },
  { key: "ontology-atlas:vault-index:v1", kind: "storage", scope: "global", note: "search index on/off preference" },
  { key: "ontology-atlas:organization-seat:v1", kind: "storage", scope: "global", file: "src/shared/lib/preferences/organization-seat-preference.ts", note: "One machine-wide map from an organization folder's absolute path to the role the person sits in there, which Today reads its promises and risks for; the path keys each folder's entry" },
  { key: "ontology-atlas:taught-jobs:v1", kind: "storage", scope: "global", file: "src/shared/lib/preferences/taught-job-preference.ts", note: "One machine-wide map from an organization folder's absolute path to the name that signs its rules and the jobs last used there; the path keys each folder's entry" },
  { key: "ontology-atlas:vault-vectors:v1", kind: "storage", scope: "global", file: "src/shared/lib/vault-folder/vault-vectors/vault-vector-source.ts", note: "One machine-wide map from a folder's absolute path to its search-by-meaning choice and pause; the path keys each folder's entry" },
  { key: "ontology-atlas:walked-path:v1", kind: "storage", scope: "global", note: "whether the map shows the walked path" },
  { key: "atlas.acp-chat.width", kind: "storage", scope: "global", note: "chat column width; a display taste of this computer, so it stays when the vault changes" },
  // The Library index: which of its two lists is drawn. This screen's shape on this machine,
  // like the chat width above — changing folder must not change how the column stands.
  { key: "atlas.talk.open", kind: "storage", scope: "global", note: "Whether the app's talk stands open: one choice for every folder and screen" },
  { key: "atlas.moru.place", kind: "storage", scope: "global", note: "Where the person stood Moru, from the nearest corner; on the map" },
  { key: "atlas.moru.place-on-pages", kind: "storage", scope: "global", note: "Where the person stood Moru on the pages beside the map; one place for all of them" },
  { key: "atlas.moru.size", kind: "storage", scope: "global", note: "Moru small, medium or large" },
  { key: "atlas.moru.shown", kind: "storage", scope: "global", note: "Whether Moru stands on the screen or only in the toolbar" },
  { key: "atlas.moru.rest-moves", kind: "storage", scope: "global", note: "Whether Moru moves now and then while he rests" },
  { key: "atlas.moru.first-hide-said", kind: "storage", scope: "global", note: "The line that says where the hidden panel went was said once" },
  { key: "atlas.library.index-segment", kind: "storage", scope: "global", note: "Library index: Sources or Wiki" },
  { key: "atlas.library.guide-seen", kind: "storage", scope: "global", note: "The Library home raised its three-step guide once on this machine" },
  { key: "atlas.meaning.guide-seen", kind: "storage", scope: "global", note: "The Wiki home's offer of search by meaning was put aside on this machine" },
  {
    key: "ontology-atlas:machine-approvals",
    kind: "storage",
    scope: "global",
    file: "src/shared/lib/connectors/machine-approvals-format.ts",
    provenBy: "src/shared/lib/connectors/machine-approvals.test.ts",
    note: "Connector and round allowances on this Mac, keyed inside by absolute folder path; never in the vault, because the folder travels and consent must not",
  },
  {
    key: "ontology-atlas:agent-choices",
    kind: "storage",
    scope: "global",
    file: "src/features/agent-talk/model/session-choices/remembered-choices.ts",
    provenBy: "src/features/agent-talk/model/session-choices/remembered-choices.test.ts",
    note: "The chat tool and model last chosen, keyed inside by absolute folder path, and those of each conversation, by its id; a convenience of this Mac that an unknown tool or model simply ignores",
  },
  {
    key: "ontology-atlas:machine-approvals-change",
    kind: "event",
    scope: "global",
    note: "An allowance changed; the panels and the rounds clock re-read (shared/lib/connectors/machine-approvals.ts)",
  },
  { key: "ontology-atlas:locale", kind: "storage", scope: "global", note: "display language" },
  { key: "ontology-atlas:local-endpoint", kind: "storage", scope: "global", note: "local LLM endpoint" },
  // Which brain Compile runs on when this computer offers both. A machine preference
  // like the chat width, not a fact about the folder: the same choice should hold when
  // the person opens another folder on the same computer.
  { key: "ontology-atlas:compile-brain", kind: "storage", scope: "global", note: "which side to run compilation on" },
  { key: "ontology-atlas:git-project-tabs:v1", kind: "storage", scope: "global", note: "which listed folders have a tab on Git, by path, and their order; a folder taken off the list leaves it" },
  { key: "ontology-atlas:launch-folder:v1", kind: "storage", scope: "global", note: "which folder the app opens at launch" },
  { key: "ontology-atlas:closing:v1", kind: "storage", scope: "global", note: "whether closing the window keeps Atlas in the menu bar" },
  { key: "demo:audience-plain:v1", kind: "storage", scope: "global", note: "plain-language register preference" },
  { key: "ontology-atlas:audience-plain-by-folder:v1", kind: "storage", scope: "global", file: "src/shared/lib/preferences/audience-preference.ts", note: "View mode (General or Developer) per folder, one map keyed by the folder's identity; the example keeps its mode in memory" },
  { key: "demo:left-panel-collapsed:v2", kind: "storage", scope: "global", note: "left panel collapsed preference" },
  { key: "demo:index-panel-collapsed:v1", kind: "storage", scope: "global", file: "src/shared/lib/preferences/index-panel-preference.ts", note: "INDEX collapsed preference" },
  { key: "demo:sigma-hub-rail-open:v1", kind: "storage", scope: "global", note: "hub rail open preference" },
  { key: "demo:docs-vault:list-collapsed", kind: "storage", scope: "global", note: "document list collapsed preference" },
  { key: "demo:first-run-starter-dismissed:v1", kind: "storage", scope: "global", note: "first-run card, one time only (session)" },

  // Things that *define* the scope (they are the answer to "which vault")
  { key: "docs-vault:current-handle", kind: "storage", scope: "global", note: "IndexedDB: current vault handle" },
  { key: "docs-vault:fs-handle:", kind: "storage", scope: "global", note: "IndexedDB store prefix: vault handle storage" },
  { key: "docs-vault:fs-handle:recent", kind: "storage", scope: "global", note: "IndexedDB: recent vault handles" },

  // One-shot intent handed from one screen to the next (session)
  { key: "demo:open-search", kind: "storage", scope: "global", note: "session: intent to open the search palette" },
  { key: "ontology-atlas:route-focus-intent", kind: "storage", scope: "global", note: "session: focus target after a route change" },
  { key: "ontology-atlas:settings-locale-focus", kind: "storage", scope: "global", note: "session: focus on the language field of the settings sheet" },
  { key: "ontology-atlas:agent-chat-intent:pending", kind: "storage", scope: "global", note: "session: runner id handed from the agent destination to the map chat dock" },
  { key: "ontology-atlas:work-status:seen-finishes", kind: "storage", scope: "global", note: "session: the ends of agents already looked at, kept through a page reload" },
  { key: "ontology-atlas:work-status:session-numbers", kind: "storage", scope: "global", note: "session: the number of each agent session, kept through a page reload" },
  { key: "ontology-atlas:terminal-theme:v1", kind: "storage", scope: "global", note: "the colours of every terminal on this computer" },
  { key: "ontology-atlas:terminal-font:v1", kind: "storage", scope: "global", note: "the letters of every terminal on this computer" },
  { key: "ontology-atlas:terminal-text-size:v1", kind: "storage", scope: "global", note: "the text size of every terminal on this computer" },
  { key: "ontology-atlas:terminal-copy-on-select:v1", kind: "storage", scope: "global", note: "whether selecting in a terminal copies" },
  { key: "ontology-atlas:terminal-line-spacing:v1", kind: "storage", scope: "global", note: "how far apart the lines of every terminal stand" },
  { key: "ontology-atlas:terminal-cursor:v1", kind: "storage", scope: "global", note: "the cursor's shape in every terminal" },
  { key: "ontology-atlas:terminal-cursor-blinks:v1", kind: "storage", scope: "global", note: "whether the cursor of every terminal blinks" },
  { key: "ontology-atlas:terminal-scrollback:v1", kind: "storage", scope: "global", note: "how many lines a terminal keeps above its screen" },
  { key: "ontology-atlas:start-ticket:v1", kind: "storage", scope: "global", note: "whether Atlas writes a ticket as a task starts" },
  { key: "ontology-atlas:work-report:v1", kind: "storage", scope: "global", note: "whether a new task is asked to report what it left out and did not check" },

  // Per-vault content — protected by an exact scope
  {
    key: "demo:change-baseline:v2:",
    kind: "storage",
    scope: "vault-scoped",
    scopedBy: "setChangeBaselineScope",
    file: "src/entities/knowledge-graph/lib/ontology-tree/changes/change-baseline-store.ts",
    provenBy: "src/entities/knowledge-graph/lib/ontology-tree/changes/change-baseline-store.test.ts",
    note: "Change baseline per folder, hashed per node; other folders' entries give way only when storage refuses a save",
  },
  {
    key: "demo:change-baseline:v1:",
    kind: "storage",
    scope: "vault-scoped",
    scopedBy: "setChangeBaselineScope",
    file: "src/entities/knowledge-graph/lib/ontology-tree/changes/change-baseline-store.ts",
    provenBy: "src/entities/knowledge-graph/lib/ontology-tree/changes/change-baseline-store.test.ts",
    note: "The first form: each folder's entry is converted once to its own v2 key, then removed",
  },
  {
    // Which proposed documents this person passed on. Per vault for the same reason as
    // every slot below: a refusal in one folder must not hide a candidate in another.
    // Deliberately **not** in the vault — it is a store of absences, and nothing in the
    // folder could ever contradict it (`declined-candidates.ts` says so in full).
    key: "atlas.library.declined:",
    kind: "storage",
    scope: "vault-scoped",
    scopedBy: "useVaultIdentityScope",
    file: "src/features/library/lib/sources/declined-candidates.ts",
    provenBy: "src/features/library/lib/sources/declined-candidates.test.ts",
    note: "candidate handed over from document search; a convenience that stays on this computer only",
  },
  {
    key: "atlas.map.hex-board.v1:",
    kind: "storage",
    scope: "vault-scoped",
    scopedBy: "useVaultIdentityScope",
    file: "src/views/home/model/map-canvas/hex-board-placement-store.ts",
    provenBy: "src/views/home/model/map-canvas/hex-board-placement-store.test.ts",
    note: "Hex board placement (append-only tile cells) per folder — view state, never meaning",
  },
  {
    key: "atlas.map.flat-rings.v1:",
    kind: "storage",
    scope: "vault-scoped",
    scopedBy: "useVaultIdentityScope",
    file: "src/views/home/model/map-canvas/flat-placed-store.ts",
    provenBy: "src/views/home/model/map-canvas/flat-placed-store.test.ts",
    note: "whether this folder's Flat map has settled before, so a reopened one draws its first part at once — view state, never meaning",
  },
  {
    key: "atlas.agentActivity.readAt:",
    kind: "storage",
    scope: "vault-scoped",
    scopedBy: "useVaultIdentityScope",
    file: "src/features/agent-activity/model/read-at-storage.ts",
    provenBy: "src/features/agent-activity/model/read-at-storage.test.ts",
    note: "notification \"seen up to here\"; the feed is per vault, so the threshold is per vault too",
  },

  // Per-vault content — protected only by the coarse scope (`vaultScopeKey`)
  //    Already-shipped storage locations; widening them orphans users' lists.
  //    The `FROZEN_COARSE_SCOPE_KEYS` paragraph above is the evidence.
  {
    key: "demo:docs-vault:pinned:v1:",
    kind: "storage",
    scope: "vault-scoped",
    scopedBy: "vaultScopeKey",
    file: "src/entities/docs-vault/lib/vault-scope-key.ts",
    provenBy: "src/entities/docs-vault/lib/vault-scope-key.test.ts",
    note: "pinned documents; the two samples share one spot (a known coarse scope)",
  },
  {
    key: "demo:docs-vault:recent:v2:",
    kind: "storage",
    scope: "vault-scoped",
    scopedBy: "vaultScopeKey",
    file: "src/entities/docs-vault/lib/vault-scope-key.ts",
    provenBy: "src/entities/docs-vault/lib/vault-scope-key.test.ts",
    note: "recent documents; same as above",
  },
  {
    key: "docsVault:openTabs:",
    kind: "storage",
    scope: "vault-scoped",
    scopedBy: "vaultScopeKey",
    file: "src/views/docs-vault/lib/doc-tabs/doc-tabs.ts",
    provenBy: "src/views/docs-vault/lib/doc-tabs/doc-tabs.test.ts",
    note: "open tabs; the caller passes recentKey (=vaultScopeKey) under the name `sourceKey`",
  },
  {
    key: "docsVault:activeTab:",
    kind: "storage",
    scope: "vault-scoped",
    scopedBy: "vaultScopeKey",
    file: "src/views/docs-vault/lib/doc-tabs/doc-tabs.ts",
    provenBy: "src/views/docs-vault/lib/doc-tabs/doc-tabs.test.ts",
    note: "active tab; same as above",
  },

  {
    key: "ontology-atlas:docs-vault-editor-draft:",
    kind: "storage",
    scope: "vault-scoped",
    scopedBy: "documentDraftScope",
    file: "src/entities/docs-vault/lib/editor-text.ts",
    provenBy: "src/entities/docs-vault/lib/editor-draft.test.ts",
    note: "editor draft, by the folder's full path; a shared one would save one project's words into another's file",
  },

  {
    key: "demo:change-baseline:v1",
    kind: "legacy",
    scope: "global",
    note: "global baseline from the era that did not know the vault; it cannot tell which vault it belongs to, so it is cleared once rather than read back",
  },
  {
    key: "atlas.agentActivity.readAt",
    kind: "legacy",
    scope: "global",
    note: "global read time from the era that did not know the vault; same as above",
  },

  // Event names (not storage — registered here because they share the namespace)
  { key: "ontology-atlas:agent-activity-read", kind: "event", scope: "global", note: "read-mark broadcast" },
  { key: "ontology-atlas:appearance-preference-change", kind: "event", scope: "global", note: "" },
  { key: "ontology-atlas:audience-preference-change", kind: "event", scope: "global", note: "" },
  { key: "ontology-atlas:chat-opened-wiki", kind: "event", scope: "global", file: "src/widgets/agent-talk-panel/ui/chat-markdown/ChatLink.tsx", note: "A link in the chat opened a Wiki page or source; a dock over the Wiki steps aside" },
  { key: "ontology-atlas:pictures-deleted", kind: "event", scope: "global", file: "src/shared/lib/agent-chat/pictures-deleted.ts", note: "Settings deleted the pictures of messages; conversations forget theirs" },
  { key: "ontology-atlas:preference-change", kind: "event", scope: "global", file: "src/shared/lib/preferences/preference-storage/define-preference.ts", note: "Same-tab change of a definePreference store" },
  { key: "ontology-atlas:open-settings", kind: "event", scope: "global", file: "src/shared/lib/keyboard/surface-requests.ts", note: "Request that a visible settings trigger open the sheet" },
  { key: "ontology-atlas:open-search", kind: "event", scope: "global", file: "src/shared/lib/keyboard/surface-requests.ts", note: "Request that the search palette open" },
  { key: "ontology-atlas:open-git-accounts", kind: "event", scope: "global", file: "src/shared/lib/keyboard/surface-requests.ts", note: "Request that the accounts at the end of the Git bar open" },
  { key: "ontology-atlas:close-surfaces", kind: "event", scope: "global", file: "src/shared/lib/keyboard/surface-requests.ts", note: "Request that open modal surfaces close, for an arrival from outside the app" },
  { key: "ontology-atlas:local-endpoint-change", kind: "event", scope: "global", note: "" },
  {
    key: "ontology-atlas:navigation-intent",
    kind: "event",
    scope: "global",
    note: "navigation start; the always-on rAF loop steps aside for the frame budget (shared/lib/navigation/navigation-intent.ts)",
  },
  { key: "ontology-atlas:secret-change", kind: "event", scope: "global", note: "" },
  {
    key: "ontology-atlas:connector-secret-change",
    kind: "event",
    scope: "global",
    note: "change in whether an external MCP connection tool token is held; panels on other screens read it again (shared/lib/connectors/tauri-connector-secrets.ts)",
  },
  { key: "ontology-atlas:agent-chat-intent", kind: "event", scope: "global", note: "agent to chat open request" },
  { key: "ontology-atlas:verify-edge-selected", kind: "event", scope: "global", note: "e2e verification hook" },
  { key: "ontology-atlas:verify-select-edge", kind: "event", scope: "global", note: "e2e verification hook" }
];

/**
 * **Knowingly unfixed today** — each row carries its reason.
 *
 * Why this list exists: naming what is unprotected is more honest than a gate that
 * claims everything is protected. A new violation is not on this list and therefore
 * fails immediately.
 */
const KNOWN_UNPROTECTED: Record<string, string> = {
};

/** A feature in a folder of its own needs no row here: its keys start with this and its id. */
const FEATURE_KEYS = "atlas.feature.";
const REPO_ROOT = join(__dirname, "..", "..", "..");

/**
 * The namespaces storage keys live in — every prefix this app uses. A key created
 * under a new prefix is invisible to the scanner, so such a key must widen this list
 * first.
 */
const KEY_NAMESPACE_SHAPE =
  /^(demo:|ontology-atlas:|atlas\.|atlas:|docs-vault:|docsVault:|app-update:|dev:|vault-open-guide:|library\.)[A-Za-z0-9:._$%{}-]*$/;
const TRANSLATION_NAMESPACE_LEAD = /\b(?:use|get)Translations\s*(?:<\s*|\(\s*)$/;

function sourceFiles(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      if (!/\.(ts|tsx)$/.test(entry.name)) continue;
      if (/\.(test|spec)\.tsx?$/.test(entry.name)) continue;
      if (path.includes("__tests__")) continue;
      files.push(path);
    }
  };
  walk(join(REPO_ROOT, "src"));
  walk(join(REPO_ROOT, "app"));
  return files;
}

/** An example string inside a comment is not a key — blanked out while preserving offsets. */
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, lead: string) =>
      lead + " ".repeat(m.length - lead.length));
}

function scanKeyLiterals(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of sourceFiles()) {
    const text = stripComments(readFileSync(file, "utf8"));
    const literal = /(["'`])([^"'`\n]*)\1/g;
    let match: RegExpExecArray | null;
    while ((match = literal.exec(text)) !== null) {
      const value = match[2];
      if (!KEY_NAMESPACE_SHAPE.test(value)) continue;
      if (TRANSLATION_NAMESPACE_LEAD.test(text.slice(Math.max(0, match.index - 40), match.index))) continue;
      const relative = file.slice(REPO_ROOT.length + 1);
      const paths = found.get(value) ?? [];
      if (!paths.includes(relative)) paths.push(relative);
      found.set(value, paths);
    }
  }
  return found;
}

const SCANNED = scanKeyLiterals();
const FEATURE_ID_BY_FOLDER = new Map(
  readdirSync(join(REPO_ROOT, "src/features"))
    .map((folder) => [folder, join(REPO_ROOT, "src/features", folder, "feature.ts")] as const)
    .filter(([, file]) => existsSync(file))
    .map(([folder, file]) => [`src/features/${folder}/`, /\bid: '([A-Za-z]+)'/.exec(readFileSync(file, "utf8"))?.[1]] as const),
);
const featureOf = (path: string) => [...FEATURE_ID_BY_FOLDER].find(([folder]) => path.startsWith(folder))?.[1];

/** A key from before its feature had a folder of its own, in the file there that takes it off the disk. */
const isFormerFeatureKey = (key: string, paths: readonly string[]) =>
  paths.every((path) => key.startsWith(`atlas.${featureOf(path)}.`) && readFileSync(join(REPO_ROOT, path), "utf8").includes("removeStoredText("));

const REGISTERED = new Map(STORAGE_KEY_REGISTRY.map((entry) => [entry.key, entry]));

describe("scope registry: URL query keys", () => {
  it("every query key of the map is registered", () => {
    const declared = new Set(Object.values(HOME_QUERY_KEYS));
    const registered = new Set(Object.keys(URL_KEY_REGISTRY));
    expect(declared.size, "if the HOME_QUERY_KEYS collection is empty the scope gate is void too").toBeGreaterThan(0);

    const unregistered = [...declared].filter((key) => !registered.has(key));
    expect(
      unregistered,
      "if you made a new query key, write global/vault-scoped in URL_KEY_REGISTRY").toEqual([]);
  });

  it("the registry has no dead line", () => {
    const declared = new Set<string>(Object.values(HOME_QUERY_KEYS));
    const dead = Object.keys(URL_KEY_REGISTRY).filter((key) => !declared.has(key));
    expect(dead, "a key that disappeared from HOME_QUERY_KEYS is removed from the registry too").toEqual([]);
  });

  it("the keys tagged place are the ones a reopened folder puts back", () => {
    const tagged = Object.entries(URL_KEY_REGISTRY)
      .filter(([, meta]) => meta.place)
      .map(([key]) => key)
      .sort();
    expect(tagged, "a new place key is stored by `last-place.ts` and tagged here, or neither").toEqual([...LAST_PLACE_KEYS].sort());
  });

  it("Rust accepts exactly the place keys the page stores", () => {
    const source = readFileSync(join(process.cwd(), "src-tauri/crates/granted-vault/src/last_place.rs"), "utf8");
    const list = /const PLACE_KEYS: \[&str; \d+\] = \[([^\]]*)\]/.exec(source)?.[1];
    expect(list, "`PLACE_KEYS` in last_place.rs is where this test reads Rust's list").toBeDefined();
    const rust = [...list!.matchAll(/"([^"]+)"/g)].map((match) => match[1]).sort();
    expect(rust, "`PLACE_KEYS` in last_place.rs and `LAST_PLACE_KEYS` in last-place.ts change together").toEqual([...LAST_PLACE_KEYS].sort());
  });

  /**
   * The tag must match the actual cleanup list. A mismatch leaves the registry saying
   * "protected" while the code clears nothing — precisely where a gate certifies a
   * defect.
   */
  it("the keys tagged vault-scoped are the cleanup list", () => {
    const tagged = Object.entries(URL_KEY_REGISTRY)
      .filter(([, meta]) => meta.scope === "vault-scoped")
      .map(([key]) => key)
      .sort();
    expect(tagged).toEqual([...VAULT_SCOPED_HOME_QUERY_KEYS].sort());
  });
});
describe("scope registry: persisted storage keys", () => {
    it("no key literal in code is missing from the registry", () => {
        const unregistered = [...SCANNED.entries()]
            .filter(([key, paths]) => !REGISTERED.has(key) && !key.startsWith(FEATURE_KEYS) && !isFormerFeatureKey(key, paths))
            .map(([key, paths]) => `${key}  (${paths.join(", ")})`);
        expect(unregistered, "if you made a new storage key/event, add one line to STORAGE_KEY_REGISTRY").toEqual([]);
    });
    /** `clearRetiredFeatureKeys` finds a feature's keys by this start alone, so any other key stays on the disk for good. */
    it("a feature that stands in one folder stores under its own id there, and nowhere else", () => {
        const misplaced = [...SCANNED].flatMap(([key, paths]) =>
            paths.filter((path) => {
                const id = featureOf(path);
                const own = id !== undefined && key.startsWith(`${FEATURE_KEYS}${id}.`);
                return key.startsWith(FEATURE_KEYS) ? !own : id !== undefined && REGISTERED.get(key)?.kind === "storage";
            }).map((path) => `${key}  (${path})`));
        expect(misplaced, `name it ${FEATURE_KEYS}<the feature's id>.<name>, in that feature's folder`).toEqual([]);
    });
    it("the registry has no dead line", () => {
        const dead = STORAGE_KEY_REGISTRY.filter((entry) => !SCANNED.has(entry.key)).map((entry) => entry.key);
        expect(dead, "a key that disappeared from code is removed from the registry too").toEqual([]);
    });
    it("the key really exists in the file the registry declares", () => {
        const misplaced: string[] = [];
        for (const entry of STORAGE_KEY_REGISTRY) {
            if (!entry.file)
                continue;
            const paths = SCANNED.get(entry.key) ?? [];
            if (!paths.includes(entry.file)) {
                misplaced.push(`${entry.key} → ${entry.file} (actual: ${paths.join(", ")})`);
            }
        }
        expect(misplaced).toEqual([]);
    });
    /**
     * **`vaultScopeKey` is not an exact scope.** Without this test the registry certifies
     * a key that collapses the two samples as "protected" — the gate approving the defect
     * it exists to block.
     */
    it("the coarse scope (vaultScopeKey) is allowed only in the four frozen places", () => {
        const offenders = STORAGE_KEY_REGISTRY.filter((entry) => entry.scopedBy === "vaultScopeKey" && !FROZEN_COARSE_SCOPE_KEYS.has(entry.key)).map((entry) => entry.key);
        expect(offenders, "vaultScopeKey lumps the two samples together as 'server'; new keys use vaultIdentityScope").toEqual([]);
    });
    /**
     * **The evidence of protection is a test.** Checking whether the scope function's
     * name appears in the source passed in a real measurement (see the
     * `StorageEntry.provenBy` comment). So each key names a test file asserting "a value
     * written in vault A is not visible in vault B", and this check only verifies that
     * file exists and really handles that key — what turns red on a revert is **that
     * test**, not this one.
     */
    it("a vault-scoped storage key names a test that locks it by behavior", () => {
        const unprotected: string[] = [];
        for (const entry of STORAGE_KEY_REGISTRY) {
            if (entry.kind !== "storage" || entry.scope !== "vault-scoped")
                continue;
            if (entry.key in KNOWN_UNPROTECTED)
                continue;
            if (!entry.scopedBy || !entry.provenBy) {
                unprotected.push(`${entry.key}: scopedBy/provenBy not declared`);
                continue;
            }
            // It must be a prefix — with no room for a scope suffix it cannot receive one.
            if (!entry.key.endsWith(":")) {
                unprotected.push(`${entry.key}: not a prefix, and there is no place to attach it`);
                continue;
            }
            let proof: string;
            try {
                proof = readFileSync(join(REPO_ROOT, entry.provenBy), "utf8");
            }
            catch {
                unprotected.push(`${entry.key}: test file ${entry.provenBy} does not exist`);
                continue;
            }
            if (!proof.includes(entry.key)) {
                unprotected.push(`${entry.key}: ${entry.provenBy} does not exercise this key`);
            }
        }
        expect(unprotected).toEqual([]);
    });
    it("a protected vault-scoped key uses the exact scope provider (excluding the four coarse places)", () => {
        const wrong = STORAGE_KEY_REGISTRY.filter((entry) => {
            if (entry.kind !== "storage" || entry.scope !== "vault-scoped")
                return false;
            if (entry.key in KNOWN_UNPROTECTED)
                return false;
            if (FROZEN_COARSE_SCOPE_KEYS.has(entry.key))
                return false;
            return !EXACT_SCOPE_PROVIDERS.includes(entry.scopedBy as (typeof EXACT_SCOPE_PROVIDERS)[number]);
        }).map((entry) => `${entry.key} (scopedBy=${entry.scopedBy})`);
        expect(wrong).toEqual([]);
    });
    it("each known but unfixed case is a registered vault-scoped key that still has no room for a scope", () => {
        for (const key of Object.keys(KNOWN_UNPROTECTED)) {
            expect(key.endsWith(":"), `${key} takes a scope now; name its proof in the registry and drop it here`).toBe(false);
            expect(REGISTERED.get(key)?.scope, `${key} must be in the registry as vault-scoped`).toBe("vault-scoped");
            expect(KNOWN_UNPROTECTED[key].length, `${key} has no reason`).toBeGreaterThan(10);
        }
    });
    it("old keys are not read back, only removed", () => {
        for (const entry of STORAGE_KEY_REGISTRY) {
            if (entry.kind !== "legacy")
                continue;
            for (const file of SCANNED.get(entry.key) ?? []) {
                const source = stripComments(readFileSync(join(REPO_ROOT, file), "utf8"));
                const readsIt = new RegExp(`getItem\\(\\s*["'\`]${entry.key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(source);
                expect(readsIt, `${file} reads back ${entry.key}`).toBe(false);
            }
        }
    });
});
