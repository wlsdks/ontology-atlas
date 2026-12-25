//! Which lines of a file are workarounds, read from its syntax tree: deferrals classified by
//! their callbacks ([`timer`]), swallowed failures ([`catch`]) and lint turned off
//! ([`comment`]), each family reading its rows of `shapes.json` ([`rules`]).
//!
//! One line counts once. A disable naming a rule that forbids the shape on the line it covers
//! counts as that shape, not also as `lintOff`; two shapes on one line count as the first.

mod catch;
mod comment;
pub mod rules;
mod spelled;
pub mod timer;
mod tree;

use std::collections::BTreeMap;

pub use timer::{Deferral, Legitimate, Verdict};

use crate::WorkaroundFinding;
use spelled::Spelled;

/// The extensions the count reads.
const COUNTED_EXTENSIONS: [&str; 8] = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"];

/// A finding's line is cut to this many characters.
const TEXT_LIMIT: usize = 160;

/// File-name parts that mark a test, spec or story (`a.test.ts`, `b.stories.tsx`).
const TEST_NAME_PARTS: [&str; 3] = [".test.", ".spec.", ".stories."];

/// Folders whose files are tests wherever they sit.
const TEST_FOLDERS: [&str; 5] = ["test", "tests", "__tests__", "spec", "e2e"];

/// Whether a folder of this name holds tests and nothing shipped.
pub(crate) fn is_test_folder(name: &str) -> bool {
    TEST_FOLDERS.contains(&name)
}

/// Whether the count reads this repository-relative path: shipped TypeScript or JavaScript.
/// Tests, specs, stories and test folders are left out, as the audits and the lint rules that
/// skip tests leave them out.
pub fn is_counted_file(path: &str) -> bool {
    let typed = path
        .rsplit_once('.')
        .is_some_and(|(_, extension)| COUNTED_EXTENSIONS.contains(&extension));
    let mut folders = path.split('/').rev().skip(1);
    let name = path.rsplit('/').next().unwrap_or(path);
    typed && !TEST_NAME_PARTS.iter().any(|part| name.contains(part)) && !folders.any(is_test_folder)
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

fn parse(path: &str, source: &str) -> Option<tree_sitter::Tree> {
    let mut parser = tree_sitter::Parser::new();
    parser.set_language(&grammar(path)).ok()?;
    parser.parse(source, None)
}

/// Every deferring call in one file's text with its verdict, counted or why not. The count reads
/// [`classify_file`]; this is what it decided per call, for the labelled fixtures.
pub fn deferrals(path: &str, source: &str) -> Vec<Deferral> {
    parse(path, source).map_or_default(|tree| timer::deferrals(path, tree.root_node(), source))
}

/// The workarounds in one file's text, in line order. `path` is repository-relative and picks the
/// grammar.
pub fn classify_file(path: &str, source: &str) -> Vec<WorkaroundFinding> {
    let spelled = Spelled::in_text(source);
    if spelled.nothing() {
        return Vec::new();
    }
    let Some(tree) = parse(path, source) else {
        return Vec::new();
    };
    let root = tree.root_node();
    // Line -> (shape, rule); the first shape on a line holds it.
    let mut lines: BTreeMap<u32, (String, Option<String>)> = BTreeMap::new();
    let deferrals = if spelled.timers {
        timer::deferrals(path, root, source)
    } else {
        Vec::new()
    };
    for deferral in deferrals {
        if let Verdict::Counted { shape, at } = deferral.verdict {
            for line in at {
                lines.entry(line).or_insert_with(|| (shape.clone(), None));
            }
        }
    }
    let catches = if spelled.catches {
        catch::hits(root, source)
    } else {
        Vec::new()
    };
    for hit in catches {
        lines.entry(hit.line).or_insert((hit.shape, None));
    }
    let disables = if spelled.comments {
        comment::hits(root, source)
    } else {
        Vec::new()
    };
    for hit in disables {
        let folded = hit.covers.is_some_and(|covered| {
            lines.get(&covered).is_some_and(|(shape, _)| {
                let folds = rules::fold_rules(shape);
                hit.rules.iter().any(|rule| folds.contains(rule))
            })
        });
        if folded {
            continue;
        }
        let rule = (!hit.rules.is_empty()).then(|| hit.rules.join(", "));
        lines.entry(hit.line).or_insert((hit.shape, rule));
    }
    let text: Vec<&str> = source.lines().collect();
    lines
        .into_iter()
        .map(|(line, (shape, rule))| WorkaroundFinding {
            shape,
            file: path.to_string(),
            line,
            text: line_text(&text, line),
            rule,
        })
        .collect()
}

/// The line, trimmed and cut to [`TEXT_LIMIT`] characters.
fn line_text(lines: &[&str], line: u32) -> String {
    let index = usize::try_from(line.saturating_sub(1)).unwrap_or(usize::MAX);
    lines
        .get(index)
        .map_or_default(|text| text.trim().chars().take(TEXT_LIMIT).collect())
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
    fn tests_specs_and_stories_are_not_counted() {
        for path in [
            "src/a.test.ts",
            "src/b.spec.tsx",
            "src/c.stories.tsx",
            "tests/e2e/map.spec.ts",
            "tests/fake-commands.ts",
            "test/helpers.js",
            "packages/cart/spec/support.ts",
            "src/widgets/x/__tests__/helper.ts",
        ] {
            assert!(!is_counted_file(path), "{path} counted");
        }
        assert!(is_counted_file("src/widgets/latest/model.ts"));
        assert!(is_counted_file("src/shared/lib/testing-mode.ts"));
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
