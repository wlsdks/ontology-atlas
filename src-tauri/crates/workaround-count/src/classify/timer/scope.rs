//! What a file declares that a deferral's callback may name: the timing helpers it imports and
//! the functions it writes, each found from the place that names it.

use std::collections::{HashMap, HashSet};

use tree_sitter::Node;

use super::super::tree::{
    descendants, enclosing_function, function_name, is_function, parameter_names, text,
};

/// The folder names of the shared timing helpers, as an import names them
/// (`@/shared/lib/scheduling/delays`, `../render-timing/use-presence`).
pub(super) const TIMING_SEGMENTS: [&str; 2] = ["scheduling", "render-timing"];

pub(crate) struct Scope<'t, 's> {
    pub source: &'s str,
    root: Node<'t>,
    /// Names imported from a shared timing helper's module.
    timing_imports: HashSet<&'s str>,
    /// Functions by the name they go by, in file order.
    functions: HashMap<&'s str, Vec<Node<'t>>>,
    /// Every identifier in the file.
    identifiers: Vec<Node<'t>>,
}

impl<'t, 's> Scope<'t, 's> {
    pub fn read(root: Node<'t>, source: &'s str) -> Self {
        let mut timing_imports = HashSet::new();
        let mut functions: HashMap<&'s str, Vec<Node<'t>>> = HashMap::new();
        let mut identifiers = Vec::new();
        for node in descendants(root) {
            if node.kind() == "import_statement" && from_timing_module(node, source) {
                for specifier in descendants(node)
                    .into_iter()
                    .filter(|n| n.kind() == "import_specifier")
                {
                    let local = specifier
                        .child_by_field_name("alias")
                        .or_else(|| specifier.child_by_field_name("name"));
                    if let Some(local) = local {
                        timing_imports.insert(text(local, source));
                    }
                }
            }
            if node.kind() == "identifier" {
                identifiers.push(node);
            }
            if is_function(node)
                && let Some(name) = function_name(node, source)
            {
                functions.entry(name).or_default().push(node);
            }
        }
        Self {
            source,
            root,
            timing_imports,
            functions,
            identifiers,
        }
    }

    pub fn text(&self, node: Node) -> &'s str {
        text(node, self.source)
    }

    /// Whether the name is imported from a shared timing helper's module.
    pub fn is_timing_import(&self, name: &str) -> bool {
        self.timing_imports.contains(name)
    }

    /// The function `name` stands for where `at` names it: the one declared in the innermost
    /// scope around `at`.
    pub fn function(&self, name: &str, at: Node) -> Option<Node<'t>> {
        self.functions
            .get(name)?
            .iter()
            .filter_map(|function| {
                let scope = self.declaring_scope(*function);
                contains(scope, at).then_some((scope.start_byte(), *function))
            })
            .max_by_key(|(start, _)| *start)
            .map(|(_, function)| function)
    }

    /// The function or file whose body declares the function.
    fn declaring_scope(&self, function: Node<'t>) -> Node<'t> {
        let mut declared = function;
        while let Some(parent) = declared.parent() {
            if matches!(
                parent.kind(),
                "variable_declarator" | "lexical_declaration" | "arguments" | "call_expression"
            ) {
                declared = parent;
                continue;
            }
            break;
        }
        enclosing_function(declared).unwrap_or(self.root)
    }

    /// Whether `name` is a parameter of a function around `at`.
    pub fn is_parameter(&self, name: &str, at: Node) -> bool {
        let mut node = at;
        while let Some(function) = enclosing_function(node) {
            if parameter_names(function, self.source).contains(&name) {
                return true;
            }
            node = function;
        }
        false
    }

    /// The identifiers that name `function` outside its own body and declaration.
    pub fn uses(&self, function: Node<'t>) -> Vec<Node<'t>> {
        let Some(name) = function_name(function, self.source) else {
            return Vec::new();
        };
        self.identifiers
            .iter()
            .copied()
            .filter(|identifier| {
                self.text(*identifier) == name
                    && !contains(function, *identifier)
                    && identifier.parent().is_some_and(|parent| {
                        !(parent.kind() == "variable_declarator"
                            && parent.child_by_field_name("name") == Some(*identifier))
                            && parent.kind() != "import_specifier"
                    })
                    && self.function(name, *identifier) == Some(function)
            })
            .collect()
    }
}

fn from_timing_module(import: Node, source: &str) -> bool {
    import
        .child_by_field_name("source")
        .map(|module| text(module, source))
        .is_some_and(|module| {
            module
                .trim_matches(|c| c == '"' || c == '\'' || c == '`')
                .split('/')
                .any(|segment| TIMING_SEGMENTS.contains(&segment))
        })
}

/// Whether `inner` lies within `outer`.
pub(crate) fn contains(outer: Node, inner: Node) -> bool {
    inner.start_byte() >= outer.start_byte() && inner.end_byte() <= outer.end_byte()
}
