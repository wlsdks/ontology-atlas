import type { Page } from "@playwright/test";
import { askAgentFileScan } from "../../scripts/design/look/agent-file-scan-program.mjs";
import { askServeProgram } from "../../scripts/design/look/source-text-program.mjs";
import { serveProjectSource } from "../../scripts/design/look/project-source-program.mjs";
import { answerFlatLayouts } from "./fake-layout-command";
import { fakeOperations } from "./fake-operations";
import { serveOpenFolderFromReads } from "./fake-open-folder";

import { seedFirstRunSeen } from "./first-run-seed";
import { pickedFolderOpens } from "./picked-folder-opens";

/**
 * **A repository with a harness, scanned by the app's own Rust.**
 *
 * The Harness tab reads dot directories, and the browser's File System Access API cannot see a dot
 * entry at all — so there is no way to exercise this view through OPFS the way the other vault
 * gates do. The installed app is a WKWebView running the same static export, so injecting the Tauri
 * runtime exercises the same code path (`desktop-shell-rail.spec.ts` established that reasoning).
 *
 * Two trees are served: the **vault** the person opened, and the **source repository** bound to its
 * one project. They are genuinely separate here because they are separate in life — Atlas's own
 * vault is `docs/ontology` inside the checkout — and a fixture that collapsed them would hide the
 * resolution step this screen depends on.
 *
 * The source tree is shaped around the failures this view exists to expose: a nested `AGENTS.md`
 * that Codex merges and Claude Code never loads, a declared skill pair whose two copies differ by
 * one byte, a hook whose script the config names and the disk does not have, and a Codex config
 * that repeats one script across three matchers.
 */

export const HARNESS_VAULT_ROOT = "/Users/probe/atlas-vault";
export const HARNESS_SOURCE_ROOT = "/Users/probe/storefront";
export const HARNESS_PROJECT_SLUG = "projects/storefront";

/** The commands the page reads the connected repository's agent files and experiment records with. */
export const HARNESS_SOURCE_COMMANDS = ["scan_agent_files", "read_harness_experiments", "read_harness_experiment_text"] as const;


function domainDoc(slug: string, title: string, capability: string, purpose: string): string {
  return ['---', `uid: ${fixtureUid(slug)}`, `slug: ${slug}`, 'kind: domain', `title: ${title}`, `capabilities: [${capability}]`, '---', '', '## Definition', purpose, ''].join('\n');
}

function capabilityDoc(slug: string, title: string, domain: string, path: string): string {
  return ['---', `uid: ${fixtureUid(slug)}`, `slug: ${slug}`, 'kind: capability', `title: ${title}`, `domain: ${domain}`, `path: ${path}`, '---', '', `${title}.`, ''].join('\n');
}

function fixtureUid(value: string): string {
  let hash = 2166136261;
  for (const character of value) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return `00000000-0000-4000-8000-${(hash >>> 0).toString(16).padStart(12, '0')}`;
}

/** The vault: one project node plus the sidecar binding that says where its source lives. */
const VAULT_FILES: Record<string, string> = {
  "projects/storefront.md": [
    "---",
    "kind: project",
    "slug: projects/storefront",
    "uid: 3f1c2f94-1d6a-4c0e-9f2b-8a7d6e5c4b3a",
    "title: Storefront",
    "---",
    "",
    "The shop.",
    "",
  ].join("\n"),
  "architecture/storefront-web.md": [
    "---",
    "architecture_schema: architecture-profile/v1",
    "profile_uid: 0a1b2c3d-4e5f-4a6b-8c9d-0e1f2a3b4c5d",
    "profile_slug: storefront-web",
    "project_uid: 3f1c2f94-1d6a-4c0e-9f2b-8a7d6e5c4b3a",
    "title: Storefront Web",
    "created_by: human",
    "patterns: [source-organization:feature-sliced-design]",
    "scope_paths: [app/**, src/**]",
    "exclude_paths: [**/*.test.ts, **/*.test.tsx, **/*.test.mjs, **/*.spec.ts]",
    "role_order: [routing, app, views, widgets, features, entities, shared]",
    "role_routing: [app/**]",
    "role_app: [src/app/**]",
    "role_views: [src/views/**]",
    "role_widgets: [src/widgets/**]",
    "role_features: [src/features/**]",
    "role_entities: [src/entities/**]",
    "role_shared: [src/shared/**]",
    "summary_routing: The entry point for each page address. It only names which screen to open and hands over; no logic lives here.",
    "summary_routing_ko: 각 주소가 들어오는 입구입니다. 어떤 화면을 열지 정해 넘기기만 하고, 로직은 여기 두지 않습니다.",
    "summary_app: What every screen shares from the start: theme, language, and the app-wide data every page expects to be ready.",
    "summary_app_ko: 모든 화면이 처음부터 함께 쓰는 것입니다. 테마, 언어, 그리고 모든 페이지가 준비돼 있다고 믿는 앱 전체 데이터입니다.",
    "summary_views: One module per screen a page can open, put together from the layers below.",
    "summary_views_ko: 열 수 있는 화면 하나마다 모듈 하나이며, 아래 계층을 조립해 만듭니다.",
    "summary_widgets: A large block a screen drops in whole, such as the map or the agent panel.",
    "summary_widgets_ko: 지도나 에이전트 패널처럼 화면이 통째로 가져다 쓰는 큰 블록입니다.",
    "summary_features: One thing a person does, such as opening a folder or writing a relation, with the state that action needs.",
    "summary_features_ko: 폴더 열기, 관계 쓰기처럼 사람이 하는 한 가지 행동과 그 행동에 필요한 상태입니다.",
    "summary_entities: A thing the product talks about, with its shape and the rules for reading and writing it.",
    "summary_entities_ko: 제품이 이야기하는 대상으로, 그 형태와 읽고 쓰는 규칙을 함께 담습니다.",
    "summary_shared: Basic parts anything may use: design tokens, UI pieces, small helpers, and types. It depends on nothing here.",
    "summary_shared_ko: 무엇이든 쓸 수 있는 기본 부품(토큰, UI 조각, 도우미 함수, 타입)이며, 여기 있는 어느 것에도 의존하지 않습니다.",
    "dependency_policy: lower-only",
    "dependency_usages: [value]",
    "evidence: [docs/ARCHITECTURE.md#fsd-layers, eslint.config.mjs]",
    "---",
    "",
    "# Storefront Web Architecture",
    "",
  ].join("\n"),
  /* Two ordinary areas with implementation paths, so the vault behind the Harness tab is a real ontology. */
  "domains/shop-front.md": [
    "---",
    "uid: 7a2b1c3d-4e5f-4061-8273-9a0b1c2d3e4f",
    "slug: domains/shop-front",
    "kind: domain",
    "title: Shop Front",
    "capabilities: [capabilities/cart]",
    "---",
    "",
    "## Definition",
    "What a shopper touches: the cart, the checkout and the receipt they keep.",
    "",
  ].join("\n"),
  "domains/shop-api.md": [
    "---",
    "uid: 8b3c2d4e-5f60-4172-9384-ab1c2d3e4f50",
    "slug: domains/shop-api",
    "kind: domain",
    "title: Shop API",
    "capabilities: [capabilities/orders]",
    "---",
    "",
    "## Definition",
    "The order service every storefront screen reads and writes through.",
    "",
  ].join("\n"),
  "capabilities/cart.md": [
    "---",
    "uid: 9c4d3e5f-6071-4283-a495-bc2d3e4f5061",
    "slug: capabilities/cart",
    "kind: capability",
    "title: Cart",
    "domain: domains/shop-front",
    "path: src/features/cart",
    "---",
    "",
    "The basket a shopper fills.",
    "",
  ].join("\n"),
  "capabilities/orders.md": [
    "---",
    "uid: ad5e4f60-7182-4394-b5a6-cd3e4f506172",
    "slug: capabilities/orders",
    "kind: capability",
    "title: Orders",
    "domain: domains/shop-api",
    "path: api/orders",
    "---",
    "",
    "Placing and reading one order.",
    "",
  ].join("\n"),
  "domains/design-system.md": domainDoc('domains/design-system', 'Design System and Interface Foundations', 'capabilities/design-system', 'Keeps interface values, controls and visual contracts coherent.'),
  "capabilities/design-system.md": capabilityDoc('capabilities/design-system', 'Design foundations', 'domains/design-system', 'src/shared/ui'),
  "domains/agent-runtime.md": domainDoc('domains/agent-runtime', 'Agent Runtime Coordination and External Tools', 'capabilities/agent-runtime', 'Coordinates coding agents and the tools they can use.'),
  "capabilities/agent-runtime.md": capabilityDoc('capabilities/agent-runtime', 'Agent runtime', 'domains/agent-runtime', 'src/features/agent-talk'),
  "domains/content-lifecycle.md": domainDoc('domains/content-lifecycle', '콘텐츠 수명 주기와 의미 검토', 'capabilities/content-lifecycle', 'Keeps authored meaning reviewable as source material changes.'),
  "capabilities/content-lifecycle.md": capabilityDoc('capabilities/content-lifecycle', 'Content lifecycle', 'domains/content-lifecycle', 'src/entities/docs-vault'),
  "domains/onboarding.md": domainDoc('domains/onboarding', '사용자 온보딩과 폴더 선택 경험', 'capabilities/onboarding', 'Helps a person choose and understand the folder they will work in.'),
  "capabilities/onboarding.md": capabilityDoc('capabilities/onboarding', 'Folder onboarding', 'domains/onboarding', 'src/features/vault-switch'),
  "domains/architecture-evidence.md": domainDoc('domains/architecture-evidence', 'Architecture Evidence and Conformance', 'capabilities/architecture-evidence', 'Explains architecture decisions and the evidence that supports them.'),
  "capabilities/architecture-evidence.md": capabilityDoc('capabilities/architecture-evidence', 'Architecture evidence', 'domains/architecture-evidence', 'src/views/architecture'),
  "domains/topology-review.md": domainDoc('domains/topology-review', '토폴로지 탐색 및 관계 검토 워크벤치', 'capabilities/topology-review', 'Supports graph exploration and review of recorded relationships.'),
  "capabilities/topology-review.md": capabilityDoc('capabilities/topology-review', 'Topology review', 'domains/topology-review', 'src/widgets/ontology-map'),
  ".ontology-atlas/project-sources.json": JSON.stringify({
    contractVersion: 1,
    bindings: [
      {
        projectSlug: HARNESS_PROJECT_SLUG,
        sourceId: "src-1",
        rootPath: HARNESS_SOURCE_ROOT,
        kind: "folder",
        boundAt: "2026-09-10T00:00:00.000Z",
      },
    ],
  }),
};

const OVERFLOW_VAULT_FILES: Record<string, string> = {
  "domains/library-automation.md": domainDoc('domains/library-automation', 'Library Automation and Scheduled Source Review', 'capabilities/library-automation', 'Schedules bounded document review while keeping evidence inspectable.'),
  "capabilities/library-automation.md": capabilityDoc('capabilities/library-automation', 'Library automation', 'domains/library-automation', 'src/entities/library-round'),
  "domains/release-integrity.md": domainDoc('domains/release-integrity', '릴리스 무결성과 설치 검증', 'capabilities/release-integrity', 'Keeps packaged artifacts attributable and verifiable.'),
  "capabilities/release-integrity.md": capabilityDoc('capabilities/release-integrity', 'Release integrity', 'domains/release-integrity', 'scripts'),
};

const SKILL_BODY = "# po-pass\n\nRoute the work.\n";

/** The source repository, with one deliberate divergence and one deliberate missing script. */
const SOURCE_FILES: Record<string, string> = {
  "package.json": JSON.stringify({
    name: "storefront",
    scripts: {
      dev: "next dev",
      // Names no path: runs over everything, so it belongs in the row above the areas.
      lint: "eslint",
      typecheck: "tsc --noEmit",
      "test:run": "vitest run",
      // A check script whose command names one path, shown as its declaration.
      "test:cart": "vitest run src/features/cart",
      "agents:check": "node .agents/check-instructions.mjs",
    },
  }),
  "AGENTS.md": "# Storefront\n\nCanonical contributor guide. Checkout rules live in docs/checkout.md.\n",
  "CLAUDE.md": "# CLAUDE.md\n\n@AGENTS.md\n",
  "src/AGENTS.md": "# src\n\nCodex merges this one root-down. Claude Code never auto-loads it.\n",
  // No `paths:`, so it reads as Always.
  ".claude/rules/forbidden.md": "# Forbidden\n",
  // A path-scoped rule, read as By path.
  ".claude/rules/cart.md": ['---', 'paths:', '  - "src/features/**"', '---', '', '# Cart rules', ''].join("\n"),
  ".claude/rules/a-very-long-outside-domain-mapping-identity.md": ['---', 'paths:', '  - "packages/not-recorded/**"', '---', '', '# Outside mapping declaration label', ''].join("\n"),
  "src/features/cart/index.ts": "export const cart = [];\n",
  "api/orders/index.ts": "export const orders = [];\n",
  "src/shared/ui/index.ts": "export const controls = [];\n",
  "src/features/agent-talk/index.ts": "export const agents = [];\n",
  "src/entities/docs-vault/index.ts": "export const docs = [];\n",
  "src/features/vault-switch/index.ts": "export const folders = [];\n",
  "src/views/architecture/index.ts": "export const architecture = [];\n",
  "src/widgets/ontology-map/index.ts": "export const map = [];\n",
  "src/entities/library-round/index.ts": "export const rounds = [];\n",
  "scripts/release-check.mjs": "export const release = true;\n",
  "api/AGENTS.md": "# api\n\nCodex merges this one root-down.\n",
  // Ordinary documents outside the harness, which the scan never opens.
  "docs/checkout.md": "# Checkout\n",
  "docs/forgotten.md": "# Nobody points at this\n",
  ".claude/skills/po-pass/SKILL.md": SKILL_BODY,
  // One byte apart from its declared twin: the drift the difference door opens.
  ".agents/skills/po-pass/SKILL.md": `${SKILL_BODY}\nDiverged line.\n`,
  ".claude/agents/chief.md": "# chief\n",
  ".agents/agents/chief.md": "# chief\n",
  ".claude/hooks/block-unsafe-git.sh": "#!/bin/sh\nexit 0\n",
  ".codex/hooks/block-unsafe-git.sh": "#!/bin/sh\nexit 0\n",
  ".codex/config.toml": 'default_permissions = "hardened"\n',
  // An anchored lane filter: the gate says which paths it runs for, so it lands in one area.
  ".githooks/pre-commit": "#!/bin/sh\nprintf '%s' \"$CHANGED\" | grep -qE '^src/' && pnpm lint\nexit 0\n",
  // What the repository asks a tool not to look at. Two products, two names, deliberately: the row
  // must not fold them into one, and `.aiexclude` belongs to Gemini Code Assist rather than the CLI.
  ".cursorignore": "secrets/**\n",
  ".geminiignore": "private/**\n",
  ".claude/settings.json": JSON.stringify({
    // The strongest gate a harness has, and the one no prose can talk around.
    permissions: { allow: ["Bash(pnpm test:*)"], deny: ["Read(./.env*)", "Read(./secrets/**)"], ask: [] },
    hooks: {
      PreToolUse: [
        {
          matcher: "Bash",
          hooks: [
            { type: "command", command: '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/block-unsafe-git.sh"' },
            // Named by the config, absent from the disk: the guard that fails in silence.
            { type: "command", command: '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/block-npm-publish.sh"' },
          ],
        },
      ],
    },
    // Indented as a person keeps it, so the detail's line numbers are the file's own.
  }, null, 2),
  ".codex/hooks.json": JSON.stringify({
    hooks: {
      PreToolUse: [
        { matcher: "Bash", hooks: [{ type: "command", command: "bash .codex/hooks/block-unsafe-git.sh" }] },
        { matcher: "exec_command", hooks: [{ type: "command", command: "bash .codex/hooks/block-unsafe-git.sh" }] },
        { matcher: "functions.exec_command", hooks: [{ type: "command", command: "bash .codex/hooks/block-unsafe-git.sh" }] },
      ],
    },
  }),
};

export const UNRESOLVED_HOOK_SOURCE: Record<string, string> = {
  ".claude/settings.json": JSON.stringify({
    hooks: { PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "npx prettier --write ." }] }] },
  }),
};

/** Both configs name no hook, so nothing is missing and the scripts on disk are unwired. */
export const HOOKLESS_SOURCE: Record<string, string> = {
  ".claude/settings.json": JSON.stringify({ permissions: { deny: ["Read(./.env*)"] } }),
  ".codex/hooks.json": JSON.stringify({ hooks: {} }),
};

export const MISSING_CODEX_HOOK_SOURCE: Record<string, string> = {
  ".codex/hooks.json": JSON.stringify({
    hooks: {
      PreToolUse: [
        { matcher: "Bash", hooks: [{ type: "command", command: "bash .codex/hooks/block-unsafe-git.sh" }] },
        { matcher: "Bash", hooks: [{ type: "command", command: "bash .codex/hooks/block-npm-publish.sh" }] },
      ],
    },
  }),
};

const CROWDED_SKILLS = Array.from({ length: 10 }, (_, index) => `skill-${String(index + 1).padStart(2, "0")}`);
const CROWDED_HOOKS = Array.from({ length: 20 }, (_, index) => `.claude/hooks/guard-${String(index + 1).padStart(2, "0")}.sh`);

export const CROWDED_SOURCE: Record<string, string> = {
  ...Object.fromEntries(
    CROWDED_SKILLS.flatMap((name) => [
      [`.claude/skills/${name}/SKILL.md`, `# ${name}\n`],
      [`.agents/skills/${name}/SKILL.md`, `# ${name}\n\nAdapted for Codex.\n`],
    ]),
  ),
  ...Object.fromEntries(CROWDED_HOOKS.map((path) => [path, "#!/bin/sh\nexit 0\n"])),
  ".claude/settings.json": JSON.stringify({
    hooks: {
      PreToolUse: [
        {
          matcher: "Bash",
          hooks: CROWDED_HOOKS.map((path) => ({ type: "command", command: `"\${CLAUDE_PROJECT_DIR:-.}/${path}"` })),
        },
      ],
    },
  }),
};

const scopedPages = new WeakSet<Page>();

/**
 * Installs the runtime before any application script runs. Everything lives inside the init
 * script's own scope: `addInitScript` serializes the function, so a module-level reference here
 * would be `undefined` in the page.
 */
export async function installHarnessRuntime(
  page: Page,
  options: {
    includeOverflowDomains?: boolean;
    sourceOverrides?: Record<string, string>;
    vaultOverrides?: Record<string, string>;
  } = {},
): Promise<void> {
  await seedFirstRunSeen(page);
  if (!scopedPages.has(page)) {
    scopedPages.add(page);
    await page.exposeFunction("__scanAgentFiles", askAgentFileScan);
    // Experiments' list, or with `file` that record's text, from the Rust the app runs.
    await page.exposeFunction("__harnessExperiments", ({ files, file }: { files: Record<string, string>; file: string | null }) =>
      file === null
        ? askServeProgram({ command: "read_harness_experiments", files })
        : askServeProgram({ command: "read_harness_experiment_text", files, file }),
    );
  }
  await page.addInitScript(
    (input: {
      vaultRoot: string;
      sourceRoot: string;
      vaultFiles: Record<string, string>;
      sourceFiles: Record<string, string>;
      projectSlug: string;
    }) => {
      const { vaultRoot, sourceRoot, vaultFiles, sourceFiles, projectSlug } = input;
      const mtime = Date.UTC(2026, 8, 10, 12, 0, 0);
      const callbacks = new Map<number, (event: { event: string; payload: unknown }) => void>();
      let nextCallback = 1;

      const trim = (value: unknown): string =>
        String(value ?? "").replace(/^\/+/, "").replace(/\/+$/, "");

      const treeFor = (rootPath: unknown): Record<string, string> | null => {
        const root = String(rootPath ?? "");
        if (root === vaultRoot) return vaultFiles;
        if (root === sourceRoot) return sourceFiles;
        return null;
      };

      type ScanAnswer = { ok: { scan: unknown; progress: unknown[] } } | { error: string };
      const scanOnce = (window as unknown as {
        __scanAgentFiles(request: { files: Record<string, string>; refused: Record<string, string>; excludedFolder: null }): Promise<ScanAnswer>;
      }).__scanAgentFiles;

      /**
       * `scan_agent_files` as the app answers it: each step on the page's channel, then the scan.
       * A spec may change what the page scans before it does: `window.__harnessSourceOverrides`
       * stands in for files, `window.__harnessRefused` names paths the app's read refuses, with
       * its code (`""` refuses the whole repository).
       */
      const answerScan = async (args: Record<string, unknown>): Promise<unknown> => {
        if (args.vaultPath !== vaultRoot || args.projectSlug !== projectSlug) {
          throw "harness-binding-ambiguous";
        }
        const asked = window as unknown as { __harnessSourceOverrides?: Record<string, string>; __harnessRefused?: Record<string, string> };
        const answer = await scanOnce({
          files: { ...sourceFiles, ...asked.__harnessSourceOverrides },
          refused: asked.__harnessRefused ?? {},
          excludedFolder: null,
        });
        if ("error" in answer) throw answer.error;
        const channel = args.progress as { id?: number } | undefined;
        const deliver = channel?.id === undefined ? undefined : (callbacks.get(channel.id) as unknown as ((raw: { message: unknown; index: number }) => void) | undefined);
        answer.ok.progress.forEach((message, index) => deliver?.({ message, index }));
        return answer.ok.scan;
      };

      /** Harness › Experiments' two commands, answered by the Rust the app runs over the same files. */
      const answerExperiments = async (args: Record<string, unknown>): Promise<unknown> => {
        if (args.vaultPath !== vaultRoot || args.projectSlug !== projectSlug) {
          throw "harness-binding-ambiguous";
        }
        const asked = window as unknown as {
          __harnessSourceOverrides?: Record<string, string>;
          __harnessExperiments(request: { files: Record<string, string>; file: string | null }): Promise<{ ok: unknown } | { error: string }>;
        };
        const answer = await asked.__harnessExperiments({
          files: { ...sourceFiles, ...asked.__harnessSourceOverrides },
          file: typeof args.file === "string" ? args.file : null,
        });
        if ("error" in answer) throw answer.error;
        return answer.ok;
      };

      const answer = (command: string, args: Record<string, unknown>): Promise<unknown> | null => {
        switch (command) {
          case "scan_agent_files":
            return answerScan(args);
          case "read_harness_experiments":
          case "read_harness_experiment_text":
            return answerExperiments(args);
          case "list_vault_directory": {
            const files = treeFor(args.rootPath);
            if (!files) return Promise.reject(new Error("unknown root"));
            const directory = trim(args.relativePath);
            const prefix = directory ? `${directory}/` : "";
            const entries = new Map<string, "file" | "directory">();
            let seen = false;
            for (const file of Object.keys(files)) {
              if (!file.startsWith(prefix)) continue;
              const rest = file.slice(prefix.length);
              if (!rest) continue;
              seen = true;
              const [name, child] = rest.split("/");
              entries.set(name, child ? "directory" : "file");
            }
            // The bridge throws on a path that is not there, and most repositories have no
            // `.cursor/rules`. The caller treats the rejection as an ordinary absence.
            if (!seen && directory !== "") return Promise.reject(new Error(`No such file or directory (os error 2): ${directory}`));
            return Promise.resolve([...entries].map(([name, kind]) => ({ name, kind })));
          }
          case "read_vault_text_file": {
            const files = treeFor(args.rootPath);
            if (!files) return Promise.reject(new Error("unknown root"));
            const path = trim(args.relativePath);
            if (!(path in files)) return Promise.reject(new Error(`No such file or directory (os error 2): ${path}`));
            return Promise.resolve({ text: files[path], lastModified: mtime });
          }
          case "read_vault_binary_file": {
            const files = treeFor(args.rootPath);
            if (!files) return Promise.reject(new Error("unknown root"));
            const path = trim(args.relativePath);
            if (!(path in files)) return Promise.reject(new Error(`No such file or directory (os error 2): ${path}`));
            const body = new TextEncoder().encode(files[path]);
            const stamped = new Uint8Array(8 + body.length);
            new DataView(stamped.buffer).setBigUint64(0, BigInt(mtime), true);
            stamped.set(body, 8);
            return Promise.resolve(stamped.buffer);
          }
          case "vault_path_exists": {
            const files = treeFor(args.rootPath);
            if (!files) return Promise.resolve(false);
            const path = trim(args.relativePath);
            if (args.kind === "directory") {
              return Promise.resolve(path === "" || Object.keys(files).some((f) => f.startsWith(`${path}/`)));
            }
            return Promise.resolve(path in files);
          }
          case "pick_vault_directory":
            return Promise.resolve(vaultRoot);
          case "hash_vault_files":
            return Promise.resolve(
              (args.relativePaths as string[]).map((relativePath) => ({ relativePath, hash: "0".repeat(64) })),
            );
          case "plugin:event|listen":
            return Promise.resolve(Number(args.handler));
          case "plugin:event|unlisten":
          case "start_vault_watch":
          case "ensure_vault_directory":
            return Promise.resolve(null);
          // No task was started here.
          case "started_work_list":
          case "started_work_lost":
            return Promise.resolve({ is: "done", value: [] });
          case "acp_detect_runtimes":
            return Promise.resolve([]);
          case "discover_mcp_connectors":
            return Promise.resolve({ servers: [], problems: [] });
          case "discover_source_candidates":
            return Promise.resolve({ candidates: [], truncated: false, unreadableRoots: [], walkedRoots: [] });
          case "mcp_bundled_server":
            return Promise.resolve({ path: `${vaultRoot}/mcp`, available: false, reason: "fixture" });
          case "git_probe":
            return Promise.resolve({ installed: false, version: null, path: null });
          case "secret_status":
            return Promise.resolve({ provider: args.provider, stored: false, last4: null });
          case "llm_audit_tail":
            return Promise.resolve([]);
          // An API-key agent turn opens the app's MCP bridge for its tools and lists the turn's undo
          // after it; this folder's bridge offers none and the turn changes nothing.
          case "vault_agent_tools":
            return Promise.resolve([]);
          case "vault_agent_tools_close":
            return Promise.resolve(null);
          case "agent_undo_changes":
            return Promise.resolve({ conversationId: args.conversationId, groups: [], unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [] });
          default:
            return null;
        }
      };

      (window as unknown as { isTauri?: boolean }).isTauri = true;
      (
        window as unknown as {
          __TAURI_INTERNALS__: {
            transformCallback(callback: (event: { event: string; payload: unknown }) => void): number;
            invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
          };
        }
      ).__TAURI_INTERNALS__ = {
        transformCallback(callback) {
          const id = nextCallback++;
          callbacks.set(id, callback);
          return id;
        },
        invoke(command, args = {}) {
          const result = answer(command, args);
          // An unknown command must reject rather than hang: a pending promise is
          // indistinguishable from a slow machine and would make the assertions below a lie.
          return result ?? Promise.reject(new Error(`unstubbed command: ${command}`));
        },
      };
      (
        window as unknown as { __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener(): void } }
      ).__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
      void callbacks;
    },
    {
      vaultRoot: HARNESS_VAULT_ROOT,
      sourceRoot: HARNESS_SOURCE_ROOT,
      vaultFiles: {
        ...VAULT_FILES,
        ...(options.includeOverflowDomains ? OVERFLOW_VAULT_FILES : {}),
        ...options.vaultOverrides,
      },
      sourceFiles: { ...SOURCE_FILES, ...options.sourceOverrides },
      projectSlug: HARNESS_PROJECT_SLUG,
    },
  );
  await fakeOperations(page, { project_start: () => ({ kind: "unread", why: "not-supported-here" }) });
  await pickedFolderOpens(page);
  await answerFlatLayouts(page);
  await serveOpenFolderFromReads(page);
  await serveProjectSource(page);
}

/** Opens the installed-app entry point and mounts the fixture vault through the native picker. */
export async function mountHarnessVault(page: Page): Promise<void> {
  await page.goto("/ko/?guides=off");
  await page.getByTestId("first-run-open").click();
  await page.getByTestId("app-nav-rail").waitFor({ timeout: 60_000 });
}

/**
 * The same vault before any repository is connected: the binding sidecar is absent until the page
 * writes it, and inspecting the opened folder answers with the Git repository that holds it.
 * `ownFiles` are the agent files the opened folder itself holds.
 */
export async function installUnboundHarnessRuntime(page: Page, ownFiles: Record<string, string> = {}): Promise<void> {
  await installHarnessRuntime(page);
  await page.addInitScript(
    ({ sourceRoot, sourceFiles, ownFiles }) => {
      const SIDECAR = ".ontology-atlas/project-sources.json";
      const internals = (window as unknown as {
        __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      }).__TAURI_INTERNALS__;
      const inner = internals.invoke.bind(internals);
      const written = new Map<string, string>();
      internals.invoke = (command, args = {}) => {
        const path = String((args as { relativePath?: unknown }).relativePath ?? "").replace(/^\/+/, "");
        switch (command) {
          case "scan_agent_files": {
            if (!(args as { ownFolder?: boolean }).ownFolder) break;
            if (written.has(SIDECAR)) return Promise.reject("harness-no-opened-project");
            type Scan = (asked: object) => Promise<{ ok: { scan: unknown } }>;
            const scan = (window as unknown as { __scanAgentFiles: Scan }).__scanAgentFiles;
            return scan({ files: ownFiles, refused: {}, excludedFolder: null }).then((answered) => answered.ok.scan);
          }
          case "inspect_project_source":
            return Promise.resolve({
              rootPath: sourceRoot,
              sourceId: "git:storefront",
              kind: "git",
              revision: "a".repeat(40),
              fingerprint: "b".repeat(64),
              dirty: false,
              truncated: false,
              files: sourceFiles,
            });
          case "write_vault_text_file":
            written.set(path, String((args as { content?: unknown }).content ?? ""));
            return Promise.resolve(null);
          case "read_vault_text_file":
            if (written.has(path)) return Promise.resolve({ text: written.get(path), lastModified: Date.now() });
            break;
          case "read_vault_binary_file":
            if (written.has(path)) {
              const body = new TextEncoder().encode(written.get(path));
              const stamped = new Uint8Array(8 + body.length);
              new DataView(stamped.buffer).setBigUint64(0, BigInt(Date.now()), true);
              stamped.set(body, 8);
              return Promise.resolve(stamped.buffer);
            }
            break;
          case "vault_path_exists":
            if (written.has(path)) return Promise.resolve(true);
            if (path === SIDECAR) return Promise.resolve(false);
            break;
          case "list_vault_directory":
            if (path === ".ontology-atlas" && !written.has(SIDECAR)) {
              return inner(command, args).then((entries) =>
                (entries as { name: string }[]).filter((entry) => entry.name !== "project-sources.json"),
              );
            }
            break;
        }
        if (path === SIDECAR) return Promise.reject(new Error(`No such file or directory (os error 2): ${path}`));
        return inner(command, args);
      };
    },
    { sourceRoot: HARNESS_SOURCE_ROOT, sourceFiles: Object.keys(SOURCE_FILES), ownFiles },
  );
  await serveProjectSource(page);
}
