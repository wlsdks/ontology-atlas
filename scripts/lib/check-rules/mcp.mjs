/** The MCP server: the launcher, the stdio clients, registration, bundle, catalogue, and the goldens. */

export const rules = [
  { order: 30, command: 'pnpm test:mcp:rpc', reason: 'stdio integration harness lifecycle changed', matches: [/^scripts\/lib\/mcp-test-rpc(?:\.test)?\.mjs$/] },
  { order: 40, command: 'pnpm mcp:catalogue:check', reason: 'captured registry inputs changed', matches: [/^scripts\/data\/mcp-registry-snapshot\.json$/] },
  {
    order: 120,
    command: 'pnpm test:mcp:registration',
    reason: 'MCP source-checkout registration templates changed',
    matches: [/^\.mcp\.json(?:\.example)?$/, /^\.codex\/config\.toml$/],
  },
  {
    order: 130,
    // The ecosystem channel is two artifacts and one metadata entry, and the
    // pieces verify each other: the image's ownership label must repeat the
    // registry name, and the release must upload the exact artifact name the
    // entry points at. Editing any one piece alone is how that agreement breaks.
    command: 'pnpm test:mcp:bundle && pnpm mcp:registry:check',
    reason: 'the MCP ecosystem channel changed — bundle build, container image, registry entry, or release upload',
    matches: [
      /^scripts\/packaging\/(?:build-mcp-bundle|build-server-json)\.mjs$/,
      /^scripts\/lib\/packaging\/mcp-bundle\.mjs$/,
      /^scripts\/packaging\/mcp-bundle\.test\.mjs$/,
      /^mcp\/Dockerfile$/,
      /^mcp\/package\.json$/,
      /^\.github\/workflows\/(?:release-macos|build-release-files)\.yml$/,
    ],
  },
  {
    order: 135,
    // The gate measures the release program, so the build comes first in the same command. Any
    // crate the program links can grow it, so every crate selects it, as rule 460 does, with the
    // workspace manifest and lockfile that fix what it links and with which features.
    command: 'cargo build --release -p mcp-server --manifest-path src-tauri/Cargo.toml && pnpm mcp:program-size:check',
    reason: 'the Rust MCP program or its program-size gate changed; the release program must stay within its ceiling',
    matches: [
      /^scripts\/mcp\/program-size\//,
      /^scripts\/lib\/packaging\/mcp-binary\.mjs$/,
      /^src-tauri\/crates\/[^/]+\/(?:Cargo\.toml|build\.rs|src\/|surface\/)/,
      /^src-tauri\/Cargo\.(?:toml|lock)$/,
    ],
  },
  {
    order: 320,
    /*
     * The catalogue is committed data with a `--check` mode, exactly like the ACP registry beside
     * it: a hand edit to the generated file, or a curation change that was never regenerated, is
     * invisible in review and shows up as a row pointing at a package that does not exist. The
     * check regenerates and diffs, and runs the generator's own tests in the same breath.
     */
    command: 'pnpm mcp:catalogue:check',
    reason: 'the committed MCP connector catalogue or its generator changed',
    matches: [
      /^scripts\/registry-snapshots\/build-mcp-catalogue\.(?:mjs|test\.mjs)$/,
      /^src\/shared\/config\/mcp\/mcp-catalogue(?:\.generated)?\.ts$/,
    ],
  },
  {
    order: 450,
    command: 'pnpm test:mcp:unit',
    reason: 'the MCP launcher, its stdio clients, or the rebuild after a pull changed',
    matches: [
      /^mcp\/src\/index\.(?:js|test\.mjs)$/,
      /^mcp\/scripts\/[^/]+\.mjs$/,
      /^scripts\/mcp\/server-build\//,
      /^\.githooks\/post-(?:merge|checkout)$/,
    ],
  },
  {
    order: 460,
    // The goldens hold the answers every corpus case must give; the harness test proves the
    // comparison can still fail before the corpus is judged. The program it compares is the
    // input that changes most, so its sources select it too: every crate, not the program's own
    // list, so a crate it starts to link needs no edit here (`vault-index`, the one it does not
    // link today, costs a run), and the Cargo manifest and lockfile that fix what it links.
    command: 'pnpm mcp:differential:build && pnpm test:mcp:differential && pnpm mcp:differential',
    reason: 'the Rust MCP program, the differential harness, its corpus, its vaults, or its goldens changed',
    matches: [
      /^scripts\/mcp\/differential\//,
      /^tests\/differential\//,
      /^src-tauri\/crates\/[^/]+\/(?:Cargo\.toml|build\.rs|src\/|surface\/)/,
      /^src-tauri\/Cargo\.(?:toml|lock)$/,
    ],
  },
  {
    order: 1105,
    command: 'pnpm dogfood:walk',
    reason: 'MCP first-contact instructions changed; the walk checks every clause they must carry',
    matches: [/^src-tauri\/crates\/mcp-server\/surface\/(?:instructions\.txt|guides\.json)$/],
  },
];

export const escalations = [
  {
    order: 20,
    command: 'pnpm dogfood:walk',
    reason: 'MCP verification surface changed',
    matches: [/^mcp\//],
  },
];

export const directTests = {
  mcp: [
    ['mcp/scripts/json-rpc-lines.mjs', 'mcp/scripts/json-rpc-lines.test.mjs'],
    ['mcp/scripts/call-tool.mjs', 'mcp/scripts/call-tool.test.mjs'],
    ['mcp/scripts/package-metadata.mjs', 'mcp/scripts/package-metadata.test.mjs'],
  ],
};
