/**
 * The types the page writes by hand of what crosses to Rust or back.
 *
 * No file name tells them from a type only the page uses, so they are found from where something
 * crosses: a call that names a command of the old handler list, `invoke` whatever it is given, a
 * `Channel` and a `listen`. What such a call sends and answers crosses, and so does every type
 * those types name.
 *
 * A type in a generated file is nobody's hand. A head that says so is not enough: a test of the
 * Rust crates writes the file and names it, or it counts as written by hand.
 *
 * It does not see a type the page puts on an answer it asked for as `unknown`.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';

const TYPES = [ts.SyntaxKind.InterfaceDeclaration, ts.SyntaxKind.TypeAliasDeclaration, ts.SyntaxKind.EnumDeclaration];
const isDeclared = (node) => TYPES.includes(node.kind);
const holdsLiteral = (node) => ts.isTypeLiteralNode(node) || Boolean(ts.forEachChild(node, holdsLiteral));

/** The files of `texts` that Rust writes: by their head, and by the text of a Rust file that names them. */
export function generatedFiles(texts, rust) {
  // One Rust test writes the file of every feature, so it names the folder by a blank.
  const named = (file) => [file, file.replace(/^(src\/features\/)[^/]+(\/contract\.ts)$/, '$1{folder}$2')];
  return new Set([...texts].filter(([file, text]) => text.startsWith('// Generated from ') && rust.some((source) => named(file).some((name) => source.includes(`${name}"`)))).map(([file]) => file));
}

/** The page's shipped source as one program, with the compiler options the app is built with. */
export function pageProgram(root, files) {
  const { config } = ts.readConfigFile(path.join(root, 'tsconfig.app.json'), (file) => readFileSync(file, 'utf8'));
  const { options } = ts.parseJsonConfigFileContent({ ...config, include: [], files: [] }, ts.sys, root);
  return ts.createProgram(files.map((file) => path.join(root, file)), { ...options, noEmit: true });
}

/**
 * The names of the types `program` writes by hand that cross, sorted: a name two files declare is
 * there twice, as `Row` and `Row (2)`, and a type written in place is `{…} of <command>`. The types
 * of `generated`, paths from the repository's root, are left out.
 * O(calls + types reached).
 */
export function wireTypes(program, commands, generated) {
  const written = [...generated].map((file) => `/${file}`);
  // The typed client makes its own types from the generated ones, for every operation at once.
  const isByHand = (fileName) => !/\/node_modules\/|\/src\/shared\/lib\/atlas-client\//.test(fileName) && !written.some((file) => fileName.endsWith(file));
  const checker = program.getTypeChecker();
  const found = new Set();
  const inPlace = new Set();

  const reachSymbol = (symbol) => {
    const own = symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
    for (const declaration of own?.declarations ?? []) reachDeclaration(declaration);
  };
  const reachDeclaration = (declaration) => {
    const { fileName } = declaration.getSourceFile();
    if (found.has(declaration) || !isByHand(fileName)) return;
    if (ts.isTypeParameterDeclaration(declaration)) {
      if (declaration.constraint) reachNode(declaration.constraint);
    } else if (isDeclared(declaration)) {
      found.add(declaration);
      ts.forEachChild(declaration, reachNode);
    }
  };
  const reachNode = (node) => {
    if (ts.isTypeReferenceNode(node)) reachSymbol(checker.getSymbolAtLocation(node.typeName));
    if (ts.isExpressionWithTypeArguments(node)) reachSymbol(checker.getSymbolAtLocation(node.expression));
    ts.forEachChild(node, reachNode);
  };
  /** The declared types an inferred one is made of, not opening one that has a name. */
  const reachType = (type, seen = new Set()) => {
    if (!type || seen.has(type)) return;
    seen.add(type);
    const named = type.aliasSymbol ?? type.symbol;
    if (named?.declarations?.some((one) => isDeclared(one) || ts.isTypeParameterDeclaration(one))) reachSymbol(named);
    for (const part of [...(type.types ?? []), ...(type.aliasTypeArguments ?? []), ...(type.objectFlags & ts.ObjectFlags.Reference ? checker.getTypeArguments(type) : [])]) reachType(part, seen);
    if (type.symbol?.flags & ts.SymbolFlags.ObjectLiteral) for (const field of type.getProperties()) reachType(checker.getTypeOfSymbol(field), seen);
  };

  // A file without one of these words asks nothing of Rust, and reading each call of every file is most of the work.
  const mayCross = new RegExp(`\\bChannel\\b|\\blisten\\b|invoke\\b|\\b(?:${[...commands].join('|')})\\b`, 'i');
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile || !isByHand(file.fileName) || !mayCross.test(file.text)) continue;
    const visit = (node) => {
      if (ts.isNewExpression(node) && node.expression.getText(file) === 'Channel') node.typeArguments?.forEach(reachNode);
      if (ts.isCallExpression(node)) {
        const callee = node.expression.getText(file);
        // A helper may take the place of the folder before the command's name.
        const command = node.arguments.slice(0, 2).find((one) => ts.isStringLiteralLike(one) && commands.has(one.text))?.text;
        if (callee === 'listen') node.typeArguments?.forEach(reachNode);
        if (command || /(?:^|\.)invoke$/i.test(callee)) {
          node.typeArguments?.forEach(reachNode);
          if (node.typeArguments?.some(holdsLiteral)) inPlace.add(`{…} of ${command ?? node.arguments[0]?.getText(file)}`);
          reachType(checker.getTypeAtLocation(node));
          for (const argument of node.arguments) reachType(checker.getTypeAtLocation(argument));
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }

  const times = new Map();
  const names = [...found].map((one) => {
    const count = (times.get(one.name.text) ?? 0) + 1;
    times.set(one.name.text, count);
    return count === 1 ? one.name.text : `${one.name.text} (${count})`;
  });
  return [...names, ...inPlace].sort();
}
