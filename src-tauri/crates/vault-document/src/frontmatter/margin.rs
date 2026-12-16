//! Which frontmatter lines start a top-level key: one rule for the reader and for every scanner
//! that looks for a few keys without reading the rest.
//!
//! A line starts a top-level entry when no structural line above it is indented less: the left
//! margin, or the first key's column when every key is indented, as YAML reads a root mapping
//! (js-yaml, which gray-matter uses, and the `yaml` package agree). A line indented past the
//! margin belongs to the key above it, as YAML nests it.

use answer_format::whitespace::{is_whitespace, trim};

/// How many whitespace characters `text` starts with.
pub fn indentation(text: &str) -> usize {
    text.chars()
        .take_while(|character| is_whitespace(*character))
        .count()
}

/// Whether a line counts for the frontmatter's shape: it is neither blank nor a comment.
pub fn is_structural(text: &str) -> bool {
    let trimmed = trim(text);
    !trimmed.is_empty() && !trimmed.starts_with('#')
}

/// The frontmatter's margin, found one line at a time.
#[derive(Debug, Clone, Copy, Default)]
pub struct Margin {
    /// The least indentation of a structural line so far.
    least: Option<usize>,
}

impl Margin {
    /// `line` without its indentation when it starts a top-level entry, else `None`: a blank line,
    /// a comment, or a line indented under the one above it. Every line of the frontmatter must
    /// pass through, in order.
    pub fn top_level<'a>(&mut self, line: &'a str) -> Option<&'a str> {
        if !is_structural(line) {
            return None;
        }
        let depth = indentation(line);
        if self.least.is_some_and(|least| depth > least) {
            return None;
        }
        self.least = Some(depth);
        Some(line.trim_start_matches(is_whitespace))
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use proptest::prelude::*;

    use super::super::entry_line::read_entry;
    use super::*;
    use crate::Document;

    const PIECES: [&str; 22] = [
        "title: Top",
        "kind: k",
        "  title: Nested",
        "    kind: deep",
        "steps:",
        "  - id: a",
        "- id: b",
        "    - x",
        "notes: |",
        "  notes: |2",
        "      text: t",
        "  # c",
        "# c",
        "",
        "  slug: s",
        "\tuid: u",
        "labels:",
        "  en: Map",
        ": stray",
        "plain words",
        "  - item",
        "   ",
    ];

    /// The keys a line scanner finds with [`Margin`]; list items are no keys to it or the reader.
    fn scanned_keys(region: &str) -> BTreeSet<String> {
        let mut margin = Margin::default();
        region
            .lines()
            .filter_map(|line| margin.top_level(line))
            .filter_map(read_entry)
            .map(|entry| entry.key)
            .filter(|key| !key.starts_with('-'))
            .collect()
    }

    proptest! {
        #[test]
        fn the_reader_and_a_margin_scanner_find_the_same_top_level_keys(
            picks in proptest::collection::vec(0..PIECES.len(), 0..14)
        ) {
            let region: String = picks.iter().flat_map(|&at| [PIECES[at], "\n"]).collect();
            let document = Document::from_text(&format!("---\n{region}---\n"));
            let read: BTreeSet<String> = document
                .frontmatter()
                .keys()
                .filter(|key| !key.starts_with('-'))
                .map(str::to_string)
                .collect();
            prop_assert_eq!(read, scanned_keys(&region), "{:?}", region);
        }
    }

    fn top_level(text: &str) -> Vec<&str> {
        let mut margin = Margin::default();
        text.lines()
            .filter_map(|line| margin.top_level(line))
            .collect()
    }

    #[test]
    fn a_line_indented_under_the_one_above_is_not_top_level() {
        assert_eq!(
            top_level("title: Top\nsteps:\n  - id: a\n    title: Nested\n# note\n\nkind: k"),
            ["title: Top", "steps:", "kind: k"]
        );
    }

    #[test]
    fn a_uniformly_indented_frontmatter_has_its_margin_at_its_first_key() {
        assert_eq!(
            top_level("  title: T\n  tags:\n    - a\n  kind: k"),
            ["title: T", "tags:", "kind: k"]
        );
    }

    #[test]
    fn a_line_left_of_the_margin_moves_the_margin_left() {
        assert_eq!(
            top_level("  title: T\nkind: k\n  nested: n\nslug: s"),
            ["title: T", "kind: k", "slug: s"]
        );
    }
}
