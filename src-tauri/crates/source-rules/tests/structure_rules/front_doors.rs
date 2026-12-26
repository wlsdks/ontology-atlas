//! T24: what a crate cut from the app lends the app stands in the `use` lines of `src/lib.rs`. The root
//! alone names such a crate, found by its manifest (`kind = "area"`); every other file, its tests too,
//! asks through what the root lends, as `crate::vault`. So no module of the app needs a list of its own,
//! and a crate that leaves next is held from its first day.
//!
//! What a crate opens for the root to wire (its commands, operations, reads and launch) no other file
//! names through what is lent either. No file, the root included, takes what is lent under a second name or
//! whole: what is named through that would not be seen.
//!
//! The network has the same kind of door: outside `model-calls`, `reqwest` lends the names of its headers
//! and nothing that sends. Another crate takes of `model-calls` what `TAKEN_BY_CRATES` names, and no more,
//! and of `granted-vault` nothing that is there for the root.

use std::collections::BTreeSet;

use crate::app_crate;
use crate::tree_names::File;

/// What a crate opens for the root alone.
const BEHIND: [&str; 4] = ["commands", "launch", "operations", "reads"];
pub const ROOT: &str = "src/lib.rs";
/// The crates only the root names anything of. This one deletes sign-ins and reads the secrets of the
/// connected tools: `agent-hosting` asks it for the first while it holds the conversations.
const FOR_THE_ROOT: [&str; 1] = ["agent_setup"];
/// The one crate that names the HTTP client.
const NETWORK: &str = "crates/model-calls/src/";
/// The one file of the app that names the client's builder, to hold the updater plugin to the same client.
const UPDATER_CHECK: &str = "src/app_shell/update_install.rs";
/// The library that asks models.
const MODEL_CALLS: &str = "model_calls";
const MODEL_CALLS_FILES: &str = "crates/model-calls/";
/// What each area crate may take of `model-calls`, each name with all below it.
const TAKEN_BY_CRATES: [(&str, &[&str]); 5] = [
    ("agent-setup", &["fetch", "http", "secrets"]),
    (
        "git-history",
        &["chat", "fetch", "http", "llm_audit", "requests", "verify"],
    ),
    ("granted-vault", &["llm_audit"]),
    (
        "vault-agent",
        &[
            "chat",
            "cloud_model",
            "http",
            "llm_audit",
            "local_endpoint",
            "logged",
            "provider_name",
            "requests",
            "secrets",
            "verify",
        ],
    ),
    ("vault-search", &["meaning"]),
];
/// The library that keeps the opened folders.
const GRANTED_VAULT: &str = "granted_vault";
const GRANTED_VAULT_FILES: &str = "crates/granted-vault/";

/// The names the root's `use` lines lend of the crates `areas`, by the names of their libraries.
pub fn lent(root: &str, areas: &BTreeSet<String>) -> BTreeSet<String> {
    let root = syn::parse_file(root).expect("the root parses");
    let brought = app_crate::passed_on(&root.items).into_iter();
    let of_an_area = brought.filter(|(_, from)| areas.contains(from.trim_start_matches(':')));
    of_an_area.map(|(name, _)| name).collect()
}

/// A file of the app that names, through what the root lends, what is there for the root alone, or that
/// takes what is lent under a second name or whole.
pub fn offences(files: &[File], lent: &BTreeSet<String>) -> Vec<String> {
    let of_the_app = || files.iter().filter(|file| file.place.starts_with("src/"));
    let past = of_the_app()
        .filter(|file| file.place != ROOT)
        .flat_map(|file| {
            let pairs = file.paths.iter().flat_map(|path| path.windows(2));
            let behind = pairs.filter_map(|pair| match pair {
                [door, part] if lent.contains(door) && BEHIND.contains(&part.as_str()) => {
                    Some((door, part))
                }
                _ => None,
            });
            let behind: BTreeSet<(&String, &String)> = behind.collect();
            behind.into_iter().map(|(door, part)| {
                format!(
                    "[T24] `{}` names `{door}::{part}`: only `lib.rs` does, to wire the app: ask \
                     through what the root of its crate names",
                    file.place
                )
            })
        });
    let hidden = of_the_app().flat_map(|file| {
        let doors = lent.iter().filter(|door| hides(file, door));
        doors.map(|door| {
            format!(
                "[T24] `{}` takes `{door}` under another name or whole: name what you ask of it",
                file.place
            )
        })
    });
    past.chain(hidden).collect()
}

/// A file of the app beside the root that names what the root takes of a crate `FOR_THE_ROOT`.
pub fn beside_the_root(files: &[File], root: &str) -> Vec<String> {
    let root = syn::parse_file(root).expect("the root parses");
    let own: BTreeSet<String> = app_crate::passed_on(&root.items)
        .into_iter()
        .filter(|(_, from)| from.starts_with("::") && FOR_THE_ROOT.contains(&&from[2..]))
        .map(|(name, _)| name)
        .collect();
    files
        .iter()
        .filter(|file| file.place.starts_with("src/") && file.place != ROOT)
        .flat_map(|file| {
            let asked = file.paths.iter().filter_map(|path| {
                let is_start = |part: &&String| matches!(part.as_str(), "crate" | "super");
                let starts = path.iter().take_while(is_start).count();
                path.get(starts).filter(|name| starts > 0 && own.contains(*name))
            });
            let asked: BTreeSet<&String> = asked.collect();
            asked.into_iter().map(|name| {
                format!(
                    "[T24] `{}` names `{name}`, which `lib.rs` takes for itself: let the root hand in what \
                     you need of it",
                    file.place
                )
            })
        })
        .collect()
}

/// Whether `file` renames `door` or takes everything in it.
fn hides(file: &File, door: &str) -> bool {
    file.renamed.iter().any(|path| {
        let mut parts = path.iter().map(String::as_str);
        let named = parts.find(|part| !matches!(*part, "crate" | "self" | "super"));
        named == Some(door) && parts.next().is_none()
    })
}

/// A file that names the HTTP client itself, whose sends would pass the transfer log.
pub fn second_clients(files: &[File]) -> Vec<String> {
    let is_client = |file: &File, path: &[String]| {
        let mut parts = path.iter().skip_while(|part| *part != "reqwest");
        parts.next().is_some()
            && parts.next().is_none_or(|part| {
                part != "header" && !(file.place == UPDATER_CHECK && part == "ClientBuilder")
            })
    };
    files
        .iter()
        .filter(|file| !file.place.starts_with(NETWORK))
        .filter(|file| file.paths.iter().any(|path| is_client(file, path)))
        .map(|file| {
            format!(
                "[T24] `{}` names `reqwest`: take the `Get` that `src/lib.rs` lends, or send a body with its line",
                file.place
            )
        })
        .collect()
}

/// A crate that takes more of `model-calls` than its line says, or takes it under another name or whole.
pub fn past_its_line(files: &[File]) -> Vec<String> {
    let of_crates = files.iter().filter_map(|file| {
        let (name, _) = file.place.strip_prefix("crates/")?.split_once('/')?;
        (!file.place.starts_with(MODEL_CALLS_FILES)).then_some((name, file))
    });
    of_crates
        .flat_map(|(name, file)| {
            let line = TAKEN_BY_CRATES.iter().find(|(taker, _)| *taker == name);
            let may_take = line.map_or(&[][..], |(_, taken)| *taken);
            let is_past = |path: &&Vec<String>| {
                let mut parts = path.iter().skip_while(|part| *part != MODEL_CALLS).skip(1);
                parts
                    .next()
                    .is_some_and(|part| !may_take.contains(&part.as_str()))
            };
            let past = file.paths.iter().filter(is_past);
            let mut taken: BTreeSet<String> = past.map(|path| path.join("::")).collect();
            if hides(file, MODEL_CALLS) {
                taken.insert(format!("{MODEL_CALLS} under another name or whole"));
            }
            taken.into_iter().map(|taken| {
                format!(
                    "[T24] `{}` takes `{taken}`, which its line of `TAKEN_BY_CRATES` in `front_doors.rs` \
                     does not name: have the root pass it in, or add the name with its reason in the pull \
                     request",
                    file.place
                )
            })
        })
        .collect()
}

/// Another crate that names what `granted-vault` opens for the root of the app.
pub fn past_the_vault(files: &[File]) -> Vec<String> {
    let is_past = |path: &Vec<String>| {
        let mut parts = path.iter().skip_while(|part| *part != GRANTED_VAULT);
        parts
            .nth(1)
            .is_some_and(|part| BEHIND.contains(&part.as_str()))
    };
    files
        .iter()
        .filter(|file| {
            file.place.starts_with("crates/") && !file.place.starts_with(GRANTED_VAULT_FILES)
        })
        .filter(|file| hides(file, GRANTED_VAULT) || file.paths.iter().any(is_past))
        .map(|file| {
            format!(
                "[T24] `{}` goes past the door of `{GRANTED_VAULT}`: ask only what the root of \
                 `granted-vault` names",
                file.place
            )
        })
        .collect()
}

/// A file of the app other than the root that names a library of `areas`. A feature that is a crate is
/// named by the feature's own file alone.
pub fn past_the_root(files: &[File], areas: &BTreeSet<String>) -> Vec<String> {
    let of_the_app = files
        .iter()
        .filter(|file| file.place.starts_with("src/") && file.place != ROOT);
    of_the_app
        .flat_map(|file| {
            // A name alone is a variable's, unless a `use` renames it.
            let names = move |library: &&String| {
                let mut paths = file.paths.iter();
                paths.any(|path| matches!(&path[..], [root, _, ..] if root == *library))
                    || hides(file, library)
            };
            let is_its_own = |library: &&String| file.place == format!("src/features/{library}.rs");
            let others = areas.iter().filter(move |library| !is_its_own(library));
            others.filter(names).map(|library| {
                format!(
                    "[T24] `{}` names `{library}`: the root of the app alone names a crate cut from it: \
                     ask through what a `use` line of `src/lib.rs` lends, or have the root pass it in",
                    file.place
                )
            })
        })
        .collect()
}
