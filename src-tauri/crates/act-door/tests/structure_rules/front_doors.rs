//! T24: a module with a front door says in its top file what others may ask, and its commands stand
//! behind it for the root alone. Tauri finds a command by its path, so the compiler lets every module
//! name one. Every file is read, its tests too.
//!
//! The network has the same kind of door: outside `llm`, `reqwest` lends the names of its headers and
//! nothing that sends.

use crate::tree_names::File;

/// The modules of the app crate that have a front door.
const DOORS: [&str; 2] = ["git", "llm"];
/// What stands behind a door for the root alone: Tauri's commands, and the catalogue's operations.
const BEHIND: [&str; 3] = ["commands", "operations", "reads"];
const ROOT: &str = "src/lib.rs";
/// The one module that names the HTTP client.
const NETWORK: &str = "src/llm";

pub fn offences(files: &[File]) -> Vec<String> {
    let others = files
        .iter()
        .filter(|file| file.place.starts_with("src/") && file.place != ROOT);
    let named = |file: &File, door: &str| {
        let is_past = |part: &str| {
            file.paths.iter().any(|path| {
                path.windows(2)
                    .any(|pair| matches!(pair, [module, named] if module == door && named == part))
            })
        };
        BEHIND.into_iter().find(|part| is_past(part))
    };
    others
        .flat_map(|file| {
            let is_inside = |door: &str| file.place.starts_with(&format!("src/{door}/"));
            let outside = DOORS.into_iter().filter(move |door| !is_inside(door));
            outside.filter_map(move |door| {
                let part = named(file, door)?;
                Some(format!(
                    "[T24] `{}` names `{door}::{part}`: only `lib.rs` does, to register them: ask \
                     through what `src/{door}.rs` names",
                    file.place
                ))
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
