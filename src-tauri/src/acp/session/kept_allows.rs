//! What an agent program was allowed for good and keeps in a file, where it outlives the chat and the
//! program. While every write is to ask, Atlas has a program ask about each of these all the same, which
//! only its start can tell it: one that began without that word may write without a question.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use turn_judge::Asking;

use crate::acp::launch::codex_config::AtlasServers;

/// Where Claude Code writes what a person allowed "and don't ask again for".
const CLAUDE_LOCAL_SETTINGS: &str = ".claude/settings.local.json";
/// Where Codex writes the commands a person allowed so, below its own folder.
const CODEX_COMMANDS: &str = "rules";
/// Tools of Claude Code that change nothing.
const READS: [&str; 3] = ["Read", "Glob", "Grep"];
/// Where Claude's adapter takes settings of one conversation from, in the request that opens it.
const CLAUDE_PERMISSIONS: [&str; 6] = [
    "params",
    "_meta",
    "claudeCode",
    "options",
    "settings",
    "permissions",
];

/// The allows of one running program that a file keeps.
#[derive(Debug, Default, PartialEq, Eq)]
pub(super) enum KeptAllows {
    /// None that it would go by.
    #[default]
    None,
    /// Claude Code reads its files again as they change.
    Claude {
        files: Vec<PathBuf>,
        /// Those it was told to ask about.
        asks_about: Vec<String>,
    },
    /// Codex took one as it began, and holds it until it ends.
    CodexHoldsOne,
}

impl KeptAllows {
    pub(super) fn of_claude(folder: &Path, asking: Asking) -> Self {
        let files = claude_local_settings(folder);
        let asks_about = match asking {
            Asking::EveryWrite => allowed_in(&files),
            Asking::ByTheRule => Vec::new(),
        };
        Self::Claude { files, asks_about }
    }

    /// Codex takes a question back into a kept command by no setting, so those go with the file. Its folder
    /// is Atlas's own. `servers` asks again for the tools that the project's settings allow.
    pub(super) fn of_codex(
        codex_folder: &Path,
        servers: &AtlasServers<'_>,
        asking: Asking,
    ) -> Result<Self, String> {
        let commands = codex_folder.join(CODEX_COMMANDS);
        match asking {
            Asking::EveryWrite => match fs::remove_dir_all(&commands) {
                Err(error) if error.kind() != ErrorKind::NotFound => {
                    Err(format!("isolation-failed:{error}"))
                }
                _ => Ok(Self::None),
            },
            Asking::ByTheRule => {
                let holds_commands =
                    fs::read_dir(&commands).is_ok_and(|mut files| files.next().is_some());
                Ok(if holds_commands || !servers.tools_allowed().is_empty() {
                    Self::CodexHoldsOne
                } else {
                    Self::None
                })
            }
        }
    }

    /// Whether the program would go by one of them without a question.
    pub(super) fn let_a_write_go(&self) -> bool {
        match self {
            Self::None => false,
            Self::Claude { files, asks_about } => allowed_in(files)
                .iter()
                .any(|rule| !asks_about.contains(rule)),
            Self::CodexHoldsOne => true,
        }
    }

    /// `opening`, the request that opens a conversation, with word of what to ask about.
    pub(super) fn told_in(&self, opening: String) -> Result<String, String> {
        let Self::Claude { asks_about, .. } = self else {
            return Ok(opening);
        };
        if asks_about.is_empty() {
            return Ok(opening);
        }
        let unreadable = || "opening-unreadable".to_string();
        let mut request: Value = serde_json::from_str(&opening).map_err(|_| unreadable())?;
        let mut names = CLAUDE_PERMISSIONS.into_iter();
        let permissions = names.try_fold(&mut request, |at, name| {
            let fields = at.as_object_mut()?;
            Some(fields.entry(name).or_insert_with(|| json!({})))
        });
        let permissions = permissions.and_then(Value::as_object_mut);
        permissions
            .ok_or_else(unreadable)?
            .insert("ask".to_string(), json!(asks_about));
        Ok(request.to_string())
    }
}

/// Every local settings file Claude Code takes allows from for a session in `folder`: its own, those of
/// the folders above it up to the repository's, and in a linked worktree those of the main checkout,
/// where it writes them.
fn claude_local_settings(folder: &Path) -> Vec<PathBuf> {
    let mut above = folder.ancestors();
    let top = above
        .find(|above| above.join(".git").exists())
        .unwrap_or(folder);
    let below = folder.strip_prefix(top).unwrap_or_else(|_| Path::new(""));
    let checkouts = [Some(top.to_path_buf()), main_checkout(top)];
    let files = checkouts.into_iter().flatten().flat_map(|checkout| {
        let folders = below.ancestors().map(move |below| checkout.join(below));
        folders.map(|folder| folder.join(CLAUDE_LOCAL_SETTINGS))
    });
    files.collect()
}

/// The checkout beside the common Git folder of the linked worktree at `top`. Read from Git's own files,
/// as the program does: a Git that does not answer would hide a file the program still reads.
fn main_checkout(top: &Path) -> Option<PathBuf> {
    let named = fs::read_to_string(top.join(".git")).ok()?;
    let record = top.join(named.strip_prefix("gitdir:")?.trim());
    let common = fs::read_to_string(record.join("commondir")).ok()?;
    let common = confined_files::real_path(&record.join(common.trim())).ok()?;
    common.parent().map(Path::to_path_buf)
}

/// The rules in `files` by which a write goes without a question. A file that is no JSON has none: Claude
/// Code opens no conversation beside one.
fn allowed_in(files: &[PathBuf]) -> Vec<String> {
    let mut rules = Vec::new();
    for file in files {
        let Ok(text) = fs::read(file) else { continue };
        let text = String::from_utf8_lossy(&text);
        let settings = text.trim_start_matches('\u{feff}');
        let settings: Value = serde_json::from_str(settings).unwrap_or_default();
        let allowed = settings.pointer("/permissions/allow");
        let allowed = allowed.and_then(Value::as_array).into_iter().flatten();
        rules.extend(
            allowed
                .filter_map(Value::as_str)
                .filter(|rule| !only_reads(rule))
                .map(str::to_string),
        );
    }
    rules
}

fn only_reads(rule: &str) -> bool {
    let tool = rule.split('(').next().unwrap_or(rule);
    READS.contains(&tool.trim())
}

#[cfg(test)]
#[path = "kept_allows_tests.rs"]
mod tests;
