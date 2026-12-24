/**
 * The planned command that runs tests of `src-tauri/crates/source-rules`, and what a CI machine starts
 * for it: the program the plan job built (`scripts/ci/source-rules.mjs`). The plan, the report and a
 * person's own run keep the `cargo test` command, which says what is checked wherever it runs.
 */

/** Tests by name, as Cargo and `source-rules.mjs` take them. */
export const SOURCE_RULES_TEST = /^--test [a-z0-9_]+(?: --test [a-z0-9_]+)*$/;
const PLANNED = 'cargo test --manifest-path src-tauri/Cargo.toml -p source-rules ';
/** The tests that ask Cargo about the workspace or start Clippy, so their machine needs the toolchain. */
const ASKS_CARGO = /--test (?:family_boundary|one_build_of_the_app)\b/;

const testsOf = (command) => (command.startsWith(PLANNED) && SOURCE_RULES_TEST.test(command.slice(PLANNED.length)) ? command.slice(PLANNED.length) : null);

/** The command a runner starts for `command`: its own, or the handed programs where there are some. */
export function handedCommand(command, env) {
  const tests = env.ATLAS_SOURCE_RULES ? testsOf(command) : null;
  return tests === null ? command : `node scripts/ci/source-rules.mjs ${tests}`;
}

/** Whether `command` runs these tests and none of them starts Cargo once its program is handed over. */
export function needsNoCargo(command) {
  const tests = testsOf(command);
  return tests !== null && !ASKS_CARGO.test(tests);
}
