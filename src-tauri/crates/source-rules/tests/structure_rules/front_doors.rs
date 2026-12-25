//! T24: a module with a front door says in its top file what others may ask, and its commands,
//! operations, reads and launch stand behind it for the root alone. The root names them by their path,
//! so the compiler lets every module name one. Every file is read, its tests too. No file, the root
//! included, takes a door under another name or whole: what is named through that would not be seen.
//!
//! The network has the same kind of door: outside `model-calls`, `reqwest` lends the names of its headers
//! and nothing that sends. And that crate has the app's own door: only `src/llm.rs` with what stands
//! below it, `src/secrets.rs` and the root name it, so what they do not lend no other module has. A crate
//! that left the app takes of it what `TAKEN_BY_CRATES` names, and no more.
//!
//! `vault` is the crate `granted-vault` under the name the root gives it. The root alone writes the
//! crate's own name, so every ask of the app passes the door above, and no other crate passes it.
//!
//! `git-calls` and `connected-code` left the app in the same way. `src/git.rs` lends the first, and
//! `git-review` with its parts beside it; the root `code_reader` of the second, and no other module writes their
//! names. The root lends the modules of `source-library`, `vault-archives`, `agent-harness`,
//! `agent-hosting`, `work-screen` and `vault-screens` too, `workarounds` whole, and those of
//! `vault-agent`, whose turn of a model `src/llm.rs` lends.
//! `gray-area`, `automations` and `vault-search` it lends to none: the root alone wires them.

use std::collections::BTreeSet;

use crate::tree_names::File;

/// The modules of the app crate that have a front door.
const DOORS: [&str; 4] = ["git", "llm", "open_vault", "vault"];
/// What stands behind a door for the root alone.
const BEHIND: [&str; 4] = ["commands", "launch", "operations", "reads"];
const ROOT: &str = "src/lib.rs";
/// The one crate that names the HTTP client.
const NETWORK: &str = "crates/model-calls/src/";
/// The one module of the app that names the client's builder, to hold the updater to the same client.
const UPDATER_CHECK: &str = "src/llm.rs";
/// The library that asks models, and the modules of the app that lend it to the others.
const MODEL_CALLS: &str = "model_calls";
const LENDERS: [&str; 3] = ["llm", "secrets", "lib"];
const MODEL_CALLS_FILES: &str = "crates/model-calls/";
/// What each area crate may take of `model-calls`, each name with all below it. A crate that leaves the
/// app adds its line, with what `src/llm.rs` lent it.
const TAKEN_BY_CRATES: [(&str, &[&str]); 5] = [
    ("agent-hosting", &["fetch", "http", "secrets"]),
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
/// The library that keeps the opened folders, which the root lends as `vault`.
const GRANTED_VAULT: &str = "granted_vault";
const GRANTED_VAULT_FILES: &str = "crates/granted-vault/";
/// The other libraries cut from the app, the module that lends each to the others beside the root, and
/// what the others ask.
const LENT: [(&str, Option<&str>, &str); 18] = [
    ("agent_hosting", None, "`crate::acp` or `crate::connectors`"),
    ("git_calls", Some("git"), "`crate::git`"),
    ("git_review", Some("git"), "`crate::git`"),
    ("connected_code", None, "`crate::code_reader`"),
    ("shown_changes", Some("git"), "`crate::git`"),
    ("document_recheck", Some("git"), "`crate::git`"),
    ("git_history", Some("git"), "`crate::git`"),
    ("stopped_merge", Some("git"), "`crate::git`"),
    (
        "source_library",
        None,
        "`crate::library` or `crate::project_source`",
    ),
    (
        "vault_archives",
        None,
        "`crate::agent_undo`, `crate::analysis_archive` or `crate::meaning_transition_archive`",
    ),
    (
        "agent_harness",
        None,
        "`crate::harness_improve`, `crate::harness_scopes` or `crate::agent_files`",
    ),
    (
        "vault_agent",
        Some("llm"),
        "`crate::llm`, `crate::vault_agent_tools`, `crate::jev` or `crate::agent_setup`",
    ),
    (
        "work_screen",
        None,
        "`crate::work_status` or `crate::harness_conflicts`",
    ),
    ("workarounds", None, "`crate::workarounds`"),
    ("gray_area", None, "for nothing of `gray-area`"),
    ("automations", None, "for nothing of `automations`"),
    ("vault_search", None, "for nothing of `vault-search`"),
    (
        "vault_screens",
        None,
        "`crate::open_vault`, `crate::organization`, `crate::source_search` or `crate::source_text`",
    ),
];

fn is_of(file: &File, module: &str) -> bool {
    file.place
        .strip_prefix("src/")
        .and_then(|place| place.strip_prefix(module))
        .is_some_and(|rest| rest == ".rs" || rest.starts_with('/'))
}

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
    let hidden = files
        .iter()
        .filter(|file| file.place.starts_with("src/"))
        .flat_map(|file| {
            let ways = DOORS.into_iter().filter(|door| hides(file, door));
            ways.map(|door| {
                format!(
                    "[T24] `{}` takes `{door}` under another name or whole: name what you ask of it",
                    file.place
                )
            })
        });
    others
        .flat_map(|file| {
            let ways = DOORS
                .into_iter()
                .flat_map(|door| BEHIND.map(|behind| (door, behind)));
            let past =
                ways.filter(|(door, behind)| !is_of(file, door) && named(file, door, behind));
            past.map(|(door, behind)| {
                format!(
                    "[T24] `{}` names `{door}::{behind}`: only `lib.rs` does, to wire the app: ask \
                     through what `src/{door}.rs` names",
                    file.place
                )
            })
        })
        .chain(hidden)
        .collect()
}

/// Whether `file` renames `door` or takes everything in it. In a door's own files `self` and `super`
/// lead to its inner modules, which have names of their own.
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
                "[T24] `{}` names `reqwest`: ask `src/llm.rs` for a `Get`, or send a body with its line",
                file.place
            )
        })
        .collect()
}

/// A module of the app that names the crate `model-calls` itself, past what its two doors lend.
pub fn past_the_lenders(files: &[File]) -> Vec<String> {
    let lends = |file: &File| LENDERS.into_iter().any(|lender| is_of(file, lender));
    files
        .iter()
        .filter(|file| file.place.starts_with("src/") && !lends(file))
        .filter(|file| file.paths.iter().flatten().any(|part| part == MODEL_CALLS))
        .map(|file| {
            format!(
                "[T24] `{}` names `{MODEL_CALLS}`: ask through what `src/llm.rs` and `src/secrets.rs` name",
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

/// A module of the app that writes the name of the crate `granted-vault`, or another crate that names
/// what stands behind its door.
pub fn past_the_vault(files: &[File]) -> Vec<String> {
    let is_past = |file: &File, path: &[String]| {
        let mut parts = path
            .iter()
            .skip_while(|part| *part != GRANTED_VAULT)
            .skip(1);
        let behind = parts.next();
        if file.place.starts_with("src/") {
            behind.is_some()
        } else {
            behind.is_some_and(|part| BEHIND.contains(&part.as_str()))
        }
    };
    files
        .iter()
        .filter(|file| file.place != ROOT && !file.place.starts_with(GRANTED_VAULT_FILES))
        .filter(|file| hides(file, GRANTED_VAULT) || file.paths.iter().any(|path| is_past(file, path)))
        .map(|file| {
            format!(
                "[T24] `{}` goes past the door of `{GRANTED_VAULT}`: ask `crate::vault` in the app, and \
                 in a crate only what the root of `granted-vault` names",
                file.place
            )
        })
        .collect()
}

/// A module of the app that writes the name of a crate of [`LENT`] in place of asking who lends it.
pub fn past_who_lends(files: &[File]) -> Vec<String> {
    let of_the_app = files
        .iter()
        .filter(|file| file.place.starts_with("src/") && file.place != ROOT);
    of_the_app
        .flat_map(|file| {
            // A name alone is a variable's, unless a `use` renames it.
            let names = |library: &str| {
                let mut paths = file.paths.iter();
                paths.any(|path| matches!(&path[..], [root, _, ..] if root == library))
                    || hides(file, library)
            };
            let past = LENT.into_iter().filter(move |(library, lender, _)| {
                !lender.is_some_and(|lender| is_of(file, lender)) && names(library)
            });
            past.map(|(library, _, ask)| {
                format!(
                    "[T24] `{}` names `{library}`: ask {ask}, which the root of the app lends",
                    file.place
                )
            })
        })
        .collect()
}
