//! R-LIFE-6 and R4: `machine-calls` alone lists the processes of this computer and signals one, and
//! which modules still read a fact that has, or will have, one owner.
//!
//! Clippy refuses the raw calls too (`src-tauri/clippy.toml`) and sees through an alias, but only
//! in the code of the system it runs on. This reads the code of every system, by the names and texts
//! it is written with. So it does not see a program named inside a shell's line (`sh -c "kill 9"`), a
//! folder joined from a constant, or `use libc as c` in code of a system no Clippy run reads.

use std::collections::BTreeSet;

use syn::visit::{self, Visit};
use syn::{Expr, ExprCall, ExprMethodCall, Item, Lit};

use crate::shipped_source::Module;
use crate::words;

/// The one crate that calls the system about its processes.
const PORT: &str = "machine_calls";
/// The real source in it: a module that names it lists processes.
const SOURCE: &str = "KernelProcesses";
/// The two functions of the owner's crate that list for whoever calls them.
const LISTING_FUNCTIONS: [&str; 2] = ["listed_processes", "with_folders"];
/// What starts an owner of this computer's processes, and the one module that may.
const OWNER_START: (&str, &str) = ("of_this_computer", "agents_at_work::running");
/// The crate that reads a kind of fact for every other one, once it has moved there.
const FACT_OWNERS: [(&str, &str); 1] = [("process listing", "machine_facts")];
/// A table of what an agent may run without a question. What it names is no read as long as it is one:
/// with a function in it, or a word for what starts a program or opens a file, it is held to the rule.
const COMMAND_TABLE: &str = "granted_vault::asked_paths::shell_lookup::git_forms";
const STARTS_OR_OPENS: [&str; 7] = [
    "Command",
    "File",
    "confined_files",
    "fs",
    "git_calls",
    "hardened_git",
    "process",
];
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
    let (start, starter) = OWNER_START;
    for module in modules.iter().filter(|module| !is_the_port(module)) {
        let words = words::of(module);
        let starts = words
            .paths
            .iter()
            .any(|path| path.ends_with(&[start.into()]));
        if starts && module.path != starter && crate_of(module) != "machine_facts" {
            offences.insert(format!(
                "[I1] `{}` starts a second owner of this computer's processes: ask the one \
                 `{starter}` holds",
                module.path
            ));
        }
        let calls = Calls::of(module);
        let named: BTreeSet<String> = words
            .paths
            .into_iter()
            .filter_map(|path| {
                let last = path.last()?.clone();
                let from_libc = path.first().is_some_and(|first| first == "libc");
                (last != "kill" || from_libc).then_some(last)
            })
            .collect();
        let signalling_programs: BTreeSet<&String> = words
            .texts
            .iter()
            .filter(|text| names_a_signalling_program(text))
            .collect();
        let signals = named
            .iter()
            .filter(|name| *name == "kill" || RAW_SIGNALS.contains(&name.as_str()))
            .chain(&calls.signalling_programs)
            .chain(signalling_programs);
        offences.extend(signals.map(|call| {
            format!(
                "[R-LIFE-6] `{}` calls `{call}`: signal a `ProcessKey` through `machine-calls`: a \
                 bare process id may be another program",
                module.path
            )
        }));
        let of_one_process: BTreeSet<&String> = words
            .texts
            .iter()
            .filter(|text| text.starts_with("/proc/{"))
            .collect();
        let listings = named
            .iter()
            .filter(|name| RAW_LISTINGS.contains(&name.as_str()))
            .chain(&calls.listings)
            .chain(of_one_process);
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
    let reading = |module: &&Module| !is_the_port(module) && !is_the_command_table(module);
    for module in modules.iter().filter(reading) {
        let words = words::of(module);
        let calls = Calls::of(module);
        let mut add = |kind: &str| {
            if !FACT_OWNERS.contains(&(kind, crate_of(module))) {
                reads.insert(format!("{kind}: {}", module.path));
            }
        };
        let names = |name: &str| words.paths.iter().flatten().any(|part| part == name);
        let says = |text: &str| words.texts.iter().any(|said| said == text);
        let is_porcelain = words
            .texts
            .iter()
            .any(|text| text.starts_with("--porcelain"));
        if names(SOURCE) || calls.asks_for_a_listing {
            add("process listing");
        }
        if (says("status") && is_porcelain) || names(STATUS_ARGUMENTS) {
            add("git status");
        }
        if calls.opens_a_session_folder {
            add("session files");
        }
    }
    reads
}

fn is_the_command_table(module: &Module) -> bool {
    let is_const = |item: &Item| matches!(item, Item::Const(_));
    let words = words::of(module);
    let mut named = words.paths.iter().flatten();
    module.path == COMMAND_TABLE
        && module.items.iter().all(is_const)
        && !named.any(|part| STARTS_OR_OPENS.contains(&part.as_str()))
}

fn is_the_port(module: &Module) -> bool {
    crate_of(module) == PORT
}

fn crate_of(module: &Module) -> &str {
    module.path.split("::").next().unwrap_or_default()
}

/// `/bin/kill`, or a name that is no other word: `kill` alone is one, so it counts only where it is
/// started.
fn names_a_signalling_program(text: &str) -> bool {
    match text.rsplit_once('/') {
        Some((_, program)) => text.starts_with('/') && SIGNALLING_PROGRAMS.contains(&program),
        None => text != "kill" && SIGNALLING_PROGRAMS.contains(&text),
    }
}

/// Whether `folder` is an agent program's session folder. Where the folders above it are written
/// out, one of them starts with a dot: `.claude/projects`, `.config/claude/projects`.
fn is_session_folder(folder: &str) -> bool {
    let (above, last) = folder.rsplit_once('/').unwrap_or(("", folder));
    SESSION_FOLDERS.contains(&last)
        && (above.is_empty() || above.split('/').any(|part| part.starts_with('.')))
}

/// The texts of `a.join("b").join("c")` as one path, from the last part that is no text.
fn joined_folder(call: &ExprMethodCall) -> Option<String> {
    if call.method != "join" {
        return None;
    }
    let last = first_text(call.args.first())?;
    let above = match &*call.receiver {
        Expr::MethodCall(receiver) => joined_folder(receiver),
        _ => None,
    };
    Some(above.map_or_else(|| last.clone(), |above| format!("{above}/{last}")))
}

/// The calls whose first argument says what they do.
#[derive(Default)]
struct Calls {
    listings: BTreeSet<String>,
    signalling_programs: BTreeSet<String>,
    opens_a_session_folder: bool,
    asks_for_a_listing: bool,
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
        self.asks_for_a_listing |= named
            .last()
            .is_some_and(|name| LISTING_FUNCTIONS.contains(&name.as_str()));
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
        self.opens_a_session_folder |=
            joined_folder(call).is_some_and(|folder| is_session_folder(&folder));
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
