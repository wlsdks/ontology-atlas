//! R8: the static locks, thread starts and queues without a bound that the app crate, and the area
//! crates that were cut from it, still hold. A fact
//! owner replaces each. `in_place` is not counted: only a command of the handler list calls it, and
//! R1 already refuses a new one.

use std::collections::{BTreeMap, BTreeSet};

use quote::ToTokens;
use syn::visit::{self, Visit};
use syn::{Expr, ExprCall, Item, ItemStatic, ItemUse, UseTree};

use crate::shipped_source::Module;
use crate::words;

const APP: &str = "ontology_atlas";

/// `static lock: <module>::<name>`, and for what has no name `<what>: <module> #<number>`.
pub fn left(modules: &[Module], areas: &[String]) -> BTreeSet<String> {
    let mut left = BTreeSet::new();
    let of_the_app = |module: &&Module| {
        let krate = module.path.split("::").next().unwrap_or_default();
        krate == APP || areas.iter().any(|area| area == krate)
    };
    let locked = structs_with_a_lock(modules);
    for module in modules.iter().filter(of_the_app) {
        let mut imports = Imports::default();
        module
            .items
            .iter()
            .for_each(|item| imports.visit_item(item));
        let mut found = Found {
            imports: imports.0,
            locked: &locked,
            locks: Vec::new(),
            unnamed: BTreeMap::new(),
        };
        module.items.iter().for_each(|item| found.visit_item(item));
        let locks = found.locks.iter();
        left.extend(locks.map(|name| format!("static lock: {}::{name}", module.path)));
        for (what, count) in found.unnamed {
            left.extend((1..=count).map(|number| format!("{what}: {} #{number}", module.path)));
        }
    }
    left
}

/// The structs with a lock among their own fields, by name: a static of one is a lock too.
fn structs_with_a_lock(modules: &[Module]) -> BTreeSet<String> {
    let items = modules.iter().flat_map(|module| &module.items);
    let structs = items.filter_map(|item| match item {
        Item::Struct(of) if names_a_lock(&of.fields) => Some(of.ident.to_string()),
        _ => None,
    });
    structs.collect()
}

fn names_a_lock(code: &impl ToTokens) -> bool {
    idents(code).any(|name| ["Mutex", "RwLock"].contains(&name.as_str()))
}

fn idents(code: &impl ToTokens) -> impl Iterator<Item = String> {
    let text = code.to_token_stream().to_string();
    let names: Vec<String> = text
        .split(|letter: char| !(letter.is_alphanumeric() || letter == '_'))
        .map(str::to_owned)
        .collect();
    names.into_iter()
}

/// What each name a module imports stands for.
#[derive(Default)]
struct Imports(BTreeMap<String, Vec<String>>);

impl Imports {
    fn add(&mut self, tree: &UseTree, above: &[String]) {
        let under = |name: &syn::Ident| [above, &[name.to_string()]].concat();
        match tree {
            UseTree::Path(path) => self.add(&path.tree, &under(&path.ident)),
            UseTree::Group(group) => group.items.iter().for_each(|tree| self.add(tree, above)),
            UseTree::Name(name) if name.ident == "self" => self.name(above.last(), above),
            UseTree::Name(name) => self.name(Some(&name.ident.to_string()), &under(&name.ident)),
            UseTree::Rename(name) if name.ident == "self" => {
                self.name(Some(&name.rename.to_string()), above);
            }
            UseTree::Rename(name) => {
                self.name(Some(&name.rename.to_string()), &under(&name.ident));
            }
            UseTree::Glob(_) => {}
        }
    }

    fn name(&mut self, name: Option<&String>, path: &[String]) {
        if let Some(name) = name {
            self.0.insert(name.clone(), path.to_vec());
        }
    }
}

impl<'ast> Visit<'ast> for Imports {
    fn visit_item_use(&mut self, item: &'ast ItemUse) {
        self.add(&item.tree, &[]);
    }
}

struct Found<'a> {
    imports: BTreeMap<String, Vec<String>>,
    locked: &'a BTreeSet<String>,
    locks: Vec<String>,
    unnamed: BTreeMap<&'static str, usize>,
}

impl Found<'_> {
    fn add(&mut self, what: &'static str) {
        *self.unnamed.entry(what).or_default() += 1;
    }

    /// `path` as if nothing were imported.
    fn whole(&self, path: &syn::Path) -> Vec<String> {
        let parts = words::parts_of(path);
        match parts.split_first() {
            Some((first, rest)) if let Some(above) = self.imports.get(first) => {
                [above.as_slice(), rest].concat()
            }
            _ => parts,
        }
    }
}

impl<'ast> Visit<'ast> for Found<'_> {
    fn visit_item_static(&mut self, item: &'ast ItemStatic) {
        if names_a_lock(&item.ty) || idents(&item.ty).any(|name| self.locked.contains(&name)) {
            self.locks.push(item.ident.to_string());
        }
        visit::visit_item_static(self, item);
    }

    fn visit_expr_call(&mut self, call: &'ast ExprCall) {
        if let Expr::Path(path) = &*call.func {
            let parts = self.whole(&path.path);
            let parts: Vec<&str> = parts.iter().map(String::as_str).collect();
            match parts.as_slice() {
                [.., "thread", "spawn"] | [.., "thread", "Builder", "new"] => {
                    self.add("thread start");
                }
                [.., "oneshot" | "watch", "channel"] => {}
                [.., "unbounded_channel" | "unbounded"] => self.add("queue without a bound"),
                [.., "channel"] if call.args.is_empty() => self.add("queue without a bound"),
                _ => {}
            }
        }
        visit::visit_expr_call(self, call);
    }
}
