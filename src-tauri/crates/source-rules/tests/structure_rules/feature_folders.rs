//! What the Rust side of a small feature may name (`docs/architecture/small-features.md`): no other
//! feature (T18), of the app and its crates only what is listed here (T18), and what waits only in a
//! fetch (T8). It does not see what a program that a fetch runs changes, nor what a plugin does.

use std::collections::BTreeSet;

use crate::app_crate::FEATURES;
use crate::operations;
use crate::shipped_source::Module;
use crate::words;

/// What a feature may name of the app and its crates, each with what it is for. What writes stays off
/// it: a feature that keeps a change asks for it with an act.
const MAY_USE: [(&str, &str); 3] = [
    ("MAIN_WINDOW_LABEL", "to find the window"),
    ("act_door", "to list its operations"),
    ("atlas_contract", "to write an operation"),
];
/// The functions of `std::fs` and `File` that change a file or a folder.
const CHANGES: [&str; 14] = [
    "copy",
    "create",
    "create_dir",
    "create_dir_all",
    "create_new",
    "hard_link",
    "options",
    "remove_dir",
    "remove_dir_all",
    "remove_file",
    "rename",
    "set_permissions",
    "soft_link",
    "write",
];

pub fn offences(modules: &[Module], crates: &BTreeSet<String>) -> Vec<String> {
    let kinds = operations::kinds(modules);
    let fetches: BTreeSet<&str> = kinds
        .iter()
        .filter(|(_, kinds)| kinds.contains(&"fetch"))
        .map(|(path, _)| path.as_str())
        .collect();
    let mut offences = BTreeSet::new();
    for module in modules {
        let shown = &module.path;
        let place: Vec<&str> = shown.split("::").collect();
        let [_, FEATURES, own, ..] = place.as_slice() else {
            continue;
        };
        let paths = words::of(module).paths;
        for path in &paths {
            match in_the_app(&place, path).as_deref() {
                Some([_, FEATURES, other, ..]) if other != own && is_module(other) => {
                    offences.insert(another_feature(shown, other));
                }
                Some([_, FEATURES, ..] | [_]) => {}
                Some([_, named, ..]) => offences.extend(not_listed(shown, named)),
                _ => {
                    if let [first, _, ..] = path.as_slice()
                        && crates.contains(first)
                    {
                        offences.extend(not_listed(shown, first));
                    }
                }
            }
        }
        // A fetch may stand on modules of its own, below its file.
        let is_of_a_fetch = (3..=place.len())
            .filter_map(|end| place.get(..end))
            .any(|above| fetches.contains(above.join("::").as_str()));
        offences.extend(if is_of_a_fetch {
            change(shown, &paths)
        } else {
            let own = format!("ontology_atlas::{FEATURES}::{own}::");
            let beside = fetches.iter().filter_map(|path| path.strip_prefix(&own));
            wait(
                shown,
                &paths,
                &beside.filter_map(|path| path.rsplit("::").next()).collect(),
            )
        });
    }
    offences.into_iter().collect()
}

fn is_module(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_lowercase())
}

fn another_feature(shown: &str, other: &str) -> String {
    format!(
        "[T18] `{shown}` names the feature `{other}`: move what both need down, to `src/shared/` of \
         the page or a crate, so that each can leave alone"
    )
}

/// What a fetch changes, when it should only read.
fn change(shown: &str, paths: &[Vec<String>]) -> Option<String> {
    let path = paths.iter().find(|path| changes_a_file(path))?;
    Some(format!(
        "[T8] `{shown}` changes a file with `{}`: a fetch only reads, and what changes a file is an act",
        path.join("::")
    ))
}

/// What can wait and is named outside a fetch, `fetches` themselves included.
fn wait(shown: &str, paths: &[Vec<String>], fetches: &BTreeSet<&str>) -> Option<String> {
    // The list of the operations names each fetch, and calls none.
    let is_list = shown.ends_with("::operations");
    let mut waits: BTreeSet<&str> = BTreeSet::new();
    for path in paths {
        let is_of_a_module = path.len() > 1 && !is_list;
        waits.extend(path.iter().map(String::as_str).filter(|part| {
            operations::CAN_WAIT.contains(part) || (is_of_a_module && fetches.contains(part))
        }));
    }
    (!waits.is_empty()).then(|| {
        format!(
            "[T8] `{shown}` names `{}`, and a query or a cue may reach it on the thread that draws the \
             window: read in the file of a `Fetch`, and make what changes a file or a program an act",
            waits.into_iter().collect::<Vec<_>>().join("`, `")
        )
    })
}

fn not_listed(shown: &str, other: &str) -> Option<String> {
    if MAY_USE.iter().any(|(listed, _)| *listed == other) {
        return None;
    }
    let listed = MAY_USE.map(|(name, why)| format!("`{name}` {why}"));
    Some(format!(
        "[T18] `{shown}` uses `{other}` of the app, and a feature uses only {}: what changes \
         something is an act; what only reads is listed in `MAY_USE` of \
         `structure_rules/feature_folders.rs` with what it is for",
        listed.join(", ")
    ))
}

fn changes_a_file(path: &[String]) -> bool {
    path.iter().any(|part| part == "OpenOptions")
        || path.windows(2).any(|pair| {
            matches!(pair, [of, does] if matches!(of.as_str(), "fs" | "File") && CHANGES.contains(&does.as_str()))
        })
}

/// `path` from the root of the app crate, when it is written from there or from a module above.
fn in_the_app<'a>(place: &[&'a str], path: &'a [String]) -> Option<Vec<&'a str>> {
    let ups = path.iter().take_while(|part| *part == "super").count();
    let above = match path.first().map(String::as_str) {
        Some("crate") => place.get(..1)?,
        _ if ups > 0 => place.get(..place.len().checked_sub(ups)?)?,
        _ => return None,
    };
    let below = path.iter().skip(ups.max(1)).map(String::as_str);
    Some(above.iter().copied().chain(below).collect())
}
