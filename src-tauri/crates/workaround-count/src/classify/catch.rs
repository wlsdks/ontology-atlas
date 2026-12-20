//! Failures put out of sight: a promise `.catch` whose handler returns nothing useful
//! (`swallowed`), and a `catch` block with nothing in it, not even a comment (`emptyCatch`).

use tree_sitter::Node;

use super::rules::{CatchTest, catch_rules};
use super::tree::{
    arguments, body, callee_name, descendants, is_function_literal, line, named_children,
    parameter_names, statements, unwrap_expression,
};
use crate::ShapeId;

/// One catch shape on a line.
pub(crate) struct CatchHit {
    pub shape: ShapeId,
    pub line: u32,
}

pub(crate) fn hits(root: Node, source: &str) -> Vec<CatchHit> {
    let rules = catch_rules();
    let mut out = Vec::new();
    for node in descendants(root) {
        for (id, test) in &rules {
            let at = match test {
                CatchTest::PromiseCatch {
                    returns,
                    empty_block,
                } => promise_catch(node, source, returns, *empty_block),
                CatchTest::EmptyCatchClause => empty_catch(node),
            };
            if let Some(at) = at {
                out.push(CatchHit {
                    shape: id.clone(),
                    line: at,
                });
                break;
            }
        }
    }
    out
}

/// The line of `.catch(` when its one handler takes nothing and returns only what `returns`
/// names, or, with `empty_block`, has a block with no statement in it (comments aside).
fn promise_catch(node: Node, source: &str, returns: &[String], empty_block: bool) -> Option<u32> {
    if node.kind() != "call_expression" || callee_name(node, source) != Some("catch") {
        return None;
    }
    let callee = node.child_by_field_name("function")?;
    if callee.kind() != "member_expression" {
        return None;
    }
    let [handler] = arguments(node)[..] else {
        return None;
    };
    if !is_function_literal(handler) {
        return None;
    }
    let returned = body(handler)?;
    let takes_nothing = parameter_names(handler, source).is_empty();
    let swallows = if returned.kind() == "statement_block" {
        empty_block && statements(returned).is_empty()
    } else {
        let returned = unwrap_expression(returned);
        let kind = match returned.kind() {
            "null" => "null",
            "undefined" => "undefined",
            "object" if named_children(returned).is_empty() => "emptyObject",
            _ => "",
        };
        takes_nothing && returns.iter().any(|allowed| allowed == kind)
    };
    swallows.then(|| {
        callee
            .child_by_field_name("property")
            .map_or_else(|| line(node), line)
    })
}

/// The line of `catch` when its block holds nothing, not even a comment.
fn empty_catch(node: Node) -> Option<u32> {
    if node.kind() != "catch_clause" {
        return None;
    }
    let block = node.child_by_field_name("body")?;
    named_children(block).is_empty().then(|| line(node))
}
