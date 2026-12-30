/**
 * Where untrusted input meets a capability. The command is the one every change runs
 * (`contracts.mjs`); these rows sort first, so a match says it also needs the code-reviewer's
 * `security` lens. `review-facts.mjs` reads the same patterns.
 */

import { fileURLToPath } from 'node:url';

import { appSource, areaCrates } from '../area-crates.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

export const rules = [
  {
    order: 436,
    command: 'pnpm test:contracts',
    reason: 'a security surface changed: every contract runs, and it lands only after one `code-reviewer` applies the `security` lens',
    matches: [
      /^mcp\/src\/index\.js$/,
      /^src-tauri\/crates\/mcp-server\/src\/.+\.rs$/,
      appSource(areaCrates(ROOT)),
      // What went from the app to a foundation crate: writes in an open folder and
      // the hash of what is copied, the home folder, terminal profiles, the server beside the app, what a program printed, where a command waits.
      /^src-tauri\/crates\/(?:confined-files\/src\/(?:copy_hashing|folder_entries)|machine-calls\/src\/(?:bundled_server|command_output|home|open_files|terminal_profiles)|actor-kit\/src\/blocking|command-pool\/src\/lib)\.rs$/,
      /^src-tauri\/capabilities\/.+\.json$/,
      /^src-tauri\/tauri(?:\.[a-z0-9-]+)?\.conf\.json$/,
      /^src-tauri\/Cargo\.lock$/,
      /^src\/shared\/lib\/(?:[a-z-]+\/)*tauri-[a-z0-9-]+\.ts$/,
      /^src\/shared\/lib\/library\/source-citation\.ts$/,
      /^src\/shared\/lib\/atlas-client\/call\.ts$/,
      /^src\/shared\/lib\/desktop-shell\/(?:cancellable-request|native-invoke)\.ts$/,
      /^src\/shared\/lib\/llm-connection\/source-briefing\.ts$/,
      /^src\/features\/library\/lib\/questions\/question-desk-brief\.ts$/,
      /^src\/shared\/lib\/(?:connectors\/mcp-install-link|failures\/report-webview-error)\.ts$/,
      /^src\/shared\/lib\/library\/source-text-client\.ts$/,
      /^src\/shared\/config\/site\/web-content-security-policy\.ts$/,
      /^src\/widgets\/app-settings-menu\/model\/outbound-paths\.ts$/,
      /^src\/entities\/vault-session\/model\/vault-provider\/TauriVault(?:Watch|History)Bridge\.tsx$/,
      /^src\/features\/(?:agent-talk|agent-install|mcp-connectors)\/model\/(?!.*\.test\.tsx?$).+\.tsx?$/,
      /^\.github\/(?:workflows|actions)\/.+\.ya?ml$/,
      /^pnpm-lock\.yaml$/,
      /^src\/shared\/lib\/connectors\/(?:machine-approvals(?:-format)?|connector-record)\.ts$/,
      /^src\/features\/library-rounds\/model\/round-schedule\.ts$/,
      /^\.claude\/settings\.json$/,
      /^(?:\.mcp\.json|\.codex\/(?:config\.toml|hooks\.json))$/,
      /^\.(?:claude|codex)\/hooks\/.+\.sh$/,
      /^scripts\/(?:desktop-release\/(?:build-updater-manifest|repack-macos-updater-archive|check-macos-release-secrets|build-macos-release-artifact)|download\/stage-hosted-updater-manifest|desktop\/sign-macos-app)\.mjs$/,
    ],
  },
  {
    order: 437,
    command: 'pnpm test:contracts',
    reason: 'a file that renders vault or agent text changed: every contract runs, the raw-sink ratchet among them',
    matches: [
      /^src\/features\/mcp-connectors\/ui\/(?!.*\.test\.tsx?$).+\.tsx?$/,
      /^src\/widgets\/agent-talk-panel\/(?!.*\.test\.tsx?$).+\.tsx?$/,
      /^src\/widgets\/vault-agent-panel\/(?!.*\.test\.tsx?$).+\.tsx?$/,
      /^src\/shared\/ui\/(?:chat-markdown|agent-dock|citation)\/(?!.*\.test\.tsx?$).+\.tsx?$/,
      /^src\/shared\/lib\/agent-chat\/markdown-blocks\.ts$/,
      /^src\/shared\/ui\/(?:document\/json-ld|ontology-node\/node-explanation-edit)\.tsx$/,
      /^src\/app\/document\/SiteDocument\.tsx$/,
      /^src\/widgets\/docs-vault\/ui\/(?:(?:DocsVaultBacklinks|DocsVaultEditor|DocsVaultViewer)\.tsx|(?:editor|viewer)\/(?!.*\.test\.tsx?$)[^/]+\.tsx?)$/,
      /^src\/widgets\/docs-vault\/lib\/(?:editor|viewer)\/(?!.*\.test\.ts$)[^/]+\.ts$/,
      /^src\/features\/project-edit\/ui\/MarkdownField\.tsx$/,
      /^src\/views\/gateway-doc\/ui\/GatewayDocPage\.tsx$/,
      /^src\/views\/library\/ui\/(?:LibraryPage\.tsx|library-page\/[^/]+\.tsx?|questions\/(?:AnswerSentence|LibraryQuestionDesk)\.tsx|questions\/desk\/[^/]+\.tsx?|(?:check-report|wiki)\/[^/]+\.tsx?)$/,
      /^src\/views\/library\/model\/.+\.tsx?$/,
      /^src\/shared\/lib\/library\/use-cited-passage\.ts$/,
      /^src\/views\/project-detail\/ui\/ProjectDetailPage\.tsx$/,
      /^src\/views\/work-status\/(?:ui\/work\/(?:answer\/PlanText|talk\/(?:TalkGroupRows|StepRows))\.tsx|model\/work\/plan-letters\.ts)$/,
      /^src\/views\/project-detail\/model\/project-lead\.ts$/,
      /^src\/views\/change-briefing\/ui\/sources\/OriginalSourceBody\.tsx$/,
      /^src\/widgets\/(?:analysis-workbench\/ui\/AnalysisWorkbench|full-detail\/ui\/FullDetail(?:BodyEdit)?)\.tsx$/,
      /^scripts\/lib\/check-rules\/security\.mjs$/,
      /^tests\/contract\/security\/security-surfaces\.contract\.test\.ts$/,
    ],
  },
];
