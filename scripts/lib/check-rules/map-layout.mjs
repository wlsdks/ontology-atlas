/** The Flat map's layout program: the Vitest files that lay the map out with the app's Rust code. */

/**
 * The client tests lay the Flat map out through (`site-data layout`), and the crates whose change
 * changes its answers: a Vitest file reaching the client needs the program, which CI's unit lane
 * takes from the `Layout program` job, and a change to one of them reruns every such file, since
 * no import edge leads from a crate to a test. CI's planner and `checks:changed` both read these.
 */
export const LAYOUT_PROGRAM_CLIENT = 'scripts/design/look/layout-program.mjs';
/** The other client of the same program: a Vitest file reaching it asks Rust to read a text or to hold a folder. */
export const SOURCE_TEXT_CLIENT = 'scripts/design/look/source-text-program.mjs';
export const LAYOUT_CRATES = Object.freeze([/^src-tauri\/crates\/(?:map-layout|map-model|site-data)\//]);
export const LAYOUT_PROGRAM_SWEEP = `pnpm exec vitest related --run --passWithNoTests --exclude='tests/contract/**' ${LAYOUT_PROGRAM_CLIENT}`;

export const rules = [
  {
    command: LAYOUT_PROGRAM_SWEEP,
    reason: 'a crate the layout program is built from changed — rerun every Vitest file that lays the map out with it',
    matches: [...LAYOUT_CRATES],
  },
];
