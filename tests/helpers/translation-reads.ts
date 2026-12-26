import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';

import { eachNode } from './parsed-source';

/**
 * Walks the import graph from some modules the way the bundler would and collects the message
 * namespaces the modules reached read. A named import follows only the re-exports it names, so a
 * barrel does not pull in every sibling it lists; `import()` follows the whole module, because a lazy
 * piece is still part of the screen that opens it. Each module reached contributes the namespaces of
 * its `useTranslations` calls, and with `headNamespaces` the `namespace: '<name>'` properties of the
 * route heads, which `PageTitle` reads.
 */

const ROOT = process.cwd();

// The app's project, not the root `tsconfig.json`: that one only lists the projects and resolves no `@/` path.
const config = ts.parseJsonConfigFileContent(
  ts.readConfigFile(path.join(ROOT, 'tsconfig.app.json'), ts.sys.readFile).config,
  ts.sys,
  ROOT,
);
const host = ts.createCompilerHost(config.options);
/*
 * One answer per specifier and directory: each walk asks again for the modules every screen shares, and an
 * uncached resolution probes the file system for each extension and `index` file every time.
 */
const resolutionCache = ts.createModuleResolutionCache(ROOT, (file) => file, config.options);

type Names = ReadonlySet<string> | 'all';

interface Edge {
  specifier: string;
  names: Names;
}

interface ModuleFacts {
  client: boolean;
  /** Imports the module's own code makes. */
  imports: Edge[];
  /** `export { a as b } from` — exported name to the imported one, per specifier. */
  reexports: { specifier: string; exported: string; imported: string }[];
  /** `export * from`. */
  starExports: string[];
  /** Whether anything beside re-exports and types lives here. */
  ownCode: boolean;
  namespaces: string[];
  /** `namespace: '<name>'` properties: the message a route head names for its title or description. */
  headNamespaces: string[];
  /** `useTranslations` calls whose namespace is not a literal, and `useMessages` calls. */
  unreadable: string[];
}

function resolve(specifier: string, from: string): string | null {
  const resolved = ts.resolveModuleName(specifier, from, config.options, host, resolutionCache).resolvedModule;
  if (!resolved || resolved.isExternalLibraryImport) return null;
  const file = resolved.resolvedFileName;
  if (!file.startsWith(ROOT) || file.endsWith('.d.ts') || !/\.[cm]?[jt]sx?$/.test(file)) return null;
  return file;
}

function namespaceOf(arg: ts.Expression | undefined): string | null {
  if (!arg) return '';
  if (ts.isStringLiteralLike(arg)) return arg.text;
  if (ts.isTemplateExpression(arg)) {
    // `topology.${key}` reads somewhere inside `topology`; the static head is the namespace.
    const head = arg.head.text;
    return head.includes('.') ? head.slice(0, head.lastIndexOf('.')) : null;
  }
  return null;
}

const factsCache = new Map<string, ModuleFacts>();

function factsOf(file: string): ModuleFacts {
  const cached = factsCache.get(file);
  if (cached) return cached;
  const text = readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const facts: ModuleFacts = {
    client: false,
    imports: [],
    reexports: [],
    starExports: [],
    ownCode: false,
    namespaces: [],
    headNamespaces: [],
    unreadable: [],
  };
  // Everything under `src/` ships to the browser.
  facts.client = path.relative(ROOT, file).startsWith(`src${path.sep}`);
  const translators = new Set<string>();
  const messageReaders = new Set<string>();

  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const clause = statement.importClause;
      if (clause?.isTypeOnly) continue;
      const specifier = statement.moduleSpecifier.text;
      if (specifier === 'use-intl' && clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const element of clause.namedBindings.elements) {
          const imported = (element.propertyName ?? element.name).text;
          if (imported === 'useTranslations') translators.add(element.name.text);
          if (imported === 'useMessages') messageReaders.add(element.name.text);
        }
      }
      let names: Names = 'all';
      if (clause && (!clause.namedBindings || ts.isNamedImports(clause.namedBindings))) {
        const named = new Set<string>();
        if (clause.name) named.add('default');
        if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
          for (const element of clause.namedBindings.elements) {
            if (!element.isTypeOnly) named.add((element.propertyName ?? element.name).text);
          }
        }
        if (named.size === 0) continue;
        names = named;
      }
      facts.imports.push({ specifier, names });
      continue;
    }
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier)) {
      if (statement.isTypeOnly) continue;
      const specifier = statement.moduleSpecifier.text;
      const clause = statement.exportClause;
      if (!clause) facts.starExports.push(specifier);
      else if (ts.isNamespaceExport(clause)) facts.reexports.push({ specifier, exported: clause.name.text, imported: '*' });
      else {
        for (const element of clause.elements) {
          if (element.isTypeOnly) continue;
          facts.reexports.push({ specifier, exported: element.name.text, imported: (element.propertyName ?? element.name).text });
        }
      }
      continue;
    }
    if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) continue;
    if (ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression)) continue;
    facts.ownCode = true;
  }

  const readers = new Map<ts.SyntaxKind, (node: never) => void>([
    [ts.SyntaxKind.CallExpression, (node: ts.CallExpression) => {
      const at = () => `${path.relative(ROOT, file)}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`;
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
        facts.imports.push({ specifier: node.arguments[0].text, names: 'all' });
      }
      if (ts.isIdentifier(node.expression) && translators.has(node.expression.text)) {
        const namespace = namespaceOf(node.arguments[0]);
        if (namespace === null) facts.unreadable.push(`${at()} useTranslations with a computed namespace`);
        else if (namespace === '') facts.unreadable.push(`${at()} useTranslations() reads the whole catalog`);
        else facts.namespaces.push(namespace);
      }
      if (ts.isIdentifier(node.expression) && messageReaders.has(node.expression.text)) {
        facts.unreadable.push(`${at()} useMessages() reads the whole catalog`);
      }
    }],
    [ts.SyntaxKind.PropertyAssignment, (node: ts.PropertyAssignment) => {
      if (ts.isIdentifier(node.name) && node.name.text === 'namespace' && ts.isStringLiteralLike(node.initializer)) {
        facts.headNamespaces.push(node.initializer.text);
      }
    }],
  ]);
  // Below its statements a module says nothing here but a lazy import, a read of messages or a head's namespace.
  if (translators.size > 0 || messageReaders.size > 0 || /\bimport\b[^'"]*\(|\bnamespace\b/.test(text)) eachNode(source, readers);
  factsCache.set(file, facts);
  return facts;
}

/** The `.tsx` modules below a route folder, tests left out. */
export function pageEntries(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return pageEntries(full);
    return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name) ? [full] : [];
  });
}

export interface TranslationReads {
  /** Each namespace as a call names it, such as `topology.canvas`. */
  namespaces: Set<string>;
  /** Reads the walk cannot name, each `file:line` and what it does. */
  unreadable: Set<string>;
  modules: number;
}

/** `drawnElsewhere`: modules the entries import and another place draws, which that place's walk reads. */
export function translationReads(entries: readonly string[], { headNamespaces = false, drawnElsewhere = new Set<string>() } = {}): TranslationReads {
  const visitedOwn = new Map<string, boolean>(); // file → visited as client
  const visitedNames = new Map<string, Set<string>>();
  const namespaces = new Set<string>();
  const unreadable = new Set<string>();
  const stack: { file: string; names: Names; client: boolean }[] = entries.map((file) => ({ file, names: 'all', client: false }));

  while (stack.length > 0) {
    const { file, names, client: inheritedClient } = stack.pop()!;
    const facts = factsOf(file);
    const client = inheritedClient || facts.client;
    const follow = (specifier: string, next: Names) => {
      const target = resolve(specifier, file);
      if (target && !drawnElsewhere.has(target)) stack.push({ file: target, names: next, client });
    };

    const ownWanted = names === 'all' || facts.ownCode;
    if (ownWanted && !(visitedOwn.has(file) && (visitedOwn.get(file) || !client))) {
      visitedOwn.set(file, client);
      if (client) {
        facts.namespaces.forEach((namespace) => namespaces.add(namespace));
        if (headNamespaces) facts.headNamespaces.forEach((namespace) => namespaces.add(namespace));
        facts.unreadable.forEach((issue) => unreadable.add(issue));
      }
      for (const edge of facts.imports) follow(edge.specifier, edge.names);
    }

    const seenKey = `${file}\0${client}`;
    const seen = visitedNames.get(seenKey) ?? new Set<string>();
    visitedNames.set(seenKey, seen);
    const wanted = names === 'all' ? null : [...names].filter((name) => !seen.has(name));
    if (wanted) wanted.forEach((name) => seen.add(name));
    if (names === 'all') {
      if (seen.has('*')) continue;
      seen.add('*');
    } else if (wanted!.length === 0) continue;

    const unmatched = new Set(wanted ?? []);
    for (const reexport of facts.reexports) {
      if (wanted && !wanted.includes(reexport.exported)) continue;
      unmatched.delete(reexport.exported);
      follow(reexport.specifier, reexport.imported === '*' ? 'all' : new Set([reexport.imported]));
    }
    for (const specifier of facts.starExports) {
      follow(specifier, names === 'all' ? 'all' : unmatched);
    }
  }
  return { namespaces, unreadable, modules: visitedOwn.size };
}

/** Drops a path whose ancestor is listed: the ancestor already carries it. */
export function minimalCover(paths: Iterable<string>): string[] {
  const unique = [...new Set(paths)];
  return unique.filter((p) => !unique.some((other) => p.startsWith(`${other}.`))).sort();
}

/** The message files a set of paths needs: one per top-level namespace. */
export function namespaceFiles(paths: Iterable<string>): string[] {
  return [...new Set([...paths].map((dotted) => dotted.split('.')[0]!))].sort();
}
