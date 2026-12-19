//! Which lines of a file are workarounds, read from its syntax tree.
//!
//! Not built yet: every file classifies as holding none.

use crate::WorkaroundFinding;

/// The extensions the count reads.
const COUNTED_EXTENSIONS: [&str; 8] = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"];

/// Whether the count reads this repository-relative path (TypeScript or JavaScript).
pub fn is_counted_file(path: &str) -> bool {
    path.rsplit_once('.')
        .is_some_and(|(_, extension)| COUNTED_EXTENSIONS.contains(&extension))
}

/// The grammar that reads a counted file: TSX for `.tsx`, `.jsx` and plain JavaScript (which it
/// parses as written), TypeScript for the rest.
pub fn grammar(path: &str) -> tree_sitter::Language {
    let typescript = path
        .rsplit_once('.')
        .is_some_and(|(_, extension)| matches!(extension, "ts" | "mts" | "cts"));
    if typescript {
        tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into()
    } else {
        tree_sitter_typescript::LANGUAGE_TSX.into()
    }
}

/// The workarounds in one file's text, in line order. `path` is repository-relative and picks the
/// grammar.
pub fn classify_file(_path: &str, _source: &str) -> Vec<WorkaroundFinding> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn typescript_and_javascript_are_counted_and_nothing_else() {
        assert!(is_counted_file("src/a.tsx"));
        assert!(is_counted_file("scripts/b.mjs"));
        assert!(!is_counted_file("src-tauri/src/lib.rs"));
        assert!(!is_counted_file("Makefile"));
    }

    #[test]
    fn each_counted_file_parses_with_its_grammar() {
        for (path, source) in [
            ("a.ts", "const x: number = 1;"),
            ("b.tsx", "const y = <div />;"),
            ("c.js", "const z = () => null;"),
        ] {
            let mut parser = tree_sitter::Parser::new();
            parser.set_language(&grammar(path)).expect("grammar loads");
            let tree = parser.parse(source, None).expect("parses");
            assert!(!tree.root_node().has_error(), "{path} parsed with errors");
        }
    }
}
