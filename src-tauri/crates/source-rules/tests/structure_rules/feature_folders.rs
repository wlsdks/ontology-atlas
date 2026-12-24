//! What the Rust side of a small feature may name (`docs/architecture/small-features.md`): no other
//! feature (T18), of the app and its crates only what is listed here (T18), what waits only in a fetch
//! or an act, and what changes a file only where an act performs (T8). It does not see what a program
//! changes, nor what a plugin does.

use std::collections::BTreeSet;

use syn::{ImplItem, Item};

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
/// The parts of an act that only read, a press or none.
const READS_OF_AN_ACT: [&str; 4] = ["offer", "look", "recorded", "claims"];
const THREE_WAYS: &str = "What has no way back is an act, a person's file is a checked save of the page, \
                          and a repository's change is a command that takes a turn: `pnpm operation:new \
                          -- --kind=act` asks which, and writes it";

pub fn offences(modules: &[Module], crates: &BTreeSet<String>) -> Vec<String> {
    let kinds = operations::kinds(modules);
    let of_kind = |kind: &str| -> BTreeSet<&str> {
        let held = kinds.iter().filter(|(_, kinds)| kinds.contains(&kind));
        held.map(|(path, _)| path.as_str()).collect()
    };
    let (fetches, acts) = (of_kind("fetch"), of_kind("act"));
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
        // A fetch or an act may stand on modules of its own, below its file.
        let is_below = |files: &BTreeSet<&str>| {
            (3..=place.len())
                .filter_map(|end| place.get(..end))
                .any(|above| files.contains(above.join("::").as_str()))
        };
        let of_the_feature = format!("ontology_atlas::{FEATURES}::{own}::");
        let named = |files: &BTreeSet<&'_ str>| -> BTreeSet<String> {
            let beside = files
                .iter()
                .filter_map(|path| path.strip_prefix(&of_the_feature));
            let names = beside.filter_map(|path| path.rsplit("::").next());
            names.map(str::to_string).collect()
        };
        if is_below(&acts) {
            offences.extend(change_before_the_press(module));
        } else if is_below(&fetches) {
            offences.extend(change(shown, &paths, &named(&acts)));
        } else {
            offences.extend(wait(shown, &paths, &(&named(&fetches) | &named(&acts))));
        }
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

/// What a fetch changes, when it should only read: itself, or by a function of the act beside it.
fn change(shown: &str, paths: &[Vec<String>], acts: &BTreeSet<String>) -> Option<String> {
    let of_an_act = |path: &[String]| path.len() > 1 && path.iter().any(|part| acts.contains(part));
    let path = paths
        .iter()
        .find(|path| changes_a_file(path) || of_an_act(path))?;
    Some(format!(
        "[T8] `{shown}` changes a file with `{}`, and a fetch only reads. {THREE_WAYS}",
        path.join("::")
    ))
}

/// What an act changes while it only reads: before the press, or as the press looks again.
fn change_before_the_press(module: &Module) -> Vec<String> {
    let blocks = module.items.iter().filter_map(|item| match item {
        Item::Impl(block) => Some(block),
        _ => None,
    });
    let performs = blocks.filter(|block| {
        let implemented = block
            .trait_
            .as_ref()
            .map(|(_, path, _)| words::parts_of(path));
        implemented.is_some_and(|name| name.last().is_some_and(|last| last == "Performs"))
    });
    let functions = performs
        .flat_map(|block| &block.items)
        .filter_map(|item| match item {
            ImplItem::Fn(function) => Some(function),
            _ => None,
        });
    functions
        .filter_map(|function| {
            let name = function.sig.ident.to_string();
            let paths = words::spelled_in(function);
            let path = paths.iter().find(|path| changes_a_file(path))?;
            READS_OF_AN_ACT.contains(&name.as_str()).then(|| {
                format!(
                    "[T8] `{}` changes a file with `{}` in `{name}`, before a person pressed or as the \
                     press looks again: only `perform` changes something",
                    module.path,
                    path.join("::")
                )
            })
        })
        .collect()
}

/// What can wait and is named outside a fetch and an act, `operations`, the files of both, included.
fn wait(shown: &str, paths: &[Vec<String>], operations: &BTreeSet<String>) -> Option<String> {
    // The list of the operations names each fetch, and calls none.
    let is_list = shown.ends_with("::operations");
    let mut waits: BTreeSet<&str> = BTreeSet::new();
    for path in paths {
        let is_of_a_module = path.len() > 1 && !is_list;
        waits.extend(path.iter().map(String::as_str).filter(|part| {
            crate::operations::CAN_WAIT.contains(part)
                || (is_of_a_module && operations.contains(*part))
        }));
    }
    (!waits.is_empty()).then(|| {
        format!(
            "[T8] `{shown}` names `{}`, and a query or a cue may reach it on the thread that draws the \
             window: read in the file of a `Fetch`. {THREE_WAYS}",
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
        "[T18] `{shown}` uses `{other}` of the app, and a feature uses only {}. {THREE_WAYS}. \
         What only reads is listed in `MAY_USE` of \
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
