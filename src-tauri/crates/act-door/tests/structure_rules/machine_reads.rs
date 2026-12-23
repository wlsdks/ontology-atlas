//! R-LIFE-6 and R4: `machine-calls` alone lists the processes of this computer and signals one, and
//! which modules still read a fact that has, or will have, one owner.
//!
//! Clippy refuses the raw calls too (`src-tauri/clippy.toml`) and sees through an alias, but only
//! in the code of the system it runs on. This reads the code of every system.

use std::collections::BTreeSet;

use syn::visit::{self, Visit};
use syn::{Expr, ExprCall, ExprMethodCall, Item, Lit};

use crate::shipped_source::Module;
use crate::words;

/// The one crate that calls the system about its processes.
const PORT: &str = "machine_calls";
/// The real source in it: a module that names it lists processes.
const SOURCE: &str = "KernelProcesses";
/// The one owner of what runs on this computer, which lists it for all.
const OWNER: &str = "machine_facts";
const RAW_LISTINGS: [&str; 7] = [
    "proc_listallpids",
    "proc_listpids",
    "proc_listpgrppids",
    "proc_listchildpids",
    "CreateToolhelp32Snapshot",
    "EnumProcesses",
    "K32EnumProcesses",
];
const RAW_SIGNALS: [&str; 7] = [
    "killpg",
    "kill_process",
    "kill_process_group",
    "kill_current_process_group",
    "pidfd_send_signal",
    "TerminateProcess",
    "TerminateJobObject",
];
const LISTING_PROGRAMS: [&str; 5] = ["ps", "pgrep", "lsof", "tasklist", "wmic"];
const SIGNALLING_PROGRAMS: [&str; 4] = ["kill", "pkill", "killall", "taskkill"];
/// What `git status` is asked for by, where the two words do not stand together.
const STATUS_ARGUMENTS: &str = "PORCELAIN_STATUS";
/// Where the agent programs keep the files of their sessions, under their home folder.
const SESSION_FOLDERS: [&str; 2] = ["projects", "sessions"];

/// Where a module calls the system itself.
pub fn offences(modules: &[Module]) -> Vec<String> {
    let mut offences = BTreeSet::new();
    for module in modules.iter().filter(|module| !is_the_port(module)) {
        let calls = Calls::of(module);
        let named: BTreeSet<String> = words::of(module)
            .paths
            .into_iter()
            .filter_map(|path| {
                let last = path.last()?.clone();
                let from_libc = path.first().is_some_and(|first| first == "libc");
                (last != "kill" || from_libc).then_some(last)
            })
            .collect();
        let signals = named
            .iter()
            .filter(|name| *name == "kill" || RAW_SIGNALS.contains(&name.as_str()))
            .chain(&calls.signalling_programs);
        offences.extend(signals.map(|call| {
            format!(
                "[R-LIFE-6] `{}` calls `{call}`: signal a `ProcessKey` through `machine-calls`: a \
                 bare process id may be another program",
                module.path
            )
        }));
        let of_one_process: BTreeSet<String> = words::of(module)
            .texts
            .into_iter()
            .filter(|text| text.starts_with("/proc/{"))
            .collect();
        let listings = named
            .iter()
            .filter(|name| RAW_LISTINGS.contains(&name.as_str()))
            .chain(&calls.listings)
            .chain(&of_one_process);
        offences.extend(listings.map(|call| {
            format!(
                "[R4] `{}` lists processes with `{call}`: ask `machine_calls::processes`, which \
                 says when the system refuses",
                module.path
            )
        }));
    }
    offences.into_iter().collect()
}

/// The modules that read what a fact owner is to read for all, one line for each kind of read.
pub fn unowned_reads(modules: &[Module]) -> BTreeSet<String> {
    let mut reads = BTreeSet::new();
    for module in modules.iter().filter(|module| !is_the_port(module)) {
        let words = words::of(module);
        let names = |name: &str| words.paths.iter().flatten().any(|part| part == name);
        let says = |text: &str| words.texts.iter().any(|said| said == text);
        let is_porcelain = words
            .texts
            .iter()
            .any(|text| text.starts_with("--porcelain"));
        if names(SOURCE) && crate_of(module) != Some(OWNER) {
            reads.insert(format!("process listing: {}", module.path));
        }
        if (says("status") && is_porcelain) || names(STATUS_ARGUMENTS) {
            reads.insert(format!("git status: {}", module.path));
        }
        if Calls::of(module).opens_a_session_folder {
            reads.insert(format!("session files: {}", module.path));
        }
    }
    reads
}

fn is_the_port(module: &Module) -> bool {
    crate_of(module) == Some(PORT)
}

fn crate_of(module: &Module) -> Option<&str> {
    module.path.split("::").next()
}

/// The calls whose first argument says what they do.
#[derive(Default)]
struct Calls {
    listings: BTreeSet<String>,
    signalling_programs: BTreeSet<String>,
    opens_a_session_folder: bool,
}

impl Calls {
    fn of(module: &Module) -> Self {
        let mut calls = Self::default();
        module.items.iter().for_each(|item: &Item| {
            calls.visit_item(item);
        });
        calls
    }
}

impl<'ast> Visit<'ast> for Calls {
    fn visit_expr_call(&mut self, call: &'ast ExprCall) {
        let named = match &*call.func {
            Expr::Path(path) => words::parts_of(&path.path),
            _ => Vec::new(),
        };
        let said = first_text(call.args.first());
        match (named.last().map(String::as_str), said) {
            (Some("read_dir" | "new" | "from"), Some(folder)) if folder == "/proc" => {
                self.listings.insert(folder);
            }
            (Some("new"), Some(program)) if named.iter().rev().nth(1).is_some_and(is_command) => {
                let name = program.rsplit('/').next().unwrap_or_default();
                if LISTING_PROGRAMS.contains(&name) {
                    self.listings.insert(program);
                } else if SIGNALLING_PROGRAMS.contains(&name) {
                    self.signalling_programs.insert(program);
                }
            }
            _ => {}
        }
        visit::visit_expr_call(self, call);
    }

    fn visit_expr_method_call(&mut self, call: &'ast ExprMethodCall) {
        self.opens_a_session_folder |= call.method == "join"
            && first_text(call.args.first())
                .is_some_and(|folder| SESSION_FOLDERS.contains(&folder.as_str()));
        visit::visit_expr_method_call(self, call);
    }
}

fn is_command(name: &String) -> bool {
    name == "Command"
}

fn first_text(argument: Option<&Expr>) -> Option<String> {
    let argument = match argument? {
        Expr::Reference(reference) => &reference.expr,
        other => other,
    };
    match argument {
        Expr::Lit(literal) => match &literal.lit {
            Lit::Str(text) => Some(text.value()),
            _ => None,
        },
        _ => None,
    }
}
