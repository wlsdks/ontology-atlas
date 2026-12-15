// Finds which source files import a given module, by resolving each import to a file rather than
// matching its text, so `./layout` in one folder is never mistaken for `./layout` in another.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const SOURCE_EXTENSIONS = [".ts", ".tsx", ".mts", ".mjs", ".js", ".jsx"];

/** `from "x"`, `import "x"`, `import("x")`, `export … from "x"`, `vi.mock("x")` and `require("x")`. */
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\bvi\.(?:mock|doMock|importActual)\s*\(\s*|\brequire\s*\(\s*)["']([^"']+)["']/g;

/** The repository file `specifier` names from `importer`, or `null` for a package or a missing file. */
function resolveImport(importer, specifier, root) {
  let base;
  if (specifier.startsWith("@/")) base = path.join(root, "src", specifier.slice(2));
  else if (specifier.startsWith(".")) base = path.resolve(path.dirname(path.join(root, importer)), specifier);
  else return null;
  const stem = base.replace(/\.(?:js|mjs)$/, "");
  const candidates = [base, ...SOURCE_EXTENSIONS.map((extension) => stem + extension), ...SOURCE_EXTENSIONS.map((extension) => path.join(base, `index${extension}`))];
  const found = candidates.find((candidate) => existsSync(candidate) && !candidate.endsWith(path.sep));
  return found ? path.relative(root, found).split(path.sep).join("/") : null;
}

/**
 * Every tracked source file under `folders` that imports one of `modules` (repository paths),
 * except those named in `allowed`, each with the modules it imports. O(source bytes).
 * @param {{ modules: readonly string[]; allowed?: readonly string[]; folders?: readonly string[]; root?: string }} options
 * @returns {{ importer: string; imports: string[] }[]}
 */
export function importersOf({ modules, allowed = [], folders = ["src", "tests", "scripts"], root = ROOT }) {
  const targets = new Set(modules);
  const skip = new Set(allowed);
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", ...folders], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter((file) => file && SOURCE_EXTENSIONS.includes(path.extname(file)) && !skip.has(file) && existsSync(path.join(root, file)));
  const found = [];
  for (const file of files) {
    const imports = new Set();
    for (const match of readFileSync(path.join(root, file), "utf8").matchAll(SPECIFIER)) {
      const resolved = resolveImport(file, match[1], root);
      if (resolved && targets.has(resolved)) imports.add(resolved);
    }
    if (imports.size > 0) found.push({ importer: file, imports: [...imports].sort() });
  }
  return found;
}
