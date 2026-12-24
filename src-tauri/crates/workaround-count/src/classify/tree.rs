//! What every reader asks of a syntax tree: a node's text and line, its descendants, a call's
//! name, a function's name and parameters.

use tree_sitter::Node;

/// The node's source text; empty when it is not UTF-8.
pub(crate) fn text<'s>(node: Node, source: &'s str) -> &'s str {
    node.utf8_text(source.as_bytes()).unwrap_or("")
}

/// The 1-based line the node starts on.
pub(crate) fn line(node: Node) -> u32 {
    u32::try_from(node.start_position().row).map_or(u32::MAX, |row| row.saturating_add(1))
}

/// The 1-based line the node ends on.
pub(crate) fn end_line(node: Node) -> u32 {
    u32::try_from(node.end_position().row).map_or(u32::MAX, |row| row.saturating_add(1))
}

/// The node and every named node under it, parents first.
pub(crate) fn descendants(node: Node<'_>) -> Vec<Node<'_>> {
    let mut out = Vec::new();
    let mut cursor = node.walk();
    loop {
        let here = cursor.node();
        let is_read = here.is_named() || out.is_empty();
        if is_read {
            out.push(here);
        }
        if is_read && cursor.goto_first_child() {
            continue;
        }
        while !cursor.goto_next_sibling() {
            if !cursor.goto_parent() {
                return out;
            }
        }
    }
}

/// The node's named children.
pub(crate) fn named_children(node: Node<'_>) -> Vec<Node<'_>> {
    let mut cursor = node.walk();
    node.named_children(&mut cursor).collect()
}

/// Whether the node is a function written in place: an arrow or a function expression.
pub(crate) fn is_function_literal(node: Node) -> bool {
    matches!(
        node.kind(),
        "arrow_function" | "function_expression" | "function"
    )
}

/// Whether the node is any function.
pub(crate) fn is_function(node: Node) -> bool {
    is_function_literal(node)
        || matches!(
            node.kind(),
            "function_declaration" | "generator_function_declaration" | "method_definition"
        )
}

/// The name a call is made by: `f` for `f()`, `g` for `a.b.g()` and `a?.g()`.
pub(crate) fn callee_name<'s>(call: Node, source: &'s str) -> Option<&'s str> {
    let callee = call.child_by_field_name("function")?;
    match callee.kind() {
        "identifier" => Some(text(callee, source)),
        "member_expression" => callee
            .child_by_field_name("property")
            .map(|property| text(property, source)),
        _ => None,
    }
}

/// Whether a call is made by a bare name (`f()`), not through an object.
pub(crate) fn callee_is_bare(call: Node) -> bool {
    call.child_by_field_name("function")
        .is_some_and(|callee| callee.kind() == "identifier")
}

/// The call's arguments, in order.
pub(crate) fn arguments(call: Node<'_>) -> Vec<Node<'_>> {
    call.child_by_field_name("arguments")
        .map_or_default(named_children)
        .into_iter()
        .filter(|argument| argument.kind() != "comment")
        .collect()
}

/// The name a function goes by: its own, or the variable or property it is assigned to, or the
/// variable a `useCallback` around it is assigned to.
pub(crate) fn function_name<'s>(function: Node, source: &'s str) -> Option<&'s str> {
    if let Some(name) = function.child_by_field_name("name") {
        return Some(text(name, source));
    }
    let mut parent = function.parent()?;
    if parent.kind() == "arguments" {
        // `const f = useCallback(() => ..., [])`.
        let call = parent.parent()?;
        if call.kind() != "call_expression" {
            return None;
        }
        parent = call.parent()?;
    }
    match parent.kind() {
        "variable_declarator" => parent
            .child_by_field_name("name")
            .filter(|name| name.kind() == "identifier")
            .map(|name| text(name, source)),
        "assignment_expression" => parent.child_by_field_name("left").map(|left| {
            let property = left.child_by_field_name("property").unwrap_or(left);
            text(property, source)
        }),
        _ => None,
    }
}

/// The names a function's parameters bind, in order; a destructured parameter binds none.
pub(crate) fn parameter_names<'s>(function: Node, source: &'s str) -> Vec<&'s str> {
    if let Some(single) = function.child_by_field_name("parameter") {
        return vec![text(single, source)];
    }
    let Some(parameters) = function.child_by_field_name("parameters") else {
        return Vec::new();
    };
    named_children(parameters)
        .into_iter()
        .map(|parameter| {
            let pattern = parameter
                .child_by_field_name("pattern")
                .unwrap_or(parameter);
            if pattern.kind() == "identifier" {
                text(pattern, source)
            } else {
                ""
            }
        })
        .collect()
}

/// The function's body: a block, or the expression an arrow returns.
pub(crate) fn body(function: Node<'_>) -> Option<Node<'_>> {
    function.child_by_field_name("body")
}

/// The nearest function around the node, not the node itself.
pub(crate) fn enclosing_function(node: Node<'_>) -> Option<Node<'_>> {
    let mut parent = node.parent();
    while let Some(next) = parent {
        if is_function(next) {
            return Some(next);
        }
        parent = next.parent();
    }
    None
}

/// The statements a body runs, unwrapping blocks; an expression body is its one statement.
pub(crate) fn statements(body: Node<'_>) -> Vec<Node<'_>> {
    if body.kind() == "statement_block" {
        named_children(body)
            .into_iter()
            .filter(|statement| statement.kind() != "comment")
            .collect()
    } else {
        vec![body]
    }
}

/// The expression inside any parentheses, `void` and `await`.
pub(crate) fn unwrap_expression(mut node: Node<'_>) -> Node<'_> {
    loop {
        let inner = match node.kind() {
            "parenthesized_expression" | "await_expression" | "expression_statement" => {
                named_children(node)
                    .into_iter()
                    .find(|child| child.kind() != "comment")
            }
            "unary_expression"
                if node
                    .child_by_field_name("operator")
                    .is_some_and(|operator| operator.kind() == "void") =>
            {
                node.child_by_field_name("argument")
            }
            _ => None,
        };
        match inner {
            Some(inner) => node = inner,
            None => return node,
        }
    }
}
