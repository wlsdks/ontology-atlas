import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const STYLES = join(process.cwd(), "app/styles");

/** Each custom property's first value in the product's stylesheets, the dark map every test draws. */
const VALUES = (() => {
  const values = new Map<string, string>();
  // The map's own parts first: a name one of them states is that one's, whatever another file says of it.
  const files = readdirSync(STYLES).filter((file) => file.endsWith(".css"));
  for (const file of ["map-graph-tokens.css", "tokens.css", "base-map-tokens.css", ...files]) {
    const css = readFileSync(join(STYLES, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/(--[\w-]+):\s*([^;}]+)[;}]/g)) if (!values.has(m[1]!)) values.set(m[1]!, m[2]!.trim());
  }
  return values;
})();

/** A custom property as the page reads it, every `var()` in it replaced, or "" for one no stylesheet states. */
export function productCssValue(name: string): string {
  const value = VALUES.get(name) ?? "";
  return value.replace(/var\((--[\w-]+)(?:,\s*([^)]*))?\)/g, (_, of: string, fallback?: string) => productCssValue(of) || fallback || "");
}

/** Every custom property the product states, for a document a test gives the product's look. */
export const productCssNames = (): Iterable<string> => VALUES.keys();
