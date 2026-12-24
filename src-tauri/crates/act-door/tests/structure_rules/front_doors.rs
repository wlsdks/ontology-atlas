//! T24: a module with a front door says in its top file what others may ask, and its commands,
//! operations and reads stand behind it for the root alone. The root registers them by their path, so
//! the compiler lets every module name one. Every file is read, its tests too.
//!
//! The network has the same kind of door: outside `llm`, `reqwest` lends the names of its headers and
//! nothing that sends.

use crate::tree_names::File;

/// The modules of the app crate that have a front door.
const DOORS: [&str; 4] = ["git", "llm", "open_vault", "vault"];
/// What stands behind a door for the root alone.
const BEHIND: [&str; 3] = ["commands", "operations", "reads"];
const ROOT: &str = "src/lib.rs";
/// The one module that names the HTTP client.
const NETWORK: &str = "src/llm";

pub fn offences(files: &[File]) -> Vec<String> {
    let others = files
        .iter()
        .filter(|file| file.place.starts_with("src/") && file.place != ROOT);
    let named = |file: &File, door: &str, behind: &str| {
        let is_past =
            |pair: &[String]| matches!(pair, [module, part] if module == door && part == behind);
        let mut paths = file.paths.iter();
        paths.any(|path| path.windows(2).any(is_past))
    };
    let is_of = |file: &File, door: &str| {
        file.place
            .strip_prefix("src/")
            .and_then(|place| place.strip_prefix(door))
            .is_some_and(|rest| rest == ".rs" || rest.starts_with('/'))
    };
    others
        .flat_map(|file| {
            let ways = DOORS.into_iter().flat_map(|door| BEHIND.map(|behind| (door, behind)));
            let past = ways.filter(|(door, behind)| !is_of(file, door) && named(file, door, behind));
            past.map(|(door, behind)| {
                format!(
                    "[T24] `{}` names `{door}::{behind}`: only `lib.rs` does, to register them: ask \
                     through what `src/{door}.rs` names",
                    file.place
                )
            })
        })
        .collect()
}

/// A file that names the HTTP client itself, whose sends would pass the transfer log.
pub fn second_clients(files: &[File]) -> Vec<String> {
    let is_client = |path: &Vec<String>| {
        let mut parts = path.iter().skip_while(|part| *part != "reqwest");
        parts.next().is_some() && parts.next().is_none_or(|part| part != "header")
    };
    files
        .iter()
        .filter(|file| {
            let rest = file.place.strip_prefix(NETWORK);
            !rest.is_some_and(|rest| rest == ".rs" || rest.starts_with('/'))
        })
        .filter(|file| file.paths.iter().any(is_client))
        .map(|file| {
            format!(
                "[T24] `{}` names `reqwest`: ask `src/llm.rs` for a `Get`, or send a body with its line",
                file.place
            )
        })
        .collect()
}
