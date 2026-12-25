//! The module names a source file brings in, in every language a vault describes: JavaScript and
//! TypeScript `import ... from '...'`, `import '...'`, `import('...')` and `require('...')` (the
//! whole text is read, never a line, because a multi-line `import {` ... `} from '...'` is the
//! common shape); Python `import a.b` and `from a.b import c`; Rust `use a::b` and `mod b`; Go's
//! quoted paths inside `import (...)`; C-family `#include`; Ruby `require`; PHP `use A\\B`
//! (grouped `use A\\{B, C}` too) and `require`, `include` and their `_once` forms.
//!
//! A witness for a declared dependency asks only whether a name is among these, so a name that
//! turns up elsewhere in the file (an identifier, a comment) never keeps an edge green.

use std::sync::LazyLock;

use regex::Regex;

fn pattern(text: &str) -> Regex {
    // The patterns are written here and checked by the tests below; none can fail to compile.
    Regex::new(text).expect("a specifier pattern of this module is a valid literal")
}

static QUOTED_PATTERNS: LazyLock<[Regex; 5]> = LazyLock::new(|| {
    [
        pattern(r#"(?-u:\b)from\s*['"]([^'"\n]+)['"]"#),
        pattern(r#"(?-u:\b)import\s*\(\s*['"]([^'"\n]+)['"]"#),
        pattern(r#"(?-u:\b)import\s+['"]([^'"\n]+)['"]"#),
        pattern(r#"(?-u:\b)require(?:_relative)?\s*(?:\(\s*)?['"]([^'"\n]+)['"]"#),
        pattern(
            r#"(?-u:\b)(?:require_once|include(?:_once)?)\s*(?:\(\s*)?(?:__DIR__\s*\.\s*)?['"]([^'"\n]+)['"]"#,
        ),
    ]
});
static RUST_DECLARATION: LazyLock<Regex> = LazyLock::new(|| {
    pattern(r"(?m)^[ \t]*(?:pub(?:\([^)\n]*\))?\s+)?(?:use|mod)\s+([\w:{}\s,]*?[\w:{},])\s*;")
});
static RUST_KEYWORD: LazyLock<Regex> = LazyLock::new(|| pattern(r"(?-u:\b)(?:use|mod)(?-u:\b)"));
/// A PHP name always holds a `\\`, so a Rust `use a;` is left to the declaration above.
static PHP_USE: LazyLock<Regex> = LazyLock::new(|| {
    pattern(r"(?m)^[ \t]*use\s+(?:function\s+|const\s+)?(\\?\w+(?:\\\w+)*\\(?:\w+|\{[\w\s,\\]*\}))")
});
static C_INCLUDE: LazyLock<Regex> =
    LazyLock::new(|| pattern(r#"(?m)^[ \t]*#\s*include\s*[<"]([^>"\n]+)[>"]"#));
/// Python `import a.b as c, d` and Java `import a.b.C` and `import static a.b.C.x`.
static DOTTED_IMPORT: LazyLock<Regex> = LazyLock::new(|| {
    pattern(
        r"(?m)^[ \t]*import\s+(?:static\s+)?([A-Za-z0-9_.]+(?:[ \t]+as[ \t]+\w+)?(?:[ \t]*,[ \t]*[A-Za-z0-9_.]+(?:[ \t]+as[ \t]+\w+)?)*)",
    )
});
static PYTHON_FROM: LazyLock<Regex> = LazyLock::new(|| {
    pattern(r"(?m)^[ \t]*from\s+([A-Za-z0-9_.]+)\s+import(?-u:\b)[ \t]*(\([^)]*\)|[^\n]*)")
});
static GO_IMPORT_BLOCK: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?m)^[ \t]*import\s*\(([^)]*)\)"));
static GO_NEXT_IMPORT: LazyLock<Regex> = LazyLock::new(|| pattern(r"\n[ \t]*import(?-u:\b)"));
static GO_QUOTED: LazyLock<Regex> = LazyLock::new(|| pattern(r#""([^"\n]+)""#));

/// Whether `line`, up to a statement, is a block comment's first line or one inside it, not ended.
fn is_open_block_comment(line: &str) -> bool {
    (line.starts_with("/*") || line.starts_with('*')) && !line.contains("*/")
}

/// Whether `after_hash`, what a line holds between its `#` and a statement, declares a private member
/// of a JavaScript class. No other line that starts with `#` is code here: a C `#include` has a
/// pattern of its own.
fn is_private_member(after_hash: &str) -> bool {
    let is_in_name = |letter: char| letter.is_alphanumeric() || letter == '_';
    let after_name = after_hash.trim_start_matches(is_in_name);
    after_name.len() < after_hash.len() && after_name.trim_start().starts_with(['=', '(', ';'])
}

/// Whether a comment opens the line that holds `at` and still runs there.
fn is_on_a_comment_line(text: &str, at: usize) -> bool {
    let before = text.get(..at).unwrap_or_default();
    let line = before.rsplit('\n').next().unwrap_or_default().trim_start();
    if let Some(after) = line.strip_prefix('#') {
        return !is_private_member(after);
    }
    line.starts_with("//") || is_open_block_comment(line)
}

/// The names of a Python import list, without `as` and what follows it, comments and brackets.
fn imported_names(list: &str) -> impl Iterator<Item = &str> {
    list.lines()
        .map(|line| line.split('#').next().unwrap_or_default())
        .flat_map(|line| line.split(','))
        .filter_map(|part| {
            part.trim_matches(|c: char| c.is_whitespace() || matches!(c, '(' | ')' | ';'))
                .split_whitespace()
                .next()
        })
        .filter(|name| *name != "*")
}

/// Every specifier `text` names, in the order the patterns find them.
pub fn module_specifiers(text: &str) -> Vec<String> {
    let mut found = Vec::new();
    for pattern in QUOTED_PATTERNS.iter() {
        for captures in pattern.captures_iter(text) {
            let is_code = captures
                .get(0)
                .is_some_and(|statement| !is_on_a_comment_line(text, statement.start()));
            found.extend(
                captures
                    .get(1)
                    .filter(|_| is_code)
                    .map(|specifier| specifier.as_str().to_string()),
            );
        }
    }
    for captures in RUST_DECLARATION.captures_iter(text) {
        // The captured run may not cross another `use` or `mod`: a statement that opens a second
        // one before its `;` is no declaration.
        if let Some(named) = captures
            .get(1)
            .filter(|named| !RUST_KEYWORD.is_match(named.as_str()))
        {
            found.push(named.as_str().to_string());
        }
    }
    for captures in PHP_USE.captures_iter(text) {
        found.extend(captures.get(1).map(|named| named.as_str().to_string()));
    }
    for captures in C_INCLUDE.captures_iter(text) {
        found.extend(captures.get(1).map(|header| header.as_str().to_string()));
    }
    for captures in DOTTED_IMPORT.captures_iter(text) {
        let modules = captures.get(1).map_or("", |modules| modules.as_str());
        found.extend(imported_names(modules).map(|module| module.replace('.', "/")));
    }
    for captures in PYTHON_FROM.captures_iter(text) {
        let module = captures.get(1).map_or("", |module| module.as_str());
        let module = module.replace('.', "/");
        let names = captures.get(2).map_or("", |names| names.as_str());
        // What `from a import b` brings in is a name of `a` or the module `a/b`.
        found.extend(imported_names(names).map(|name| format!("{module}/{name}")));
        found.push(module);
    }
    for block in GO_IMPORT_BLOCK.captures_iter(text) {
        let Some(body) = block.get(1).map(|body| body.as_str()) else {
            continue;
        };
        if GO_NEXT_IMPORT.is_match(body) {
            continue;
        }
        for quoted in GO_QUOTED.captures_iter(body) {
            found.extend(quoted.get(1).map(|path| path.as_str().to_string()));
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imports_of_every_language_are_found_by_name_and_other_mentions_are_not() {
        let text = "import {\n  a,\n} from './order/placement';\nconst b = require('pkg');\nuse crate::order::{place, cancel};\n#include <stdio.h>\nfrom pkg.data import image\nimport (\n \"fmt\"\n \"net/http\"\n)\n// order/other is only mentioned\n";
        let found = module_specifiers(text);
        for expected in [
            "./order/placement",
            "pkg",
            "crate::order::{place, cancel}",
            "stdio.h",
            "pkg/data",
            "fmt",
            "net/http",
        ] {
            assert!(
                found.iter().any(|name| name == expected),
                "{expected} in {found:?}"
            );
        }
        assert!(
            !found.iter().any(|name| name.contains("other")),
            "{found:?}"
        );
    }

    #[test]
    fn an_import_that_was_commented_out_brings_nothing_in() {
        let text = "// import { a } from './order'\n/* import b from './cart' */\n * import c from './seat'\n  # require 'gone'\n#require('gone-too')\n#$x = require 'gone.php';\n#old: import 'gone'\nimport d from './kept'; // was './order'\n";
        let found = module_specifiers(text);
        assert!(found.iter().any(|name| name == "./kept"), "{found:?}");
        for gone in ["order", "cart", "seat", "gone"] {
            assert!(!found.iter().any(|name| name.contains(gone)), "{found:?}");
        }
    }

    #[test]
    fn an_import_after_a_closed_comment_or_in_a_private_field_brings_its_module_in() {
        for text in [
            "/* eslint-disable import/first */ import { place } from './order'",
            " */ import { place } from './order'",
            "  #lazy = () => import('./order');",
            "  #open() { return import('./order'); }",
        ] {
            assert!(
                module_specifiers(text).iter().any(|name| name == "./order"),
                "{text}"
            );
        }
    }

    #[test]
    fn every_module_of_a_python_import_is_found_with_what_from_brings_in() {
        let found = module_specifiers(
            "import os, app.billing as b\nfrom app.services import (\n    refunds,  # money back\n    seats as s,\n)\nfrom . import ledger\nimport static org.shop.Order.place;\n",
        );
        for expected in [
            "os",
            "app/billing",
            "app/services",
            "app/services/refunds",
            "app/services/seats",
            "//ledger",
            "org/shop/Order/place",
        ] {
            assert!(
                found.iter().any(|name| name == expected),
                "{expected} in {found:?}"
            );
        }
    }

    #[test]
    fn php_uses_and_includes_are_found_and_a_class_name_in_code_is_not() {
        let text = "<?php\nuse App\\Services\\InventoryService;\nuse function App\\Helpers\\format_amount;\nuse App\\Models\\{Product, Location};\nrequire_once __DIR__ . '/../vendor/autoload.php';\ninclude 'views/layout.php';\n$s = RecipeService::GetInstance();\n";
        let found = module_specifiers(text);
        for expected in [
            "App\\Services\\InventoryService",
            "App\\Helpers\\format_amount",
            "App\\Models\\{Product, Location}",
            "/../vendor/autoload.php",
            "views/layout.php",
        ] {
            assert!(
                found.iter().any(|name| name == expected),
                "{expected} in {found:?}"
            );
        }
        assert!(
            !found.iter().any(|name| name.contains("Recipes")),
            "{found:?}"
        );
    }
}
