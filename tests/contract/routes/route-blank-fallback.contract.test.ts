import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The prerender bakes the nearest Suspense fallback into a page's HTML, so a `null` fallback leaves an empty
 * body. Entry-route fallbacks must carry content.
 */

const SCAN_DIRS = [join(process.cwd(), "src"), join(process.cwd(), "scripts/web/site")];

/**
 * `RouteLoadingFallback` is the default, `MapEntryPending` serves `/topology` and
 * `GatewayEntryFallback` serves `/`, which hands a browser on to `/download`. The latter two must say different things.
 */
const APPROVED_FALLBACKS = ["RouteLoadingFallback", "MapEntryPending", "GatewayEntryFallback"] as const;

/**
 * A boundary that holds hydration on purpose has no fallback to show: React keeps the server's HTML
 * for a dehydrated boundary that suspends, so the page stays as exported. `AppAddressFaces` is that
 * boundary: a plain browser keeps the app's screen as inert HTML under the app-only page.
 */
const HYDRATION_HOLDS = [
  join("src", "app", "providers", "AppAddressFaces.tsx"),
  // The wrapper itself: its `fallback={null}` is the point, and where it may stand is checked below.
  join("src", "shared", "ui", "fallbacks", "silent-suspense.tsx"),
  // A listed feature adds to a screen that is already drawn, and is never a screen itself.
  join("src", "shared", "ui", "features", "feature-part.tsx"),
  // The not-found and error screens load as one chunk with their own words, and stand where the loading
  // picture of `index.html` or the screen they replace already is; they cannot read the workbench's messages.
  join("src", "app", "routes", "__root.tsx"),
  join("src", "app", "routes", "$locale", "_app", "route.tsx"),
];

function collectTsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectTsxFiles(full, out);
      continue;
    }
    if (entry.endsWith(".tsx") && !entry.endsWith(".test.tsx")) out.push(full);
  }
  return out;
}

describe("blank-screen gate on route entry", () => {
  const files = SCAN_DIRS.flatMap((dir) => collectTsxFiles(dir));
  const suspenseFiles = files.filter(
    (p) =>
      readFileSync(p, "utf-8").includes("<Suspense") &&
      !HYDRATION_HOLDS.some((hold) => p.endsWith(hold)),
  );
  const rel = (p: string) => p.replace(process.cwd() + "/", "");

  it("finds the Suspense boundaries to scan", () => {
    expect(suspenseFiles.length).toBeGreaterThan(5);
  });

  it("no Suspense leaves its fallback as null", () => {
    const offenders = suspenseFiles.filter((p) =>
      /fallback=\{\s*null\s*\}/.test(readFileSync(p, "utf-8")),
    );
    expect(offenders.map(rel)).toEqual([]);
  });

  it("a file that uses Suspense uses only the approved shared fallback", () => {
    const offenders = suspenseFiles.filter((p) => {
      const source = readFileSync(p, "utf-8");
      return !APPROVED_FALLBACKS.some((name) => source.includes(name));
    });
    expect(offenders.map(rel)).toEqual([]);
  });

  it("a silent boundary wraps only a lazily loaded piece, never a screen's content", () => {
    // `<SilentSuspense>` shows nothing while its child loads, which is right for a control or overlay whose
    // chunk arrives after the screen is drawn, and a blank screen for anything that is the content.
    const users = files.filter((p) => readFileSync(p, "utf-8").includes("<SilentSuspense"));
    expect(users.length, "no silent boundary found; the check would idle").toBeGreaterThan(3);
    // A widget may load itself lazily: its `ui/lazy-*.ts` exports the piece under the widget's own name.
    const lazyWidgets = readdirSync(join(process.cwd(), "src/widgets")).flatMap((widget) => {
      const index = join(process.cwd(), "src/widgets", widget, "index.ts");
      if (!existsSync(index)) return [];
      return [...readFileSync(index, "utf-8").matchAll(/export \{ (\w+) \} from '\.\/ui\/lazy-/gu)].map((match) => `${match[1]} from ${widget}`);
    });
    const loadsItself = (child: string, source: string) =>
      lazyWidgets.some((piece) => {
        const [name, widget] = piece.split(" from ");
        return name === child && new RegExp(`import \\{[^}]*\\b${child}\\b[^}]*\\} from ["']@/widgets/${widget}["']`, "u").test(source);
      });
    // One piece for each language: `const Piece = PIECES[locale]`, where a builder in the same file makes every one with `lazy`.
    const isLazyByLocale = (child: string, source: string) => {
      const record = new RegExp(`const ${child} = (\\w+)\\[`, "u").exec(source)?.[1];
      const builder = record && new RegExp(`const ${record}: Record<AppLocale, ReturnType<typeof (\\w+)>>`, "u").exec(source)?.[1];
      return Boolean(builder) && new RegExp(`const ${builder} = \\([^)]*\\) => lazy\\(`, "u").test(source);
    };
    const offenders = users.flatMap((p) => {
      const source = readFileSync(p, "utf-8");
      return [...source.matchAll(/<SilentSuspense>\s*<([A-Z]\w*)/gu)]
        .map((match) => match[1]!)
        .filter((child) => !new RegExp(`const ${child} = lazy\\(`, "u").test(source) && !loadsItself(child, source) && !isLazyByLocale(child, source))
        .map((child) => `${rel(p)}: ${child}`);
    });
    expect(offenders).toEqual([]);
  });

});
