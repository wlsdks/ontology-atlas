// Lets plain `node` import the app's TypeScript matchers read-only: the `@/` aliases of
// `tsconfig.base.json` and extensionless specifiers resolve to `.ts` files, which Node strips.
import { existsSync, statSync } from "node:fs";
import { dirname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repositoryRoot = resolvePath(dirname(fileURLToPath(import.meta.url)), "../../../../..");

const ALIASES = [
  ["@/app-providers/", "src/app/"],
  ["@/views/", "src/views/"],
  ["@/widgets/", "src/widgets/"],
  ["@/features/", "src/features/"],
  ["@/entities/", "src/entities/"],
  ["@/shared/", "src/shared/"],
  ["@/i18n/", "src/i18n/"],
  ["@/", ""],
];

function withExtension(path) {
  if (existsSync(path) && statSync(path).isFile()) return path;
  for (const candidate of [`${path}.ts`, join(path, "index.ts")]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

// The project barrel also exports React components, which plain `node` cannot load; the palette
// takes only `rankProjectMatches` from it, which this module defines.
const NARROWED = new Map([["@/entities/project", "src/entities/project/lib/match-projects.ts"]]);

export async function resolve(specifier, context, nextResolve) {
  const narrowed = NARROWED.get(specifier);
  if (narrowed) return { url: pathToFileURL(join(repositoryRoot, narrowed)).href, shortCircuit: true };
  const alias = ALIASES.find(([prefix]) => specifier.startsWith(prefix));
  if (alias) {
    const path = withExtension(join(repositoryRoot, alias[1], specifier.slice(alias[0].length)));
    if (path) return { url: pathToFileURL(path).href, shortCircuit: true };
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL) {
    const path = withExtension(resolvePath(dirname(fileURLToPath(context.parentURL)), specifier));
    if (path) return { url: pathToFileURL(path).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
