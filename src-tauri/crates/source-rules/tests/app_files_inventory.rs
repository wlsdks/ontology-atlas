//! `app-files.toml` against the code: every write call of the Rust the app ships is of a file on the
//! list, and every line of the list is written by the functions it names (R-PERS-1); every line but
//! scratch has the test that a newer build's file is kept as it is (T22).
//!
//! A write call is a call of the standard library, `rustix`, `windows-sys`, SQLite or a plugin that
//! makes, renames or fills a file, found where `use` lines lead, or a call of a function of ours that
//! passes its caller's path on (`other_writers.rs`). Beside the calls, each writer's file names are
//! held against its own lines.
//!
//! It does not see:
//! - a write through a type alias of `File` or through a `pub use … as …` of another module, since
//!   it resolves names and no types; the shipped code has neither;
//! - a file name built when the code runs (`format!`), or one with no ending of `ENDINGS` that is
//!   neither the last part of a write call's argument nor put in place by `with_file_name`;
//! - which folder a function that is given one, and names the file in it, is called with
//!   (`llm_audit::append`);
//! - which of the files it names a listed function still writes, once it writes one of them;
//! - whether a method is ours when its value's type is not written in the function: it then counts
//!   as ours;
//! - a call only a macro makes, unless a plain search of the macro's body finds its name, which
//!   fails;
//! - a write a dependency makes by itself, and what another program the app starts writes (`git`,
//!   `npm`, `tar`, an agent);
//! - a folder made or a file removed;
//! - whether `kind`, `format` and `cap` are true.

#![expect(
    clippy::disallowed_methods,
    clippy::indexing_slicing,
    clippy::panic,
    reason = "this test reads the shipped source, which is no vault; a helper outside a test may fail it"
)]

#[path = "app_files_inventory/file_list.rs"]
mod file_list;
#[path = "app_files_inventory/line_claims.rs"]
mod line_claims;
#[path = "app_files_inventory/names_in_use.rs"]
mod names_in_use;
#[path = "app_files_inventory/newer_cases.rs"]
mod newer_cases;
#[path = "app_files_inventory/other_writers.rs"]
mod other_writers;
#[path = "app_files_inventory/planted_cases.rs"]
mod planted_cases;
#[path = "app_files_inventory/shipped_source.rs"]
mod shipped_source;
#[path = "app_files_inventory/write_calls.rs"]
mod write_calls;

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

use file_list::{Line, Place};
use other_writers::{NAMED_ONLY, NO_APP_FILE, PASSES_ON};
use write_calls::{Function, GivenName, Helpers};

const UNLISTED: &str = "[R-PERS-1] this path is not in app-files.toml: add its line with an owner \
                        and a kind: record, derived, log or scratch";
/// Fewer files than this means the walk broke; the shipped crates hold about 1,200.
const FILES_AT_LEAST: usize = 1_000;

fn workspace() -> PathBuf {
    source_rules::checkout().join("src-tauri")
}

/// What the writers of one name call, and the file names they spell.
#[derive(Default)]
struct Writer {
    calls: BTreeSet<String>,
    names: BTreeSet<String>,
}

struct Inventory<'a> {
    functions: &'a [Function],
    lines: &'a [Line],
    passes_on: &'a [&'a str],
    no_app_file: &'a [&'a str],
    named_only: &'a [(&'a str, &'a str)],
}

impl<'a> Inventory<'a> {
    fn offences(&self) -> Vec<String> {
        let helpers = Helpers::of(self.functions, self.passes_on);
        let mut writers: BTreeMap<&str, Writer> = BTreeMap::new();
        for function in self.functions {
            let calls = function.write_calls(&helpers);
            if !calls.is_empty() {
                let writer = writers.entry(&function.name).or_default();
                writer.calls.extend(calls);
                writer.names.extend(self.names_in(function, &helpers));
            }
        }
        let mut offences = self.unlisted(&writers);
        offences.extend(self.unlisted_names(&writers));
        offences.extend(self.in_macros(&helpers));
        offences.extend(self.idle_entries(&writers));
        offences.extend(self.dead_lines(&writers));
        offences
    }

    /// The texts a function spells, those of the constants it names included.
    fn texts_of(&self, function: &'a Function) -> impl Iterator<Item = &'a str> {
        let named: BTreeSet<&str> = function.named().collect();
        self.functions
            .iter()
            .filter(move |other| named.contains(other.name.as_str()) && other.is_a_constant())
            .chain([function])
            .flat_map(|other| other.texts.iter().map(String::as_str))
    }

    /// The file names a writer spells: each text with a data file's ending, and whatever its write
    /// calls are given.
    fn names_in(&self, function: &'a Function, helpers: &Helpers<'_>) -> BTreeSet<String> {
        let given = function
            .given_names(helpers)
            .flat_map(|name| match name {
                GivenName::Text(text) => vec![text.as_str()],
                GivenName::Constant(constant) => self
                    .functions
                    .iter()
                    .filter(|other| other.name == *constant)
                    .flat_map(|other| other.texts.iter().map(String::as_str))
                    .collect(),
            })
            .filter_map(|text| text.rsplit('/').next());
        self.texts_of(function)
            .filter_map(file_name_in)
            .chain(given)
            .map(ToString::to_string)
            .collect()
    }

    fn unlisted(&self, writers: &BTreeMap<&str, Writer>) -> Vec<String> {
        let listed: BTreeSet<String> = self.lines.iter().flat_map(Line::writers).collect();
        let mut offences = Vec::new();
        for (name, writer) in writers {
            let beside = self.passes_on.contains(name) || self.no_app_file.contains(name);
            match (listed.contains(*name), beside) {
                (true, true) => offences.push(format!(
                    "[R-PERS-1] `{name}` is both a line's writer and one of `other_writers.rs`: \
                     keep one"
                )),
                (false, false) => offences.push(format!(
                    "{UNLISTED}: `{name}` calls {:?}. If its caller gives it the path, list it in \
                     PASSES_ON of `other_writers.rs`; if it writes no file of the app's own, or it \
                     writes nothing, list it in NO_APP_FILE there",
                    writer.calls
                )),
                _ => {}
            }
        }
        offences
    }

    /// Each writer names the files of its own lines and no other; one with no line names none.
    fn unlisted_names(&self, writers: &BTreeMap<&str, Writer>) -> Vec<String> {
        let mut own: BTreeMap<String, BTreeSet<&str>> = BTreeMap::new();
        for line in self.lines {
            for writer in line.writers() {
                own.entry(writer).or_default().extend(line.fixed_name());
            }
        }
        let mut unused: BTreeSet<(&str, &str)> = self.named_only.iter().copied().collect();
        let mut offences = Vec::new();
        // A writer nothing lists needs its line first (`unlisted`).
        let known = |writer: &str| {
            own.contains_key(writer)
                || self.passes_on.contains(&writer)
                || self.no_app_file.contains(&writer)
        };
        for (writer, name) in writers
            .iter()
            .filter(|(writer, _)| known(writer))
            .flat_map(|(writer, found)| found.names.iter().map(|name| (*writer, name.as_str())))
        {
            let is_own = own.get(writer).is_some_and(|names| names.contains(name));
            if !unused.remove(&(writer, name)) && !is_own {
                offences.push(format!(
                    "{UNLISTED}: `{writer}` names `{name}`, and no line of that name has it as a \
                     writer. If it does not write that file, list the two in NAMED_ONLY of \
                     `other_writers.rs`"
                ));
            }
        }
        offences.extend(unused.iter().map(|(writer, name)| {
            format!(
                "[R-PERS-1] `{writer}` no longer writes a file and names `{name}`: remove its \
                 entry from NAMED_ONLY of `other_writers.rs`"
            )
        }));
        offences
    }

    fn in_macros(&self, helpers: &Helpers<'_>) -> Vec<String> {
        self.functions
            .iter()
            .filter_map(|function| {
                let found = function.in_macros(helpers);
                (!found.is_empty()).then(|| {
                    format!(
                        "{UNLISTED}: a macro in `{}` holds {found:?}, which nothing here can read: \
                         move the call out of the macro, whether it writes or not",
                        function.name
                    )
                })
            })
            .collect()
    }

    fn idle_entries(&self, writers: &BTreeMap<&str, Writer>) -> Vec<String> {
        self.passes_on
            .iter()
            .chain(self.no_app_file)
            .filter(|name| !writers.contains_key(*name))
            .map(|name| {
                format!(
                    "[R-PERS-1] `{name}` of `other_writers.rs` makes no write call: remove its \
                     entry, or give it the function's new name"
                )
            })
            .collect()
    }

    fn dead_lines(&self, writers: &BTreeMap<&str, Writer>) -> Vec<String> {
        let mut offences = Vec::new();
        for line in self.lines.iter().filter(|line| !line.is_the_pages()) {
            let idle: Vec<String> = line
                .writers()
                .filter(|writer| !writers.contains_key(writer.as_str()))
                .collect();
            if line.written_by.is_empty() || !idle.is_empty() {
                offences.push(format!(
                    "[R-PERS-1] nothing writes `{}` as its line in app-files.toml says: remove the \
                     line, or name its writers ({idle:?} makes no write call)",
                    shown(line)
                ));
            } else if let Some(name) = line.fixed_name()
                && !self.is_spelled(line, name)
            {
                offences.push(format!(
                    "[R-PERS-1] nothing writes `{}` as its line in app-files.toml says: no shipped \
                     code of its owner spells `{name}`",
                    shown(line)
                ));
            }
        }
        offences
    }

    /// Whether the owner's crate, or a constant its writers name, spells the file's name.
    fn is_spelled(&self, line: &Line, name: &str) -> bool {
        let owner_crate = line.owner.split("::").next().unwrap_or_default();
        let writers: BTreeSet<String> = line.writers().collect();
        // The log plugin adds the extension.
        let stem = (line.place == Place::Log).then(|| name.trim_end_matches(".log"));
        let spells = |text: &str| text.rsplit('/').next() == Some(name) || Some(text) == stem;
        self.functions.iter().any(|function| {
            (function.name.split("::").next() == Some(owner_crate)
                && function.texts.iter().any(|text| spells(text)))
                || (writers.contains(&function.name) && self.texts_of(function).any(spells))
        })
    }
}

/// The name of a data file `text` spells, by an ending the app's own files use.
fn file_name_in(text: &str) -> Option<&str> {
    const ENDINGS: [&str; 9] = [
        ".json",
        ".jsonl",
        ".lock",
        ".log",
        ".marker",
        ".safetensors",
        ".sqlite",
        ".toml",
        ".txt",
    ];
    let name = text.rsplit('/').next()?;
    let whole = !name.contains(|part: char| part.is_whitespace() || "{}*<>".contains(part));
    (whole
        && ENDINGS
            .iter()
            .any(|ending| name.len() > ending.len() && name.ends_with(ending)))
    .then_some(name)
}

/// A line's path as `docs/architecture/detail/persistence.md` writes it.
fn shown(line: &Line) -> String {
    match line.place {
        Place::Vault => format!(".ontology-atlas/{}", line.path),
        Place::Repository => format!("<git common folder>/ontology-atlas/{}", line.path),
        _ => line.path.clone(),
    }
}

fn first_names(entries: &[(&'static str, &str)]) -> Vec<&'static str> {
    entries.iter().map(|(name, _)| *name).collect()
}

#[test]
fn every_file_the_app_writes_has_a_line_in_app_files_toml() {
    let source = shipped_source::read(&workspace());
    assert!(
        source.files > FILES_AT_LEAST,
        "only {} files were read",
        source.files
    );
    let functions = write_calls::functions(&source.modules);
    let lines = file_list::read(&workspace().join("app-files.toml"));
    let mut offences = Inventory {
        functions: &functions,
        lines: &lines,
        passes_on: &PASSES_ON,
        no_app_file: &first_names(&NO_APP_FILE),
        named_only: &NAMED_ONLY.map(|(writer, name, _)| (writer, name)),
    }
    .offences();
    let modules: BTreeSet<&str> = source
        .modules
        .iter()
        .map(|module| module.path.as_str())
        .collect();
    offences.extend(line_claims::offences(&lines, &modules));
    offences.extend(newer_cases::offences(
        &lines,
        &newer_cases::NO_CASE_YET,
        &newer_cases::tests_of(&source),
    ));
    assert!(offences.is_empty(), "{}", offences.join("\n"));
}
