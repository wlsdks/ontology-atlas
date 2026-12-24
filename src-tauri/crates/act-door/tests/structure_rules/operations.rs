//! Where each operation is written, what it is called and whether its domain lists it.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use syn::{Expr, ImplItem, Item, ItemImpl, Lit, Type};

use crate::shipped_source::{Module, listed_operations};
use crate::words;

/// Each kind of operation with the word its line starts with.
const KINDS: [(&str, &str); 4] = [
    ("Query", "query"),
    ("Fetch", "fetch"),
    ("Cue", "cue"),
    ("Act", "act"),
];
/// The kinds that are answered on the blocking pool, where an operation may wait.
const MAY_WAIT: [&str; 2] = ["fetch", "act"];
/// A generic type that is an operation of its kind for each file it names: `type X = RecordOf<…>;`.
const KINDS_OF_MANY: [(&str, &str); 1] = [("RecordOf", "fetch")];
/// What a file that is answered at once does not name: each can wait, and a cue changes none of them.
pub const CAN_WAIT: [&str; 12] = [
    "fs",
    "net",
    "process",
    "thread",
    "tokio",
    "reqwest",
    "block_on",
    "blocking",
    "confined_files",
    "machine_calls",
    "hardened_git",
    "child_process",
];
/// What the templates hold where a query or a cue says why it never waits.
pub const UNSAID: &str = "say why it never waits";
/// Budget Q36.
const SUMMARY_BYTES: usize = 160;
/// A read is named for what it returns.
const READING_VERBS: [&str; 4] = ["get_", "read_", "list_", "fetch_"];

/// A file of an `operations/` folder that is no test, by the module it should be.
#[derive(Clone, Debug)]
pub struct OperationFile {
    pub shown: String,
    pub module: String,
}

struct Operation {
    type_name: String,
    module: String,
    name: Option<String>,
    summary: Option<String>,
    never_waits: Option<String>,
    /// The word of each kind it implements.
    kinds: Vec<&'static str>,
}

/// Every operation file on disk, whether or not a `mod` line reaches it.
pub fn files(workspace: &Path) -> Vec<OperationFile> {
    let mut crates = vec![("ontology_atlas".to_string(), workspace.join("src"))];
    for folder in children(&workspace.join("crates")) {
        crates.push((stem(&folder).replace('-', "_"), folder.join("src")));
    }
    let mut found = Vec::new();
    for (name, source) in crates {
        collect(workspace, &source, &name, &mut found);
    }
    found
}

fn collect(workspace: &Path, folder: &Path, module: &str, found: &mut Vec<OperationFile>) {
    let is_operations = module.ends_with("::operations");
    for path in children(folder) {
        let name = stem(&path);
        let inner = format!("{module}::{name}");
        if path.is_dir() {
            collect(workspace, &path, &inner, found);
        } else if is_operations
            && path.extension().is_some_and(|ending| ending == "rs")
            && !name.ends_with("_tests")
        {
            let shown = path.strip_prefix(workspace).unwrap_or(&path);
            found.push(OperationFile {
                shown: shown.to_string_lossy().replace('\\', "/"),
                module: inner,
            });
        }
    }
}

fn children(folder: &Path) -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = fs::read_dir(folder)
        .into_iter()
        .flatten()
        .map(|entry| entry.expect("a folder entry").path())
        .collect();
    paths.sort_unstable();
    paths
}

fn stem(path: &Path) -> String {
    let name = path.file_stem().unwrap_or_default();
    name.to_string_lossy().into_owned()
}

/// What T1 to T4 and the naming rules find in `modules`, and the names of the operations they read.
/// An operation of a name in `kept` was a command before, and its callers know it by that name.
pub fn offences(
    files: &[OperationFile],
    modules: &[Module],
    kept: &BTreeSet<String>,
) -> (BTreeSet<String>, Vec<String>) {
    let operations: Vec<Operation> = modules.iter().flat_map(operations_of).collect();
    let mut offences: Vec<String> = files
        .iter()
        .flat_map(|file| file_offences(file, &operations, modules))
        .collect();
    offences.extend(modules.iter().flat_map(|list| line_offences(list, files)));
    for operation in &operations {
        offences.extend(name_offences(operation, kept));
    }
    offences.extend(waiting(&operations, modules));
    offences.extend(shared_names(&operations));
    offences.extend(names_typed_by_hand(&operations, modules));
    let names = operations.into_iter().filter_map(|one| one.name);
    (names.collect(), offences)
}

fn operations_of(module: &Module) -> Vec<Operation> {
    let impls: Vec<(&ItemImpl, String, String)> = module
        .items
        .iter()
        .filter_map(|item| match item {
            Item::Impl(block) => {
                let (_, name, _) = block.trait_.as_ref()?;
                let implemented = name.segments.last()?.ident.to_string();
                Some((block, implemented, type_name(&block.self_ty)?))
            }
            _ => None,
        })
        .collect();
    impls
        .iter()
        .filter(|(_, implemented, _)| implemented == "Operation")
        .map(|(block, _, type_name)| Operation {
            type_name: type_name.clone(),
            module: module.path.clone(),
            name: constant(block, "NAME"),
            summary: constant(block, "SUMMARY"),
            never_waits: impls
                .iter()
                .filter(|(_, _, other)| other == type_name)
                .find_map(|(block, _, _)| constant(block, "NEVER_WAITS")),
            kinds: impls
                .iter()
                .filter(|(_, _, other)| other == type_name)
                .filter_map(|(_, implemented, _)| word_of(&KINDS, implemented))
                .chain(aliased(module, type_name).and_then(|of| word_of(&KINDS_OF_MANY, &of)))
                .collect(),
        })
        .collect()
}

fn word_of(kinds: &[(&str, &'static str)], named: &str) -> Option<&'static str> {
    let (_, word) = kinds.iter().find(|(kind, _)| *kind == named)?;
    Some(*word)
}

/// The type `name` stands for, when `module` names it with `type`.
fn aliased(module: &Module, name: &str) -> Option<String> {
    module.items.iter().find_map(|item| match item {
        Item::Type(alias) if alias.ident == name => type_name(&alias.ty),
        _ => None,
    })
}

/// The kinds of operation each module holds.
pub fn kinds(modules: &[Module]) -> BTreeMap<String, Vec<&'static str>> {
    let mut held: BTreeMap<String, Vec<&'static str>> = BTreeMap::new();
    for one in modules.iter().flat_map(operations_of) {
        held.entry(one.module).or_default().extend(one.kinds);
    }
    held
}

fn type_name(written: &Type) -> Option<String> {
    match written {
        Type::Path(path) => Some(path.path.segments.last()?.ident.to_string()),
        _ => None,
    }
}

fn constant(block: &ItemImpl, wanted: &str) -> Option<String> {
    block.items.iter().find_map(|item| match item {
        ImplItem::Const(found) if found.ident == wanted => match &found.expr {
            Expr::Lit(literal) => match &literal.lit {
                Lit::Str(text) => Some(text.value()),
                _ => None,
            },
            _ => None,
        },
        _ => None,
    })
}

fn file_offences(
    file: &OperationFile,
    operations: &[Operation],
    modules: &[Module],
) -> Vec<String> {
    let shown = &file.shown;
    let (domain, stem) = file.module.rsplit_once("::").unwrap_or_default();
    let unlisted = |word: &str, type_name: &str| {
        format!(
            "[T1] `{shown}` is not registered: add `{word} {stem}::{type_name};` to `operations.rs`"
        )
    };
    if !modules.iter().any(|module| module.path == file.module) {
        return vec![unlisted("fetch", &pascal(stem))];
    }
    let held: Vec<&Operation> = operations
        .iter()
        .filter(|operation| operation.module == file.module)
        .collect();
    let [operation] = held.as_slice() else {
        return vec![format!(
            "[T3] `{shown}` holds {} operations: split it: one operation, one file",
            held.len()
        )];
    };
    let [word] = operation.kinds.as_slice() else {
        return vec![format!(
            "[T3] `{}` of `{shown}` is {} kinds of operation: split it: one operation, one file",
            operation.type_name,
            operation.kinds.len()
        )];
    };
    let mut offences = Vec::new();
    let is_listed = modules
        .iter()
        .filter(|module| module.path == domain)
        .flat_map(lines)
        .any(|(file, type_name)| file == stem && type_name == operation.type_name);
    if !is_listed {
        offences.push(unlisted(word, &operation.type_name));
    }
    if let Some(name) = operation.name.as_deref().filter(|name| *name != stem) {
        offences.push(format!(
            "[R-NAME-16] `{shown}` holds `{name}`: name the file for its operation"
        ));
    }
    offences
}

/// The file and the type of each line of `module`'s list.
fn lines(module: &Module) -> Vec<(String, String)> {
    let mut found = Vec::new();
    for line in module.items.iter().flat_map(listed_operations) {
        let names: Vec<String> = line
            .segments
            .iter()
            .map(|part| part.ident.to_string())
            .collect();
        let [file, type_name] = names.try_into().expect("a line is `kind file::Type;`");
        found.push((file, type_name));
    }
    found
}

/// What a merge that keeps both sides of a list can leave: a line whose file is gone, or one twice.
fn line_offences(list: &Module, files: &[OperationFile]) -> Vec<String> {
    let mut times: BTreeMap<(String, String), usize> = BTreeMap::new();
    for line in lines(list) {
        *times.entry(line).or_default() += 1;
    }
    let place = &list.path;
    let mut offences = Vec::new();
    for ((file, type_name), times) in times {
        if times > 1 {
            offences.push(format!(
                "[T1] `{file}::{type_name}` is listed twice in `{place}`: take one line out"
            ));
        }
        let module = format!("{place}::{file}");
        if !files.iter().any(|one| one.module == module) {
            offences.push(format!(
                "[T1] `{file}::{type_name}` is listed in `{place}` and `operations/{file}.rs` is \
                 not there: take the line out"
            ));
        }
    }
    offences
}

fn name_offences(operation: &Operation, kept: &BTreeSet<String>) -> Vec<String> {
    let type_name = &operation.type_name;
    let mut offences = Vec::new();
    if operation.module.rsplit("::").nth(1) != Some("operations") {
        offences.push(format!(
            "[R-NAME-16] `{type_name}` is an operation in `{}`: write it in its domain's \
             `operations/<name>.rs`",
            operation.module
        ));
    }
    let (Some(name), Some(summary)) = (&operation.name, &operation.summary) else {
        offences.push(format!(
            "[T4] `{type_name}` spells no NAME or no SUMMARY: write each as one text"
        ));
        return offences;
    };
    let is_snake = name
        .split('_')
        .all(|word| !word.is_empty() && word.chars().all(|c| matches!(c, 'a'..='z' | '0'..='9')));
    if !is_snake {
        offences.push(format!(
            "[T4] `{name}` is not lower snake case: write it as `listening_ports`"
        ));
    }
    if name.ends_with("_test") || name.ends_with("_tests") {
        offences.push(format!(
            "[T4] `{name}` ends as the file of an operation's tests does: name it otherwise"
        ));
    }
    if summary.len() > SUMMARY_BYTES {
        offences.push(format!(
            "[T4] the summary of `{name}` is {} bytes, over {SUMMARY_BYTES}: shorten it",
            summary.len()
        ));
    }
    if !kept.contains(name)
        && let Some(fault) = naming_fault(name)
    {
        offences.push(format!("[R-NAME-4] {fault}"));
    }
    let of_name = pascal(name);
    if is_snake && *type_name != of_name {
        offences.push(format!(
            "[R-NAME-6] `{type_name}::NAME` is `{name}`: name the type `{of_name}`"
        ));
    }
    offences
}

/// What R-NAME-4 says against a name for a read.
pub fn naming_fault(name: &str) -> Option<String> {
    if let Some(verb) = READING_VERBS.iter().find(|verb| name.starts_with(**verb)) {
        Some(format!(
            "`{name}` starts with a verb: a query is named for what it returns, `{}`",
            name.trim_start_matches(verb)
        ))
    } else if name.contains('_') {
        None
    } else {
        Some(format!(
            "`{name}` is one word: name its subject first, then what it returns"
        ))
    }
}

/// T8: a query or a cue whose file names what can wait. What its reader does is not seen,
/// but in a feature, whose whole folder `feature_folders.rs` reads.
fn waiting(operations: &[Operation], modules: &[Module]) -> Vec<String> {
    let is_answered_at_once =
        |one: &&Operation| one.kinds.iter().any(|kind| !MAY_WAIT.contains(kind));
    let mut offences = Vec::new();
    for operation in operations.iter().filter(is_answered_at_once) {
        if operation.never_waits.as_deref() == Some(UNSAID) {
            offences.push(format!(
                "[T8] `{}::NEVER_WAITS` is the template's `{UNSAID}`: say what answers it, and why that \
                 is there at once",
                operation.type_name
            ));
        }
        let own = modules.iter().filter(|one| one.path == operation.module);
        let named: BTreeSet<String> = own
            .flat_map(|module| words::of(module).paths)
            .flatten()
            .filter(|part| CAN_WAIT.contains(&part.as_str()))
            .collect();
        if !named.is_empty() {
            offences.push(format!(
                "[T8] `{}` names `{}` and is answered on the thread that draws the window: a read \
                 that can wait is a `Fetch`, and what changes a file or a program is an act",
                operation.type_name,
                named.into_iter().collect::<Vec<_>>().join("`, `")
            ));
        }
    }
    offences
}

fn shared_names(operations: &[Operation]) -> Vec<String> {
    let mut by_name: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
    for operation in operations {
        if let Some(name) = &operation.name {
            by_name.entry(name).or_default().push(&operation.module);
        }
    }
    by_name
        .into_iter()
        .filter(|(_, modules)| modules.len() > 1)
        .map(|(name, modules)| {
            format!(
                "[T4] `{name}` names an operation in each of {}: rename all but one",
                modules.join(" and ")
            )
        })
        .collect()
}

fn names_typed_by_hand(operations: &[Operation], modules: &[Module]) -> Vec<String> {
    let mut offences = Vec::new();
    for module in modules {
        let texts = words::of(module).texts;
        for operation in operations.iter().filter(|one| one.module != module.path) {
            if let Some(name) = &operation.name
                && texts.contains(name)
            {
                offences.push(format!(
                    "[T2] `\"{name}\"` is typed by hand in `{}`: use `{}::NAME`",
                    module.path, operation.type_name
                ));
            }
        }
    }
    offences
}

fn pascal(name: &str) -> String {
    name.split('_')
        .map(|word| {
            let (first, rest) = word.split_at(word.len().min(1));
            format!("{}{rest}", first.to_ascii_uppercase())
        })
        .collect()
}
