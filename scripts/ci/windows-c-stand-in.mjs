#!/usr/bin/env node
/**
 * The C compiler, archiver and resource compiler that `pnpm rust:lint:windows` hands the build
 * scripts of the Windows target, so clippy can check that target from macOS or Linux without the
 * Microsoft C runtime headers. It compiles nothing: it answers the probes the `cc` and
 * `embed-resource` crates make and writes an empty file wherever an object, archive or resource
 * is asked for.
 *
 * A check never links, so those empty files are never read, and what a build script hands rustc
 * (`rustc-cfg`, `rustc-env`, generated Rust) does not depend on the compiled C
 * (docs/records/decisions/2026-12-16-windows-rust-lint-locally-fd86b59d-1070-4a3e-ae68-a3f6a1e32cfa.md).
 *
 * It refuses to run unless `ATLAS_WINDOWS_LINT_STAND_IN=1`, so it cannot leave empty libraries in a
 * build that links.
 */
import { closeSync, openSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STAND_IN_SWITCH = 'ATLAS_WINDOWS_LINT_STAND_IN';

/** The `llvm-rc` banner `embed-resource` looks for, with the option that skips its own preprocessor. */
const RESOURCE_COMPILER_BANNER = 'OVERVIEW: LLVM Resource Converter\n  /no-preprocess\n';
/** `cc` reads the compiler family from the expanded probe file; `"clang"` selects GNU-style flags. */
const CLANG_FAMILY_MARK = '#pragma message "clang"\n';

/**
 * What the stand-in does with `args`: `{ code, stdout, touch }`, `touch` listing the files to write
 * empty. Each case is one invocation the build scripts of the Windows target make.
 */
export function standInAnswer(args) {
  // embed-resource's probe of the resource compiler.
  if (args.length === 2 && args[0] === '-V' && args[1] === '/?') {
    return { code: 0, stdout: RESOURCE_COMPILER_BANNER, touch: [] };
  }
  // The resource compiler: `/fo <out.lib> ... -- <input.rc>`.
  const resourceOut = args.findIndex((arg) => arg.toLowerCase() === '/fo');
  if (resourceOut >= 0 && args[resourceOut + 1]) return { code: 0, stdout: '', touch: [args[resourceOut + 1]] };
  // The archiver, called as lib.exe is: `-out:<lib> -nologo <objects...>`.
  const archive = args.find((arg) => /^[-/]out:/i.test(arg));
  if (archive) return { code: 0, stdout: '', touch: [archive.slice('-out:'.length)] };
  // `cc` asks whether the compiler takes cl.exe flags; answering no keeps GNU-style `-o`.
  if (args.includes('-?')) return { code: 1, stdout: '', touch: [] };
  // Preprocessing: the family probe, or embed-resource expanding the resource script.
  if (args.includes('-E')) return { code: 0, stdout: CLANG_FAMILY_MARK, touch: [] };
  const touch = [];
  const output = args.indexOf('-o');
  if (output >= 0 && args[output + 1]) touch.push(args[output + 1]);
  for (const arg of args) if (arg.startsWith('-o') && arg.length > 2) touch.push(arg.slice(2));
  return { code: 0, stdout: '', touch };
}

function main(args, env) {
  if (env[STAND_IN_SWITCH] !== '1') {
    process.stderr.write(
      `windows-c-stand-in: compiles nothing and runs only under \`pnpm rust:lint:windows\` (${STAND_IN_SWITCH}=1)\n`,
    );
    return 2;
  }
  const answer = standInAnswer(args);
  for (const file of answer.touch) closeSync(openSync(resolve(file), 'w'));
  process.stdout.write(answer.stdout);
  return answer.code;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2), process.env);
}
