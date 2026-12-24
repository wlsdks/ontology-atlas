//! The names and places of every crate's files, test code included: R-NAME-2, R-NAME-3, R-NAME-8,
//! R-NAME-11, R-NAME-14, R-NAME-17 and R-TEST-10.
//!
//! It does not see:
//! - a name for a kind this file does not list, and a version inside a longer name: a data format
//!   has one of its own;
//! - whether a test's name is true, only that it is no `test_…` and has three words;
//! - an event announced through a wrapper that is given its name;
//! - a `tests/` file that tests one module and is named for something else: the source does not say
//!   whether `vault-edit/tests/whole_keys.rs` asks about one module or about the whole crate;
//! - where a test stands under `src/`, which R-TEST-10 asks only of new files.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use syn::{Expr, Item, ItemFn, Stmt};

use crate::marks::{self, Call, Marks};
use crate::service_crates;
use crate::shipped_source::Module;

const KINDS: [&str; 9] = [
    "util", "utils", "helper", "helpers", "common", "misc", "types", "manager", "managers",
];
const LABELS: [&str; 4] = ["new", "old", "tmp", "temp"];
const PATTERNS: [&str; 6] = ["Manager", "Service", "Handler", "Helper", "Util", "Impl"];
/// How Tauri announces an event by its name, and which argument the name is.
const ANNOUNCES: [(&str, usize); 5] = [
    ("emit", 0),
    ("emit_str", 0),
    ("emit_filter", 0),
    ("emit_to", 1),
    ("emit_str_to", 1),
];

/// One file of the tree, by its path from the workspace.
pub struct File {
    pub place: String,
    pub marks: Marks,
}

/// Something a rule refuses unless `line` is on the list `list` of `shrinking-lists.toml`.
#[derive(Debug)]
pub struct Offender {
    pub list: &'static str,
    pub line: String,
    pub said: String,
}

pub fn files(workspace: &Path) -> Vec<File> {
    let places = service_crates::all_files(workspace).into_iter();
    let read = places.map(|file| {
        let text = fs::read_to_string(&file).expect("a file is text");
        let place = file.strip_prefix(workspace).expect("under the workspace");
        planted_file(&place.to_string_lossy().replace('\\', "/"), &text)
    });
    let mut files: Vec<File> = read.collect();
    files.sort_by(|one, other| one.place.cmp(&other.place));
    files
}

/// A file given as text.
pub fn planted_file(place: &str, text: &str) -> File {
    let parsed = syn::parse_file(text).unwrap_or_else(|error| panic!("{place}: {error}"));
    File {
        place: place.to_string(),
        marks: marks::of(&parsed),
    }
}

pub fn offenders(files: &[File]) -> Vec<Offender> {
    let mut offenders = Vec::new();
    let mut add = |list, line: &str, said| {
        offenders.push(Offender {
            list,
            line: line.to_string(),
            said,
        });
    };
    let places: BTreeSet<&str> = files.iter().map(|file| file.place.as_str()).collect();
    for file in files {
        let place = &file.place;
        for named in paths_named_for_a_kind(place) {
            let said = format!(
                "[R-NAME-2] `{named}` is named for a kind: name it for what its types describe"
            );
            add("kind_names", named, said);
        }
        if place.ends_with("/mod.rs") {
            let said = format!("[R-NAME-3] new `{place}`: write `name.rs` beside the folder");
            add("mod_files", place, said);
        }
        if let Some(module) = module_tested_from_outside(file, files, &places) {
            let said = format!(
                "[R-TEST-10] `{place}` tests one module from outside: move it beside the module, \
                 `{module}`"
            );
            add("tests_from_outside", place, said);
        }
    }
    offenders
}

/// Each folder and file of `place` named for a kind or by a label, `_tests` left out.
fn paths_named_for_a_kind(place: &str) -> impl Iterator<Item = &str> {
    let ends = place.match_indices('/').map(|(at, _)| at);
    let paths = ends.chain([place.len()]).map(|end| &place[..end]);
    paths.filter(|path| {
        let name = path.rsplit('/').next().unwrap_or_default();
        let name = name.strip_suffix(".rs").unwrap_or(name);
        let name = name.strip_suffix("_tests").unwrap_or(name);
        let last = name.rsplit('_').next().unwrap_or(name);
        let is_a_version = name.strip_prefix('v').is_some_and(is_number);
        KINDS.contains(&name)
            || LABELS.contains(&name)
            || is_a_version
            || is_an_option_letter(name)
            || last != name && last != "types" && last != "common" && KINDS.contains(&last)
    })
}

fn is_number(text: &str) -> bool {
    !text.is_empty() && text.chars().all(|letter| letter.is_ascii_digit())
}

/// `b.rs`, `option_b.rs`.
fn is_an_option_letter(name: &str) -> bool {
    name.strip_prefix("option_").unwrap_or(name).len() == 1
}

/// The module of its crate that a file right under `tests/` is named for, unless the file starts
/// the crate's own program, which Cargo names to no test under `src/`.
fn module_tested_from_outside(
    file: &File,
    files: &[File],
    places: &BTreeSet<&str>,
) -> Option<String> {
    let (home, name) = file.place.split_once("tests/")?;
    let stem = name.strip_suffix(".rs")?;
    if home.contains("/src/") || stem.contains('/') {
        return None;
    }
    let starts_the_program = |file: &File| {
        let mut calls = file.marks.calls.iter();
        calls.any(|call| {
            called(call, "env!") && format!("{:?}", call.arguments).contains("CARGO_BIN_EXE_")
        })
    };
    let shared = format!("{home}tests/support/");
    let brings_the_program = |other: &&File| other.place.starts_with(&shared);
    if starts_the_program(file)
        || files
            .iter()
            .filter(brings_the_program)
            .any(starts_the_program)
    {
        return None;
    }
    let source = format!("{home}src/");
    let of_the_module = [format!("/{stem}.rs"), format!("/{stem}/mod.rs")];
    let mut of_the_crate = places.iter().filter(|place| place.starts_with(&source));
    let module = of_the_crate.find(|place| of_the_module.iter().any(|end| place.ends_with(end)))?;
    Some((*module).to_string())
}

pub fn called(call: &Call, name: &str) -> bool {
    call.path.last().is_some_and(|last| last == name)
}

pub fn type_name_offences(files: &[File]) -> Vec<String> {
    let types = files.iter().flat_map(|file| {
        let types = file.marks.types.iter();
        types.map(|(keyword, name)| (keyword, name, &file.place))
    });
    types
        .filter(|(_, name, _)| PATTERNS.iter().any(|pattern| name.ends_with(pattern)))
        .map(|(keyword, name, place)| {
            format!(
                "[R-NAME-11] `{keyword} {name}` in `{place}`: name what it holds or decides (an \
                 owner, an actor, a table)"
            )
        })
        .collect()
}

pub fn test_name_offences(files: &[File]) -> Vec<String> {
    let tests = files.iter().flat_map(|file| {
        let names = file.marks.tests.iter();
        names.map(|name| (name, &file.place))
    });
    tests
        .filter(|(name, _)| name.starts_with("test_") || name.split('_').count() < 3)
        .map(|(name, place)| {
            format!(
                "[R-NAME-14] test `{name}` in `{place}`: name the behaviour and its condition as a \
                 sentence"
            )
        })
        .collect()
}

/// The events shipped code announces to the page by name, each as `<module>: <name>`.
pub fn named_events(modules: &[Module]) -> Vec<Offender> {
    let mut events = Vec::new();
    for module in modules {
        let marks = module_marks(module);
        let uses_tauri = crate::words::of(module).paths.iter().any(|path| {
            path.first().is_some_and(|first| first == "tauri")
                && path.iter().any(|part| part == "Emitter")
        });
        for call in marks.calls.iter().filter(|_| uses_tauri) {
            let at = ANNOUNCES.iter().find(|(name, _)| called(call, name));
            let Some(event) = at.and_then(|(_, at)| call.arguments.get(*at)) else {
                continue;
            };
            let event = event.to_string();
            let line = format!("{}: {}", module.path, event.trim_matches('"'));
            let said = format!(
                "[R-NAME-8] `emit({event})` in `{}` is outside the signal hub: declare a topic in \
                 `topics!`",
                module.path
            );
            events.push(Offender {
                list: "named_events",
                line,
                said,
            });
        }
    }
    events
}

pub fn module_marks(module: &Module) -> Marks {
    marks::of(&syn::File {
        shebang: None,
        attrs: Vec::new(),
        items: module.items.clone(),
    })
}

/// Of `operations.rs` everywhere, and of a service crate's `lib.rs` and `ports.rs`: any other
/// `ports.rs` may be about a network's ports, as that of `work_status/load/` is.
pub fn one_kind_of_line_offences(workspace: &Path) -> Vec<String> {
    let mut read: Vec<PathBuf> = service_crates::all_files(workspace);
    let services = service_crates::folders(workspace);
    let is_of_a_service = |file: &Path| {
        let mut sources = services.iter().map(|(_, folder)| folder.join("src"));
        sources.any(|source| file.parent() == Some(&source))
    };
    read.retain(|file| {
        let is_source = file.components().any(|part| part.as_os_str() == "src")
            && !file.components().any(|part| part.as_os_str() == "tests");
        match file.file_name().and_then(|name| name.to_str()) {
            Some("operations.rs") => is_source,
            Some("lib.rs" | "ports.rs") => is_of_a_service(file),
            _ => false,
        }
    });
    let offences = read.iter().flat_map(|file| {
        let place = file.strip_prefix(workspace).unwrap_or(file);
        let text = fs::read_to_string(file).expect("a file is text");
        line_offences(&place.to_string_lossy().replace('\\', "/"), &text)
    });
    offences.collect()
}

pub fn line_offences(place: &str, text: &str) -> Vec<String> {
    let parsed = syn::parse_file(text).expect("the file parses");
    let name = place.rsplit('/').next().unwrap_or(place);
    let instead = match name {
        "operations.rs" => "it lists operations, put the logic in `operations/<name>.rs`",
        "lib.rs" => "it holds `mod` lines, named exports and `register`: put the rest in a module",
        _ => "it holds traits: put the rest beside what uses it",
    };
    let holds = |item: &Item| match item {
        Item::Use(_) => None,
        Item::Mod(module) if module.content.is_none() => None,
        Item::Trait(_) if name == "ports.rs" => None,
        Item::Fn(function) if name != "ports.rs" && only_registers(function) => None,
        Item::Macro(call) if name == "operations.rs" && spells(&call.mac) => None,
        Item::Fn(_) => Some("a function body"),
        _ => Some("more than its lines"),
    };
    let held: BTreeSet<&str> = parsed.items.iter().filter_map(holds).collect();
    held.iter()
        .map(|held| format!("[R-NAME-17] `{place}` holds {held}: {instead}"))
        .collect()
}

fn spells(of: &syn::Macro) -> bool {
    let last = of.path.segments.last();
    last.is_some_and(|name| name.ident == "spelled_before_the_rules")
}

/// Whether `function` is `register` and each of its statements is one plain call.
fn only_registers(function: &ItemFn) -> bool {
    let is_a_line = |statement: &Stmt| {
        let Stmt::Expr(line, _) = statement else {
            return false;
        };
        let arguments = match line {
            Expr::Call(call) => &call.args,
            Expr::MethodCall(call) => &call.args,
            _ => return false,
        };
        !arguments.iter().any(|argument| {
            matches!(
                argument,
                Expr::Closure(_) | Expr::Block(_) | Expr::If(_) | Expr::Match(_)
            )
        })
    };
    function.sig.ident == "register" && function.block.stmts.iter().all(is_a_line)
}
