// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Streams {
    /** How many Claude Code sessions wait for the person in each repository they chose, as the menu bar knows it. */
    waiting_agents: { kind: 'stream'; input: WaitingAgentsInput; snapshot: WaitingAgentsNow; item: WaitingAgentsNow; code: never };
  }
}

export type RepositoryWaits = {
/**
 * The checkouts of this repository, and the folders the person chose in it.
 */
folders: Array<string>,
/**
 * The sessions that wait and that no question Atlas heard is of.
 */
sessions: number,
/**
 * The started tasks whose question Atlas heard and whose session waits in the list too.
 */
tasks: Array<string>, };

export type WaitingAgentsInput = Record<symbol, never>;

/**
 * Every repository of the folders the person chose, also where nobody waits: a folder belongs to the deepest
 * that holds it. Empty where nothing watches: without the menu bar item, with the session list switched
 * off, and on a system that has neither.
 */
export type WaitingAgentsNow = { repositories: Array<RepositoryWaits>, };
