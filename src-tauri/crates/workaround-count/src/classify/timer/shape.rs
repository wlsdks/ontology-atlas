//! The tests a timer row runs: what a callback touches, whether it only sets state, and where a
//! deferral is made (inside an updater, in a loop that counts its tries, a frame after a frame).

use std::collections::HashSet;

use tree_sitter::Node;

use super::super::tree::{
    arguments, body, callee_is_bare, callee_name, descendants, enclosing_function,
    is_function_literal, named_children, statements, unwrap_expression,
};
use super::scope::{Scope, contains};

/// How deep a callback's calls of other local functions are followed.
const FOLLOW_DEPTH: u8 = 2;

/// The nodes a callback reaches: its own body and, a step or two down, the bodies of the local
/// functions it calls.
pub(crate) fn reach<'t>(function: Node<'t>, scope: &Scope<'t, '_>) -> Vec<Node<'t>> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    let mut frontier = vec![(function, 0u8)];
    while let Some((next, depth)) = frontier.pop() {
        if !seen.insert(next.id()) {
            continue;
        }
        let Some(body) = body(next) else { continue };
        for node in descendants(body) {
            if depth < FOLLOW_DEPTH
                && node.kind() == "call_expression"
                && callee_is_bare(node)
                && let Some(called) =
                    callee_name(node, scope.source).and_then(|name| scope.function(name, node))
            {
                frontier.push((called, depth + 1));
            }
            out.push(node);
        }
    }
    out
}

/// The name a call goes by for its words: its own, or for a ref's `xRef.current()` the ref's
/// name without `Ref`.
fn called_name<'s>(call: Node, scope: &Scope<'_, 's>) -> Option<&'s str> {
    let name = callee_name(call, scope.source)?;
    if name != "current" {
        return Some(name);
    }
    let object = call
        .child_by_field_name("function")?
        .child_by_field_name("object")?;
    let object = object.child_by_field_name("property").unwrap_or(object);
    let held = scope.text(object);
    Some(held.strip_suffix("Ref").unwrap_or(held))
}

/// The lower-case words of a camel-case name: `restoreFocusAfter` -> restore, focus, after.
fn words(name: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for c in name.chars() {
        if c.is_uppercase() || out.is_empty() || c == '_' {
            out.push(String::new());
        }
        if c != '_'
            && let Some(last) = out.last_mut()
        {
            last.extend(c.to_lowercase());
        }
    }
    out.retain(|word| !word.is_empty());
    out
}

pub(crate) fn is_setter(name: &str, prefix: &str) -> bool {
    name.strip_prefix(prefix)
        .is_some_and(|rest| rest.starts_with(|c: char| c.is_uppercase()))
}

/// Names a `touches` row looks for.
pub(crate) struct Touch<'r> {
    pub calls: &'r [String],
    pub call_words: &'r [String],
    pub reads: &'r [String],
    pub writes: &'r [String],
    pub setter_prefix: &'r str,
}

pub(crate) fn touches(nodes: &[Node], scope: &Scope, touch: &Touch) -> bool {
    nodes.iter().any(|node| match node.kind() {
        "call_expression" => called_name(*node, scope).is_some_and(|name| {
            touch.calls.iter().any(|call| call == name)
                || (!is_setter(name, touch.setter_prefix)
                    && words(name)
                        .iter()
                        .any(|word| touch.call_words.iter().any(|wanted| wanted == word)))
        }),
        "member_expression" => {
            let property = node
                .child_by_field_name("property")
                .map_or("", |property| scope.text(property));
            let written = node.parent().is_some_and(|parent| {
                matches!(
                    parent.kind(),
                    "assignment_expression" | "augmented_assignment_expression"
                ) && parent.child_by_field_name("left") == Some(*node)
            });
            let names = if written { touch.writes } else { touch.reads };
            names.iter().any(|name| name == property)
        }
        _ => false,
    })
}

/// What `only_sets` lets through on the way to a setter.
pub(crate) struct Sets<'r> {
    pub setter_prefix: &'r str,
    pub transparent_calls: &'r [String],
}

/// Every effect of the function sets state (a bare setter call or an assignment), through
/// transparent calls and further deferrals, and it has one.
pub(crate) fn only_sets(
    function: Node,
    scope: &Scope,
    sets: &Sets,
    defers: &dyn Fn(Node) -> bool,
) -> bool {
    let Some(body) = body(function) else {
        return false;
    };
    let mut set = 0;
    effects_set(body, scope, sets, defers, &mut set) && set > 0
}

fn effects_set(
    block: Node,
    scope: &Scope,
    sets: &Sets,
    defers: &dyn Fn(Node) -> bool,
    set: &mut u32,
) -> bool {
    let effects: Vec<Node> = if block.kind() == "statement_block" {
        descendants(block)
            .into_iter()
            .filter(|node| node.kind() == "expression_statement")
            .filter(|statement| {
                // A statement inside a function handed to a setter, a transparent call or a
                // deferral is that call's business.
                let mut parent = statement.parent();
                while let Some(next) = parent {
                    if next == block {
                        return true;
                    }
                    if is_function_literal(next)
                        && next
                            .parent()
                            .and_then(|arguments| arguments.parent())
                            .is_some_and(|call| {
                                call.kind() == "call_expression" && contains(block, call)
                            })
                    {
                        return false;
                    }
                    parent = next.parent();
                }
                true
            })
            .collect()
    } else {
        vec![block]
    };
    effects.into_iter().all(|effect| {
        let effect = unwrap_expression(effect);
        match effect.kind() {
            // `frame = requestAnimationFrame(...)` keeps a handle; what it defers is the effect.
            "assignment_expression"
                if effect
                    .child_by_field_name("right")
                    .map(unwrap_expression)
                    .is_some_and(|right| right.kind() == "call_expression" && defers(right)) =>
            {
                effect
                    .child_by_field_name("right")
                    .map(unwrap_expression)
                    .is_some_and(|right| effects_set(right, scope, sets, defers, set))
            }
            "assignment_expression" | "augmented_assignment_expression" => {
                *set += 1;
                true
            }
            "call_expression" => {
                let name = callee_name(effect, scope.source).unwrap_or("");
                if callee_is_bare(effect) && is_setter(name, sets.setter_prefix) {
                    *set += 1;
                    return true;
                }
                if defers(effect) || sets.transparent_calls.iter().any(|call| call == name) {
                    return arguments(effect)
                        .into_iter()
                        .filter(|argument| is_function_literal(*argument))
                        .filter_map(body)
                        .all(|inner| effects_set(inner, scope, sets, defers, set));
                }
                false
            }
            // `cond && setX(y)`, `a ? setX(1) : setY(2)`.
            "binary_expression" | "ternary_expression" => {
                let mut ok = true;
                for side in named_children(effect).into_iter().skip(1) {
                    ok &= effects_set(side, scope, sets, defers, set);
                }
                ok
            }
            _ => false,
        }
    })
}

/// Whether the call runs inside a function handed to a setter (`setX((prev) => ...)`).
pub(crate) fn inside_updater(call: Node, scope: &Scope, prefix: &str) -> bool {
    let mut node = call;
    while let Some(function) = enclosing_function(node) {
        let handed_to = function
            .parent()
            .filter(|parent| parent.kind() == "arguments")
            .and_then(|arguments| arguments.parent());
        if handed_to.is_some_and(|setter| {
            callee_is_bare(setter)
                && callee_name(setter, scope.source).is_some_and(|name| is_setter(name, prefix))
        }) {
            return true;
        }
        node = function;
    }
    false
}

/// Whether a loop function counts its tries: a name declared outside it, stepped by one inside
/// it (`tries++`, `left -= 1`) and compared inside it.
pub(crate) fn counts_tries(function: Node, scope: &Scope) -> bool {
    let Some(body) = body(function) else {
        return false;
    };
    let nodes = descendants(body);
    let declared_inside: HashSet<&str> = nodes
        .iter()
        .filter(|node| node.kind() == "variable_declarator")
        .filter_map(|node| node.child_by_field_name("name"))
        .map(|name| scope.text(name))
        .collect();
    let stepped: HashSet<&str> = nodes
        .iter()
        .filter_map(|node| match node.kind() {
            "update_expression" => node.child_by_field_name("argument"),
            "augmented_assignment_expression"
                if node
                    .child_by_field_name("right")
                    .is_some_and(|right| right.kind() == "number") =>
            {
                node.child_by_field_name("left")
            }
            _ => None,
        })
        .filter(|target| target.kind() == "identifier")
        .map(|target| scope.text(target))
        .filter(|name| !declared_inside.contains(name))
        .collect();
    !stepped.is_empty()
        && nodes.iter().any(|node| {
            node.kind() == "binary_expression"
                && node
                    .child_by_field_name("operator")
                    .is_some_and(|operator| {
                        matches!(
                            scope.text(operator),
                            "<" | "<=" | ">" | ">=" | "===" | "!==" | "==" | "!="
                        )
                    })
                && descendants(*node)
                    .iter()
                    .any(|side| side.kind() == "identifier" && stepped.contains(scope.text(*side)))
        })
}

/// The one effect of a function whose body is a single statement.
fn only_effect(function: Node<'_>) -> Option<Node<'_>> {
    let effect = body(function).and_then(|body| match statements(body).as_slice() {
        [one] => Some(unwrap_expression(*one)),
        _ => None,
    })?;
    // `frame = requestAnimationFrame(...)`: the call is the effect.
    if effect.kind() == "assignment_expression" {
        return effect.child_by_field_name("right").map(unwrap_expression);
    }
    Some(effect)
}

/// Whether a frame deferral only waits for another frame: its callback's one effect is a frame
/// deferral, or it is that one effect of another frame deferral's callback.
pub(crate) fn double_frame(
    call: Node,
    callback: Option<Node>,
    frame: &dyn Fn(Node) -> bool,
) -> bool {
    if !frame(call) {
        return false;
    }
    let outer = callback
        .and_then(only_effect)
        .is_some_and(|effect| effect.kind() == "call_expression" && frame(effect));
    let inner = enclosing_function(call).is_some_and(|function| {
        only_effect(function) == Some(call)
            && function
                .parent()
                .and_then(|arguments| arguments.parent())
                .is_some_and(|outer| outer.kind() == "call_expression" && frame(outer))
    });
    outer || inner
}
