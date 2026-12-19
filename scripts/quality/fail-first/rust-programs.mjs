import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, utimesSync } from 'node:fs';
import path from 'node:path';

import { restoreProgram } from '../../mcp/server-build/program-cache.mjs';
import { siteDataBuildInputs, siteDataProgramPath, siteDataRefusal } from '../../packaging/build-site-data.mjs';

/**
 * Gives the copy at `tree` the built Rust programs its tests start, each only when it was built
 * from exactly the sources the copy holds: the MCP program from the clone's shared store, the
 * `site-data` program from the caller's checkout. Nothing is compiled, so after a fix in those
 * sources a test that needs the old program stays unjudged instead of running on the mended one.
 */
export function placeRustPrograms(root, tree) {
  if (!existsSync(path.join(tree, 'src-tauri', 'Cargo.toml'))) return;
  restoreProgram(tree);
  if (siteDataRefusal(root) !== null || !sameInputs(root, tree)) return;
  const program = siteDataProgramPath(tree);
  mkdirSync(path.dirname(program), { recursive: true });
  copyFileSync(siteDataProgramPath(root), program, constants.COPYFILE_FICLONE);
  const now = new Date();
  utimesSync(program, now, now);
}

function sameInputs(root, tree) {
  const inputs = (checkout) => siteDataBuildInputs(checkout).map((file) => path.relative(checkout, file)).sort();
  const names = inputs(root);
  return names.join('\n') === inputs(tree).join('\n')
    && names.every((name) => readFileSync(path.join(root, name)).equals(readFileSync(path.join(tree, name))));
}
