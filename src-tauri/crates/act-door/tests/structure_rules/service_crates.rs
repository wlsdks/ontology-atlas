//! The shape of a service crate, whose fact has one owner: T19 and R-LINT-6 of its `lib.rs`, R-NAME-18
//! of its `limits.rs`; and of every crate, what a port is named (R-NAME-10) and that it has one fake
//! (R-TEST-4).

use std::fs;
use std::path::{Path, PathBuf};

use quote::ToTokens as _;
use syn::{Item, UseTree, Visibility};

use crate::shipped_source::Module;

/// Each port with a scripted stand-in, and the crate both live in.
const PORTS: [(&str, &str); 1] = [("Processes", "machine-calls")];
const BUDGETS: &str = "../docs/architecture/quality-and-budgets.md";

/// The folder of each workspace crate whose manifest says it is a service.
pub fn folders(workspace: &Path) -> Vec<(String, PathBuf)> {
    let entries = fs::read_dir(workspace.join("crates")).expect("the crates");
    let folders = entries.map(|entry| entry.expect("an entry").path());
    let mut services: Vec<(String, PathBuf)> = folders
        .filter_map(|folder| {
            let manifest: toml::Table = fs::read_to_string(folder.join("Cargo.toml"))
                .ok()?
                .parse()
                .expect("a manifest is TOML");
            let kind = manifest["package"]["metadata"]["atlas"]["kind"].as_str();
            let name = folder.file_name()?.to_str()?.to_string();
            (kind == Some("service")).then_some((name, folder))
        })
        .collect();
    services.sort();
    services
}

/// The ids of the budgets, as `Q3`.
pub fn budgets(workspace: &Path) -> Vec<String> {
    let text = fs::read_to_string(workspace.join(BUDGETS)).expect("the budgets");
    let rows = text.lines().filter_map(|line| line.strip_prefix("| **Q"));
    rows.filter_map(|row| row.split_once("**"))
        .map(|(number, _)| format!("Q{number}"))
        .collect()
}

pub fn offences(name: &str, folder: &Path, budgets: &[String]) -> Vec<String> {
    let read = |file: &str| fs::read_to_string(folder.join("src").join(file)).ok();
    let mut offences = surface_offences(name, &read("lib.rs").expect("a library"));
    offences.extend(limit_offences(
        &read("limits.rs").unwrap_or_default(),
        budgets,
    ));
    offences
}

pub fn surface_offences(name: &str, lib: &str) -> Vec<String> {
    let parsed = syn::parse_file(lib).expect("a library parses");
    let attributes = parsed.attrs.iter();
    let attributes: Vec<String> = attributes
        .map(|one| one.meta.to_token_stream().to_string().replace(' ', ""))
        .collect();
    let says = |attribute: &str| attributes.iter().any(|one| one == attribute);
    let mut offences = Vec::new();
    if !says("forbid(unsafe_code)") {
        offences.push(format!(
            "[R-LINT-6] crate `{name}` is a service crate and does not forbid `unsafe_code`: add \
             `#![forbid(unsafe_code)]`"
        ));
    }
    let closes = "make it private, or export it from lib.rs";
    if !says("deny(unreachable_pub)") {
        offences.push(format!(
            "[T19] `{name}` may hold a public item its lib.rs does not export: add \
             `#![deny(unreachable_pub)]`, then {closes}"
        ));
    }
    for item in &parsed.items {
        let opened = match item {
            Item::Mod(module) if is_public(&module.vis) => format!("module `{}`", module.ident),
            Item::Use(exported) if is_public(&exported.vis) && has_glob(&exported.tree) => {
                "everything of a module".to_string()
            }
            _ => continue,
        };
        offences.push(format!("[T19] `{name}` exports {opened}: {closes} by name"));
    }
    offences
}

const fn is_public(visibility: &Visibility) -> bool {
    matches!(visibility, Visibility::Public(_))
}

fn has_glob(tree: &UseTree) -> bool {
    match tree {
        UseTree::Glob(_) => true,
        UseTree::Path(path) => has_glob(&path.tree),
        UseTree::Group(group) => group.items.iter().any(has_glob),
        UseTree::Name(_) | UseTree::Rename(_) => false,
    }
}

/// Reads lines, since `syn` keeps no comment; `cargo fmt` leaves a constant's comment at its end.
pub fn limit_offences(limits: &str, budgets: &[String]) -> Vec<String> {
    let parsed = syn::parse_file(limits).expect("the limits parse");
    let constants = parsed.items.iter().filter_map(|item| match item {
        Item::Const(constant) => Some(constant.ident.to_string()),
        _ => None,
    });
    constants
        .filter(|name| !cites(limits, name, budgets))
        .map(|name| {
            format!(
                "[R-NAME-18] limit `{name}` cites no budget: add `// Q<n>`, or say \
                 `// not a budget: <reason>`"
            )
        })
        .collect()
}

fn cites(limits: &str, name: &str, budgets: &[String]) -> bool {
    let declared = format!("const {name}:");
    let from = limits.lines().skip_while(|line| !line.contains(&declared));
    let comment = from
        .take_while(|line| !line.is_empty())
        .find_map(|line| line.split_once("; // "));
    comment.is_some_and(|(_, said)| {
        budgets.iter().any(|id| id == said)
            || said
                .strip_prefix("not a budget: ")
                .is_some_and(|reason| !reason.is_empty())
    })
}

/// A trait named for the pattern instead of the need.
pub fn port_name_offences(modules: &[Module]) -> Vec<String> {
    let items = modules.iter().flat_map(|module| &module.items);
    let names = items.filter_map(|item| match item {
        Item::Trait(port) => Some(port.ident.to_string()),
        _ => None,
    });
    names
        .filter_map(|name| {
            let endings = ["Port", "Trait", "Impl"];
            let need = endings.iter().find_map(|ending| name.strip_suffix(ending));
            let need = need.filter(|need| !need.is_empty())?;
            Some(format!(
                "[R-NAME-10] trait `{name}`: name the need, `{need}`"
            ))
        })
        .collect()
}

/// Every Rust file of the workspace, tests included.
pub fn all_files(workspace: &Path) -> Vec<PathBuf> {
    let mut files = Vec::new();
    let mut waiting = vec![workspace.join("src"), workspace.join("crates")];
    while let Some(folder) = waiting.pop() {
        for entry in fs::read_dir(&folder).expect("a folder") {
            let path = entry.expect("an entry").path();
            if path.is_dir() {
                if path.file_name().is_some_and(|name| name != "target") {
                    waiting.push(path);
                }
            } else if path.extension().is_some_and(|kind| kind == "rs") {
                files.push(path);
            }
        }
    }
    files
}

/// Where `text`, the file at `place`, gives a port a second stand-in.
pub fn fake_offences(place: &str, text: &str) -> Vec<String> {
    let of_port = |(port, home): &(&str, &str)| {
        if place.contains(&format!("crates/{home}/")) {
            return None;
        }
        let (_, implemented) = text.split_once(&format!("{port} for "))?;
        let fake: String = implemented
            .chars()
            .take_while(|letter| letter.is_alphanumeric())
            .collect();
        Some(format!(
            "[R-TEST-4] `{fake}` in `{place}` implements the port `{port}`: use \
             `Scripted{port}`, or extend it"
        ))
    };
    PORTS.iter().filter_map(of_port).collect()
}
