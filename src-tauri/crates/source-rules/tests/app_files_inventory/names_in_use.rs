//! Where the names of a module lead: its `use` lines, its own functions and its child modules.

use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;

use syn::visit::Visit;
use syn::{Item, UseTree};

use crate::shipped_source::Module;

/// More roots than a name passes; two that lend a name to each other end here.
const ROOTS_ON_A_WAY: usize = 4;

/// What a module's `use` lines, those inside its functions included, make a first name mean.
pub struct Names {
    pub module: String,
    children: BTreeSet<String>,
    /// The module's own functions, which hide those of a module imported whole.
    own: BTreeSet<String>,
    imported: BTreeMap<String, String>,
    whole_modules: Vec<String>,
    /// What each name a `use` line of a crate's root brings leads to, for the modules below that name
    /// it through the root.
    passed_on: Rc<BTreeMap<String, String>>,
}

impl Names {
    /// The names of each of `modules`, which know what the roots of their crates pass on.
    pub fn of_all(modules: &[Module], known: &BTreeSet<&str>) -> Vec<Self> {
        let mut all: Vec<Self> = modules
            .iter()
            .map(|module| Self::of(module, known))
            .collect();
        let roots = Rc::new(all.iter().flat_map(Self::passes_on).collect());
        for names in &mut all {
            names.passed_on = Rc::clone(&roots);
        }
        all
    }

    fn of(module: &Module, known: &BTreeSet<&str>) -> Self {
        let below = format!("{}::", module.path);
        let children = known
            .range(below.as_str()..)
            .take_while(|path| path.starts_with(&below))
            .filter_map(|path| path.strip_prefix(&below))
            .filter(|name| !name.contains("::"))
            .map(ToString::to_string)
            .collect();
        let mut names = Self {
            module: module.path.clone(),
            children,
            own: module
                .items
                .iter()
                .filter_map(|item| match item {
                    Item::Fn(function) => Some(function.sig.ident.to_string()),
                    _ => None,
                })
                .collect(),
            imported: BTreeMap::new(),
            whole_modules: Vec::new(),
            passed_on: Rc::default(),
        };
        let mut lines = UseLines(Vec::new());
        for item in &module.items {
            lines.visit_item(item);
        }
        let mut imported = BTreeMap::new();
        let mut whole_modules = Vec::new();
        for line in &lines.0 {
            let mut flat = Vec::new();
            flatten(&line.tree, &mut Vec::new(), &mut flat);
            for (name, parts) in flat {
                let full = if line.leading_colon.is_some() || names.is_a_crate(&parts) {
                    parts.join("::")
                } else {
                    names.resolve(&parts)
                };
                match name {
                    Some(name) => {
                        imported.insert(name, full);
                    }
                    None => whole_modules.push(full),
                }
            }
        }
        names.imported = imported;
        names.whole_modules = whole_modules;
        names
    }

    /// Whether a `use` line names a crate alone, as `use granted_vault as vault;` does.
    fn is_a_crate(&self, parts: &[String]) -> bool {
        matches!(parts, [name] if !matches!(name.as_str(), "crate" | "self" | "super")
            && !self.children.contains(name)
            && !self.own.contains(name))
    }

    /// The names a crate's root brings, by the path others reach them by; none of another module.
    fn passes_on(&self) -> BTreeMap<String, String> {
        if self.module.contains("::") {
            return BTreeMap::new();
        }
        let reached = |(name, full): (&String, &String)| {
            let path = format!("{}::{name}", self.module);
            (path != *full).then(|| (path, full.clone()))
        };
        self.imported.iter().filter_map(reached).collect()
    }

    /// `path` as it is called where it is defined, when it goes through a crate's root: the root of the
    /// app that lends a crate, then the root of that crate.
    fn followed(&self, mut path: String) -> String {
        for _ in 0..ROOTS_ON_A_WAY {
            let mut ends = path.match_indices("::").map(|(at, _)| at).skip(1);
            let end = ends.next().unwrap_or(path.len());
            let (through, rest) = path.split_at(end);
            let Some(full) = self.passed_on.get(through) else {
                break;
            };
            path = format!("{full}{rest}");
        }
        path
    }

    fn resolve(&self, parts: &[String]) -> String {
        let Some((first, mut rest)) = parts.split_first() else {
            return String::new();
        };
        let mut path = match first.as_str() {
            "crate" => crate_of(&self.module),
            "self" => self.module.clone(),
            "super" => parent(&self.module),
            name => match self.imported.get(name) {
                Some(full) => full.clone(),
                None if rest.is_empty() || self.children.contains(name) => {
                    format!("{}::{name}", self.module)
                }
                None => name.to_string(),
            },
        };
        while let Some(("super", after)) = rest
            .split_first()
            .map(|(next, after)| (next.as_str(), after))
        {
            path = parent(&path);
            rest = after;
        }
        for part in rest {
            path.push_str("::");
            path.push_str(part);
        }
        path
    }

    /// A bare name may come from a module imported whole.
    pub fn meanings(&self, parts: &[String]) -> Vec<String> {
        let mut meanings = vec![self.resolve(parts)];
        if let [name] = parts
            && !self.imported.contains_key(name)
            && !self.own.contains(name)
        {
            meanings.extend(
                self.whole_modules
                    .iter()
                    .map(|module| format!("{module}::{name}")),
            );
        }
        meanings
            .into_iter()
            .map(|path| self.followed(path))
            .collect()
    }
}

pub fn parent(path: &str) -> String {
    path.rsplit_once("::")
        .map_or(path, |(above, _)| above)
        .to_string()
}

struct UseLines(Vec<syn::ItemUse>);

impl<'ast> Visit<'ast> for UseLines {
    fn visit_item_use(&mut self, line: &'ast syn::ItemUse) {
        self.0.push(line.clone());
    }
}

/// Each name a `use` line brings and its path; no name for a `*`.
fn flatten(
    tree: &UseTree,
    before: &mut Vec<String>,
    flat: &mut Vec<(Option<String>, Vec<String>)>,
) {
    match tree {
        UseTree::Path(path) => {
            before.push(path.ident.to_string());
            flatten(&path.tree, before, flat);
            before.pop();
        }
        UseTree::Name(name) if name.ident == "self" => {
            flat.push((before.last().cloned(), before.clone()));
        }
        UseTree::Name(name) => flat.push((Some(name.ident.to_string()), with(before, &name.ident))),
        UseTree::Rename(renamed) if renamed.ident == "self" => {
            flat.push((Some(renamed.rename.to_string()), before.clone()));
        }
        UseTree::Rename(renamed) => {
            flat.push((
                Some(renamed.rename.to_string()),
                with(before, &renamed.ident),
            ));
        }
        UseTree::Glob(_) => flat.push((None, before.clone())),
        UseTree::Group(group) => {
            for part in &group.items {
                flatten(part, before, flat);
            }
        }
    }
}

fn with(before: &[String], last: &syn::Ident) -> Vec<String> {
    let mut parts = before.to_vec();
    parts.push(last.to_string());
    parts
}

pub fn crate_of(module: &str) -> String {
    module.split("::").next().unwrap_or_default().to_string()
}

pub fn last_part(path: &str) -> &str {
    path.rsplit("::").next().unwrap_or(path)
}
