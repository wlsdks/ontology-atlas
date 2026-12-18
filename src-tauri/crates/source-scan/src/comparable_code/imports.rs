//! The names a script's `import` or re-export and a Rust `use` bring in, each with its alias, its
//! `type` marker and its visibility, without the module they come from: moving a file rewrites the
//! module in every file that imports it, and changes nothing there.

use tree_sitter::Node;

use crate::bounded_parse::ParsedSource;
use crate::source_language::SourceLanguage;

/// One entry per name, or `None` for a node that is no such declaration and stays code.
pub(super) fn names_brought_in(parsed: &ParsedSource<'_>, node: Node<'_>) -> Option<Vec<String>> {
    match node.kind() {
        "import_statement" if parsed.language() != SourceLanguage::Python => {
            script_import(parsed, node)
        }
        "export_statement" => {
            node.child_by_field_name("source")?;
            Some(script_reexport(parsed, node))
        }
        "use_declaration" => rust_use(parsed, node),
        _ => None,
    }
}

fn children<'tree>(node: Node<'tree>) -> Vec<Node<'tree>> {
    node.children(&mut node.walk()).collect()
}

fn script_import(parsed: &ParsedSource<'_>, node: Node<'_>) -> Option<Vec<String>> {
    let parts = children(node);
    // `import x = require('y')` runs a call.
    if parts
        .iter()
        .any(|part| part.kind() == "import_require_clause")
    {
        return None;
    }
    let prefix = if is_type_only(&parts) {
        "import type "
    } else {
        "import "
    };
    let mut names = attributes(parsed, &parts);
    let Some(clause) = parts.iter().find(|part| part.kind() == "import_clause") else {
        names.push("import".to_string());
        return Some(names);
    };
    for part in children(*clause) {
        match part.kind() {
            "identifier" => names.push(format!("{prefix}default as {}", parsed.text_of(part))),
            "namespace_import" => names.push(format!("{prefix}* as {}", last_name(parsed, part))),
            "named_imports" => names.extend(listed(parsed, part, prefix)),
            _ => {}
        }
    }
    Some(names)
}

fn script_reexport(parsed: &ParsedSource<'_>, node: Node<'_>) -> Vec<String> {
    let parts = children(node);
    let prefix = if is_type_only(&parts) {
        "export type "
    } else {
        "export "
    };
    let mut names = attributes(parsed, &parts);
    for part in parts {
        match part.kind() {
            "*" => names.push(format!("{prefix}*")),
            "namespace_export" => names.push(format!("{prefix}* as {}", last_name(parsed, part))),
            "export_clause" => names.extend(listed(parsed, part, prefix)),
            _ => {}
        }
    }
    names
}

fn is_type_only(parts: &[Node<'_>]) -> bool {
    parts
        .iter()
        .any(|part| matches!(part.kind(), "type" | "typeof"))
}

/// `with { type: 'json' }` decides how the module is read.
fn attributes(parsed: &ParsedSource<'_>, parts: &[Node<'_>]) -> Vec<String> {
    parts
        .iter()
        .filter(|part| part.kind() == "import_attribute")
        .map(|part| parsed.text_of(*part).to_string())
        .collect()
}

fn last_name<'text>(parsed: &ParsedSource<'text>, node: Node<'_>) -> &'text str {
    children(node)
        .last()
        .map(|name| parsed.text_of(*name))
        .unwrap_or_default()
}

/// The names between braces, or the braces themselves when they hold none.
fn listed(parsed: &ParsedSource<'_>, braces: Node<'_>, prefix: &str) -> Vec<String> {
    let names: Vec<String> = children(braces)
        .into_iter()
        .filter(|part| matches!(part.kind(), "import_specifier" | "export_specifier"))
        .map(|part| {
            let field = |name| {
                part.child_by_field_name(name)
                    .map(|node| parsed.text_of(node))
            };
            let kind = if is_type_only(&children(part)) {
                "type "
            } else {
                ""
            };
            let name = field("name").unwrap_or_default();
            match field("alias") {
                Some(alias) => format!("{prefix}{kind}{name} as {alias}"),
                None => format!("{prefix}{kind}{name}"),
            }
        })
        .collect();
    if names.is_empty() {
        return vec![format!("{prefix}{{}}")];
    }
    names
}

fn rust_use(parsed: &ParsedSource<'_>, node: Node<'_>) -> Option<Vec<String>> {
    let prefix = children(node)
        .into_iter()
        .find(|part| part.kind() == "visibility_modifier")
        .map(|part| {
            let visibility: String = parsed.text_of(part).split_whitespace().collect();
            format!("{visibility} use ")
        })
        .unwrap_or_else(|| "use ".to_string());
    let mut names = Vec::new();
    // A tree still to read, and the segment a `self` in its braces stands for.
    let mut trees = vec![(node.child_by_field_name("argument")?, "")];
    while let Some((tree, parent)) = trees.pop() {
        match tree.kind() {
            "use_list" => trees.extend(
                tree.named_children(&mut tree.walk())
                    .filter(|part| !super::is_comment(part.kind()))
                    .map(|part| (part, parent)),
            ),
            "scoped_use_list" => {
                let path = tree.child_by_field_name("path");
                let segment = path.map_or(parent, |path| last_segment(parsed, path, parent));
                trees.push((tree.child_by_field_name("list")?, segment));
            }
            "use_wildcard" => names.push(format!("{prefix}*")),
            "use_as_clause" => {
                let name = last_segment(parsed, tree.child_by_field_name("path")?, parent);
                let alias = parsed.text_of(tree.child_by_field_name("alias")?);
                names.push(format!("{prefix}{name} as {alias}"));
            }
            "identifier" | "scoped_identifier" | "self" | "crate" | "super" => {
                names.push(format!("{prefix}{}", last_segment(parsed, tree, parent)));
            }
            _ => return None,
        }
    }
    Some(names)
}

fn last_segment<'text>(
    parsed: &ParsedSource<'text>,
    path: Node<'_>,
    parent: &'text str,
) -> &'text str {
    match parsed.text_of(path.child_by_field_name("name").unwrap_or(path)) {
        "self" if !parent.is_empty() => parent,
        name => name,
    }
}
