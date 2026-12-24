import ts from 'typescript';

// Bound once: a test's `ts.name` is looked up through the module and again among its 2,248 names,
// which for each node of every source file cost more than parsing them.
const { forEachChild } = ts;

/** Calls `visit` for `root` and everything in it, a node before its children. O(nodes). */
export function everyNode(root: ts.Node, visit: (node: ts.Node) => void): void {
  const step = (node: ts.Node) => {
    visit(node);
    forEachChild(node, step);
  };
  step(root);
}

/**
 * Calls the reader of each node's kind over `root` and everything in it, in the same order.
 * Most nodes have no reader, and one lookup says so where a chain of `ts.is...` asks for each kind.
 * O(nodes).
 */
export function eachNode(root: ts.Node, readers: ReadonlyMap<ts.SyntaxKind, (node: never) => void>): void {
  everyNode(root, (node) => readers.get(node.kind)?.(node as never));
}
