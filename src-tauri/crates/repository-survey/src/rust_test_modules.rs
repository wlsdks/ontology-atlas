//! The test modules a Rust file holds beside its product code. A survey reads the file without them,
//! so an address, a thread or a setting a test makes up is never one of the program's own.

use std::borrow::Cow;
use std::sync::LazyLock;

use regex::Regex;

use crate::enclosing_declarations::brace_delta;
use crate::js_pattern::js_regex;

static TEST_ATTRIBUTE: LazyLock<Regex> = LazyLock::new(|| js_regex(r"^\s*#\[cfg\(test\)\]"));
static ITEM_OR_BLANK: LazyLock<Regex> = LazyLock::new(|| js_regex(r"^\s*(?:#\[|//|$)"));
static MODULE_HEAD: LazyLock<Regex> =
    LazyLock::new(|| js_regex(r"^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+\w+\s*\{"));

/// `text` with every line of a `#[cfg(test)] mod` empty, so each other line keeps its number. One
/// pass over the lines, which carries the module's brace depth.
pub fn without_test_modules(text: &str) -> Cow<'_, str> {
    if !text.contains("#[cfg(test)]") {
        return Cow::Borrowed(text);
    }
    let mut product = String::with_capacity(text.len());
    let mut attribute_waits = false;
    let mut opened_at: Option<i64> = None;
    let mut depth: i64 = 0;
    for line in text.split_inclusive('\n') {
        if opened_at.is_none() {
            if TEST_ATTRIBUTE.is_match(line) {
                attribute_waits = true;
            } else if attribute_waits && !ITEM_OR_BLANK.is_match(line.trim_end()) {
                attribute_waits = false;
                if MODULE_HEAD.is_match(line) {
                    opened_at = Some(depth);
                }
            }
        }
        depth = (depth + brace_delta(line, false)).max(0);
        let Some(floor) = opened_at else {
            product.push_str(line);
            continue;
        };
        if line.ends_with('\n') {
            product.push('\n');
        }
        if depth <= floor {
            opened_at = None;
        }
    }
    Cow::Owned(product)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_test_module_is_emptied_and_the_lines_around_it_keep_their_numbers() {
        let text = "fn serve() {}\n#[cfg(test)]\n#[allow(dead_code)]\nmod tests {\n    fn t() {\n        app.get(\"/orders\", h);\n    }\n}\nfn after() {}\n";
        assert_eq!(
            without_test_modules(text),
            "fn serve() {}\n#[cfg(test)]\n#[allow(dead_code)]\n\n\n\n\n\nfn after() {}\n"
        );
    }

    #[test]
    fn a_test_only_item_that_is_no_module_and_a_module_in_its_own_file_stay() {
        for text in [
            "#[cfg(test)]\nfn only_in_tests() {}\nmod product {\n    fn a() {}\n}\n",
            "#[cfg(test)]\nmod tests;\nfn a() {}\n",
            "fn a() {}\n",
        ] {
            assert_eq!(without_test_modules(text), text);
        }
    }
}
