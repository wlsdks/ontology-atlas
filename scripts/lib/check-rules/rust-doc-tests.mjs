/** The libraries whose doc-tests are built and run, and the command that runs them. */

/**
 * Each library that builds doc-tests, with the workspace crates those doc-tests are written against:
 * a change there can make what must not compile compile. Every other library says `doctest = false`.
 */
export const DOC_TESTED = Object.freeze({
  'atlas-contract': ['act-door', 'iso-time', 'wire-shape'],
  'machine-calls': ['test-tempfile'],
});

/**
 * `RUSTC_BOOTSTRAP=1` makes stable rustdoc check the error code of a `compile_fail` block. It also
 * rebuilds every procedural macro, so these builds keep a target folder of their own.
 */
export const DOC_TEST_ENV = Object.freeze({ RUSTC_BOOTSTRAP: '1' });

/** The `cargo` command that runs the doc-tests of `crate`, without its environment. */
export function docTestCommand(crate) {
  return `cargo test --doc --manifest-path src-tauri/Cargo.toml --locked -p ${crate} --target-dir src-tauri/target/doc-tests`;
}

const environment = Object.entries(DOC_TEST_ENV).map(([name, value]) => `${name}=${value} `).join('');

/** One check rule per library of DOC_TESTED: nextest runs no doc-test, so `pnpm rust:test` passes without them. */
export const docTestRules = Object.entries(DOC_TESTED).map(([crate, against], index) => ({
  order: 378 + index,
  command: `${environment}${docTestCommand(crate)}`,
  reason: 'a crate whose doc-tests hold what must not compile changed — nextest runs no doc-test',
  matches: [new RegExp(`^src-tauri/crates/(?:${[crate, ...against].join('|')})/(?:src/.+\\.rs|Cargo\\.toml)$`)],
}));
