//! Lint turned off: an `eslint-disable` comment, with the rules it names.

use tree_sitter::Node;

use super::rules::{CommentTest, comment_rules};
use super::tree::{descendants, end_line, line, text};
use crate::ShapeId;

/// One directive comment.
pub(crate) struct CommentHit {
    pub shape: ShapeId,
    pub line: u32,
    /// The rules named, in order; empty when the comment turns off every rule.
    pub rules: Vec<String>,
    /// The line whose shape the disable can stand for: the next one for `-next-line`, its own
    /// for `-line`; none for a disable that runs to the file's end or an `eslint-enable`.
    pub covers: Option<u32>,
}

pub(crate) fn hits(root: Node, source: &str) -> Vec<CommentHit> {
    let rules = comment_rules();
    let mut out = Vec::new();
    for node in descendants(root) {
        if node.kind() != "comment" {
            continue;
        }
        let body = strip_markers(text(node, source));
        for (id, test) in &rules {
            let CommentTest::Directive { prefix } = test;
            let Some(rest) = body.strip_prefix(prefix.as_str()) else {
                continue;
            };
            let (variant, named) = match rest.split_once(char::is_whitespace) {
                Some((variant, named)) => (variant, named),
                None => (rest, ""),
            };
            let covers = match variant {
                "-next-line" => Some(end_line(node).saturating_add(1)),
                "-line" => Some(line(node)),
                "" => None,
                // `eslint-disabled`, `eslint-disable-foo`: not a directive.
                _ => continue,
            };
            let named = named.split(" --").next().unwrap_or("");
            out.push(CommentHit {
                shape: id.clone(),
                line: line(node),
                rules: named
                    .split(',')
                    .map(str::trim)
                    .filter(|rule| !rule.is_empty())
                    .map(str::to_string)
                    .collect(),
                covers,
            });
            break;
        }
    }
    out
}

/// The comment's words without `//`, `/*`, `*/` and the space around them.
fn strip_markers(comment: &str) -> &str {
    let comment = comment.trim();
    let comment = comment
        .strip_prefix("//")
        .or_else(|| {
            comment
                .strip_prefix("/*")
                .map(|inner| inner.strip_suffix("*/").unwrap_or(inner))
        })
        .unwrap_or(comment);
    comment.trim()
}
