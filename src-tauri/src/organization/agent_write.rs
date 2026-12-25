//! What an agent's write would leave of a document, checked before anybody is asked about it.

use confined_files::folded_name;
use organization_documents::{Problem, WriteJudgement};
use turn_judge::{Arguments, HostedCall, path_arguments};

use super::{CurrentText, judged};
use crate::vault::GrantedVault;

const ORGANIZATION_FOLDER: &str = "organization";
/// The documents drafted from it. One is a file directly inside.
const DELIVERABLES_FOLDER: &str = "deliverables";

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum AgentWrite {
    OfNoDocument,
    /// Nothing in this one is beyond correction. Every other problem is set aside when it is read.
    Fits(String),
    Refused(Vec<Problem>),
    /// Nobody can tell what it would leave: a removal, a move, two documents at once, or a text
    /// that is not in the file.
    Unread,
}

/// Blocks on the disk.
pub(crate) fn check(vault: &str, call: &HostedCall<'_>) -> AgentWrite {
    if matches!(call.kind, Some("read" | "search" | "fetch" | "think")) {
        return AgentWrite::OfNoDocument;
    }
    let mut documents = documents_named(vault, call);
    let Some(document) = documents.pop() else {
        return AgentWrite::OfNoDocument;
    };
    if !documents.is_empty() || matches!(call.kind, Some("delete" | "move")) {
        return AgentWrite::Unread;
    }
    match judgement(vault, &document, call.arguments) {
        None => AgentWrite::Unread,
        Some(found) if found.refused.is_empty() => AgentWrite::Fits(document),
        Some(found) => AgentWrite::Refused(found.refused),
    }
}

fn judgement(vault: &str, document: &str, arguments: &Arguments) -> Option<WriteJudgement> {
    let open = GrantedVault::named(vault).ok()?.open().ok()?;
    let current = CurrentText::read(&open, document);
    let text = text_left(arguments, current.as_text())?;
    Some(judged(&open, document, &text, &current))
}

fn documents_named(vault: &str, call: &HostedCall<'_>) -> Vec<String> {
    let named = path_arguments(call.arguments).filter_map(|value| value.as_str());
    let mut documents: Vec<String> = call
        .path
        .into_iter()
        .chain(named)
        .filter_map(|path| document_at(vault, path))
        .collect();
    documents.sort();
    documents.dedup();
    documents
}

/// The document at `path`, below the vault with `/` between its folders.
fn document_at(vault: &str, path: &str) -> Option<String> {
    let segments = below_the_vault(vault, path)?;
    let (folder, inside) = segments.split_first()?;
    let is_document = match folded_name(folder).as_str() {
        ORGANIZATION_FOLDER => return Some(segments.join("/")),
        DELIVERABLES_FOLDER => match inside {
            [name] => {
                let stem = name.strip_suffix(".md");
                stem.is_some_and(|stem| !stem.is_empty()) && !name.starts_with(['_', '.'])
            }
            _ => false,
        },
        _ => false,
    };
    is_document.then(|| format!("{DELIVERABLES_FOLDER}/{}", inside.join("/")))
}

/// Agents on Windows name paths with `\`, and some mix the two.
const SEPARATORS: [char; 2] = ['/', '\\'];

fn is_absolute(path: &str) -> bool {
    let has_drive = matches!(path.as_bytes(), [letter, b':', ..] if letter.is_ascii_alphabetic());
    has_drive || path.starts_with(['/', '\\', '~'])
}

/// The folders and the file of `path`, `.` and `..` resolved. `None` outside the vault.
fn below_the_vault<'a>(vault: &str, path: &'a str) -> Option<Vec<&'a str>> {
    let inside = if is_absolute(path) {
        let vault = vault.trim_end_matches(SEPARATORS);
        let inside = path.strip_prefix(vault).filter(|_| !vault.is_empty())?;
        let is_below = inside.is_empty() || inside.starts_with(SEPARATORS);
        is_below.then_some(inside)?
    } else {
        path
    };
    let mut segments = Vec::new();
    for segment in inside.split(SEPARATORS) {
        match segment {
            "" | "." => {}
            ".." => {
                segments.pop()?;
            }
            name => segments.push(name),
        }
    }
    Some(segments)
}

/// What a file-writing tool asks to leave: its whole `content`, or `current` with one `old_string`
/// replaced, every one with `replace_all`.
fn text_left(arguments: &Arguments, current: Option<&str>) -> Option<String> {
    let text = |name: &str| arguments.get(name)?.as_str();
    if let Some(whole) = text("content") {
        return Some(whole.to_string());
    }
    let (old, new) = (text("old_string")?, text("new_string")?);
    let current = current?;
    if old.is_empty() {
        return current.is_empty().then(|| new.to_string());
    }
    let replaces_all = arguments
        .get("replace_all")
        .is_some_and(|value| value.as_bool() == Some(true));
    let is_found = match current.matches(old).count() {
        0 => false,
        1 => true,
        _ => replaces_all,
    };
    if !is_found {
        return None;
    }
    // Text taken out whole takes the end of its line with it.
    let with_its_end = format!("{old}\n");
    let takes_its_end =
        new.is_empty() && !old.ends_with('\n') && current.contains(with_its_end.as_str());
    let old = if takes_its_end { &with_its_end } else { old };
    Some(if replaces_all {
        current.replace(old, new)
    } else {
        current.replacen(old, new, 1)
    })
}

#[cfg(test)]
#[path = "agent_write_tests.rs"]
mod tests;
