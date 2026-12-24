/**
 * The Rust flags of an environment that can change what a build compiles to. The local program store
 * (`scripts/lib/program-store.mjs`) and the digest CI caches a program under (`program-inputs.mjs`)
 * both name a program by them. It starts nothing and reads no variable itself, because every browser
 * spec that asks for the `site-data` program reaches it.
 */
const RUST_FLAG_ENV = /^(?:RUSTFLAGS|CARGO_ENCODED_RUSTFLAGS|CARGO_PROFILE_\w+|CARGO_BUILD_\w+)$/;
/** How many crates compile at once, not what they compile to. */
const NOT_IN_BYTES = new Set(['CARGO_BUILD_JOBS']);

/** The flags `env` sets, as `[name, value]` in name order. */
export function rustFlags(env) {
  return Object.keys(env).filter((key) => RUST_FLAG_ENV.test(key) && !NOT_IN_BYTES.has(key)).sort().map((name) => [name, env[name]]);
}
