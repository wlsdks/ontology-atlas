import { API } from '@typescript/native/sync';
import type { Node } from '@typescript/native/ast';
import ts from 'typescript';

/** What the compiler says an expression can be. */
export interface FixedTexts {
  has: (file: string) => boolean;
  /** Every text `expression` of `file` can be, or null where its type is not a choice of fixed ones. */
  of: (file: string, expression: ts.Expression) => string[] | null;
  close: () => void;
}

const slashed = (file: string) => file.replaceAll('\\', '/');

/**
 * Opens the project of `config` in the compiler `pnpm typecheck` runs, which loads `src` in a fraction of a second
 * where `ts.createProgram` takes seconds. Its tree is its own, so an expression parsed here is found again by place.
 * `files` stand in for the disk. Close it: it is a process.
 */
export function openFixedTexts(config: string, files?: Record<string, string>): FixedTexts {
  const api = new API({ cwd: process.cwd() });
  try {
    const snapshot = api.createSnapshot({ openProjects: [slashed(config)], ...(files ? { fileSystem: { kind: 'layer', files: Object.fromEntries(Object.entries(files).map(([file, text]) => [slashed(file), text])) } } : {}) });
    const [project] = snapshot.getProjects();
    if (!project) throw new Error(`no project at ${config}`);
    const { checker, program } = project;
    const known = new Set<string>(program.getSourceFileNames());
    const nodeAt = (file: string, { pos, end }: ts.Expression): Node => {
      let found: Node | undefined;
      const look = (node: Node): void => {
        if (found || node.pos > pos || node.end < end) return;
        if (node.pos === pos && node.end === end) found = node;
        else node.forEachChild(look);
      };
      look(program.getSourceFile(file)!);
      if (!found) throw new Error(`${file} has no expression at ${pos}`);
      return found;
    };
    return {
      has: (file) => known.has(slashed(file)),
      of: (path, expression) => {
        const file = slashed(path);
        // The last name of `a.b.c` has the type of the whole, and asking by place fetches no tree.
        const type = ts.isIdentifier(expression) || ts.isPropertyAccessExpression(expression)
          ? checker.getTypeAtPosition(file, expression.end - 1)
          : checker.getTypeAtLocation(nodeAt(file, expression));
        if (!type) return null;
        const texts: string[] = [];
        for (const member of type.isUnionType() ? type.getTypes() : [type]) {
          if (!member.isStringLiteralType()) return null;
          texts.push(member.value);
        }
        return texts;
      },
      close: () => api.close(),
    };
  } catch (error) {
    api.close();
    throw error;
  }
}
