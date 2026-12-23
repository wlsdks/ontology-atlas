//! R8: the static locks, thread starts and queues without a bound the app crate still holds. A fact
//! owner replaces each. `in_place` is not counted: only a command of the handler list calls it, and
//! R1 already refuses a new one.

use std::collections::{BTreeMap, BTreeSet};

use quote::ToTokens as _;
use syn::visit::{self, Visit};
use syn::{Expr, ExprCall, ItemStatic};

use crate::shipped_source::Module;
use crate::words;

const APP: &str = "ontology_atlas";

/// `static lock: <module>::<name>`, and for what has no name `<what>: <module> #<number>`.
pub fn left(modules: &[Module]) -> BTreeSet<String> {
    let mut left = BTreeSet::new();
    let of_the_app = |module: &&Module| module.path.split("::").next() == Some(APP);
    for module in modules.iter().filter(of_the_app) {
        let mut found = Found::default();
        module.items.iter().for_each(|item| found.visit_item(item));
        let locks = found.locks.iter();
        left.extend(locks.map(|name| format!("static lock: {}::{name}", module.path)));
        for (what, count) in found.unnamed {
            left.extend((1..=count).map(|number| format!("{what}: {} #{number}", module.path)));
        }
    }
    left
}

#[derive(Default)]
struct Found {
    locks: Vec<String>,
    unnamed: BTreeMap<&'static str, usize>,
}

impl Found {
    fn add(&mut self, what: &'static str) {
        *self.unnamed.entry(what).or_default() += 1;
    }
}

impl<'ast> Visit<'ast> for Found {
    fn visit_item_static(&mut self, item: &'ast ItemStatic) {
        let text = item.ty.to_token_stream().to_string();
        let mut names = text.split(|letter: char| !letter.is_alphanumeric());
        if names.any(|name| ["Mutex", "RwLock"].contains(&name)) {
            self.locks.push(item.ident.to_string());
        }
        visit::visit_item_static(self, item);
    }

    fn visit_expr_call(&mut self, call: &'ast ExprCall) {
        if let Expr::Path(path) = &*call.func {
            let parts = words::parts_of(&path.path);
            let parts: Vec<&str> = parts.iter().map(String::as_str).collect();
            match parts.as_slice() {
                [.., "thread", "spawn"] | [.., "Builder", "new"] if starts_a_thread(&parts) => {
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

/// `Builder` is also a window's, a runtime's and a menu's.
fn starts_a_thread(parts: &[&str]) -> bool {
    parts.contains(&"thread")
}
