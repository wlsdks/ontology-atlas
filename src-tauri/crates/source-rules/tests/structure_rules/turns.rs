//! I2: who takes a turn of the app. A command does, inside `run_blocking`, since the wait for it
//! stops its thread; whatever it calls is lent that turn. `hardened-git` starts a Git command that
//! changes a repository for whoever `MayChange` it, and nothing but a `Turn` may say that.

use syn::visit::{self, Visit};
use syn::{Expr, ExprCall, ItemFn};

use crate::shipped_source::Module;
use crate::words;

const OF_THE_APP: &str = "of_the_app";
const OF_NOBODY: &str = "shared_with_nobody";
const MAY_CHANGE: &str = "MayChange";
const DOOR_OF_THE_APP: &str = "ontology_atlas::app_shell::act_door";
const OFF_THE_ASYNC_THREADS: &str = "run_blocking";

pub fn offences(modules: &[Module]) -> Vec<String> {
    let of_others = modules
        .iter()
        .filter(|module| module.path.split("::").next() != Some("act_door"));
    of_others.flat_map(offences_of).collect()
}

/// Who else could say of itself that it may change a repository, of every crate but the one that asks.
pub fn second_rights(modules: &[Module]) -> Vec<String> {
    let others = modules.iter().filter(|module| {
        module.path != "act_door::turns" && module.path.split("::").next() != Some("hardened_git")
    });
    let names_it = |module: &&Module| {
        let words = words::of(module);
        let mut paths = words.paths.iter().chain(&words.renamed);
        paths.any(|path| path.last().is_some_and(|name| name == MAY_CHANGE))
    };
    others
        .filter(names_it)
        .map(|module| {
            format!(
                "[I2] `{}` names `{MAY_CHANGE}`: take `&act_door::Turn` instead",
                module.path
            )
        })
        .collect()
}

fn offences_of(module: &Module) -> Vec<String> {
    let words = words::of(module);
    let said = |what: &str| format!("[I2] `{}` {what}", module.path);
    let mut offences = Vec::new();
    let is_the_table = |path: &Vec<String>| path.ends_with(&["act_door".into(), "Turns".into()]);
    if words.renamed.iter().any(is_the_table) {
        offences.push(said("takes `Turns` under another name, which no rule sees"));
    }
    if words.paths.iter().any(|path| is_named(path, OF_NOBODY)) {
        offences.push(said(
            "takes turns of a table nobody shares, so its changes meet no other: ask \
             `Turns::of_the_app`",
        ));
    }
    let mut found = Commands::default();
    module.items.iter().for_each(|item| found.visit_item(item));
    let taken = words.paths.iter().filter(|path| is_named(path, OF_THE_APP));
    let is_a_commands = found.has_one && taken.clone().count() == found.taken_off_async;
    if taken.count() > 0 && !is_a_commands && module.path != DOOR_OF_THE_APP {
        offences.push(said(
            "takes a turn of the app: only a command's own file does, inside `run_blocking`, and \
             lends it as `&Turn`",
        ));
    }
    offences
}

fn is_named(path: &[String], name: &str) -> bool {
    path.ends_with(&["Turns".to_owned(), name.to_owned()])
}

#[derive(Default)]
struct Commands {
    has_one: bool,
    /// How many calls of `run_blocking` stand around what is read now.
    depth: usize,
    taken_off_async: usize,
}

impl<'ast> Visit<'ast> for Commands {
    fn visit_item_fn(&mut self, function: &'ast ItemFn) {
        let mut marks = function.attrs.iter();
        self.has_one |= marks.any(|mark| {
            let name = words::parts_of(mark.path());
            name.last().is_some_and(|name| name == "command")
        });
        visit::visit_item_fn(self, function);
    }

    fn visit_expr_call(&mut self, call: &'ast ExprCall) {
        let runs = matches!(&*call.func, Expr::Path(path)
            if words::parts_of(&path.path).last().is_some_and(|name| name == OFF_THE_ASYNC_THREADS));
        self.depth += usize::from(runs);
        visit::visit_expr_call(self, call);
        self.depth -= usize::from(runs);
    }

    fn visit_path(&mut self, path: &'ast syn::Path) {
        let is_taken = self.depth > 0 && is_named(&words::parts_of(path), OF_THE_APP);
        self.taken_off_async += usize::from(is_taken);
        visit::visit_path(self, path);
    }
}
