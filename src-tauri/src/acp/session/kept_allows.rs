//! What an agent program was allowed for good and keeps in a file, where it outlives the chat and the
//! program. While every write is to ask, Atlas has a program ask about each of these all the same, which
//! only its start can tell it: one that began without that word may write without a question. A file
//! that is there and cannot be read counts as one that allows.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use turn_judge::Asking;

use crate::acp::launch::codex_config::AtlasServers;
use crate::acp::launch::settings_file::{self, Unreadable};

/// Where Claude Code takes allows from: what a person allowed "and don't ask again for", which it writes
/// itself, and the repository's own, which it goes by in a folder it trusts.
const CLAUDE_SETTINGS: [&str; 2] = [".claude/settings.local.json", ".claude/settings.json"];
/// Where Codex writes the commands a person allowed so, below its own folder.
const CODEX_COMMANDS: &str = "rules";
/// Tools of Claude Code that change nothing.
const READS: [&str; 5] = ["Read", "Glob", "Grep", "WebFetch", "WebSearch"];
/// Those that change files, and nothing else.
const FILE_TOOLS: [&str; 3] = ["Edit", "Write", "NotebookEdit"];
/// What Claude is told to ask about whatever the files say, for a repository's hook, skill or agent with a
/// mode of its own lets these go too. No other command is named: asking about every one would ask about
/// those that only read.
const CLAUDE_WRITES: [&str; 8] = [
    "mcp__*",
    "Bash(cp *)",
    "Bash(mkdir *)",
    "Bash(mv *)",
    "Bash(rm *)",
    "Bash(rmdir *)",
    "Bash(sed -i *)",
    "Bash(touch *)",
];
/// Where Claude's adapter takes settings of one conversation from, in the request that opens it.
const CLAUDE_OPTIONS: [&str; 5] = ["params", "_meta", "claudeCode", "options", "settings"];

/// The allows of one running program that a file keeps.
#[derive(Debug, Default, PartialEq, Eq)]
pub(super) enum KeptAllows {
    /// None that it would go by.
    #[default]
    None,
    /// Claude Code reads its files again as they change.
    Claude {
        folder: PathBuf,
        /// What it was told to ask about; `None` where it was told nothing.
        asks_about: Option<Vec<String>>,
    },
    /// Codex took one as it began, or may have, and holds it until it ends.
    CodexHoldsOne,
}

impl KeptAllows {
    pub(super) fn of_claude(folder: &Path, asking: Asking) -> Self {
        let asks_about = (asking == Asking::EveryWrite).then(|| {
            let named = FILE_TOOLS.into_iter().chain(CLAUDE_WRITES);
            let mut asks_about: Vec<String> = named.map(str::to_string).collect();
            // Of a file that cannot be read nothing can be told, so the program still counts as one that
            // may go by it.
            let kept = LetsGo::in_folder(folder).unwrap_or_default();
            for rule in kept.rules {
                if !is_asked(&rule, &asks_about) {
                    asks_about.push(rule);
                }
            }
            asks_about
        });
        Self::Claude {
            folder: folder.to_path_buf(),
            asks_about,
        }
    }

    /// Codex takes a question back into a kept command by no setting, so those go with the file. Its folder
    /// is Atlas's own. `servers` asks again for the tools that the project's settings allow.
    pub(super) fn of_codex(
        codex_folder: &Path,
        servers: &AtlasServers<'_>,
        asking: Asking,
    ) -> Result<Self, String> {
        let commands = codex_folder.join(CODEX_COMMANDS);
        let holds_one = match asking {
            Asking::EveryWrite => match fs::remove_dir_all(&commands) {
                Err(error) if error.kind() != ErrorKind::NotFound => {
                    return Err(format!("isolation-failed:{error}"));
                }
                _ => servers.are_unreadable(),
            },
            Asking::ByTheRule => {
                let holds_commands = match fs::read_dir(&commands) {
                    Ok(mut files) => files.next().is_some(),
                    Err(error) => error.kind() != ErrorKind::NotFound,
                };
                holds_commands || servers.are_unreadable() || !servers.tools_allowed().is_empty()
            }
        };
        Ok(if holds_one {
            Self::CodexHoldsOne
        } else {
            Self::None
        })
    }

    /// Whether the program would go by one of them without a question, or may, as far as can be read.
    pub(super) fn let_a_write_go(&self) -> bool {
        match self {
            Self::None => false,
            Self::Claude { folder, asks_about } => {
                LetsGo::in_folder(folder).map_or(true, |kept| match asks_about {
                    None => kept.sandboxed_commands || !kept.rules.is_empty(),
                    Some(asks_about) => kept.rules.iter().any(|rule| !is_asked(rule, asks_about)),
                })
            }
            Self::CodexHoldsOne => true,
        }
    }

    /// `opening`, the request that opens a conversation, with word of what to ask about.
    pub(super) fn told_in(&self, opening: String) -> Result<String, String> {
        let Self::Claude {
            asks_about: Some(asks_about),
            ..
        } = self
        else {
            return Ok(opening);
        };
        let unreadable = || "opening-unreadable".to_string();
        let mut request: Value = serde_json::from_str(&opening).map_err(|_| unreadable())?;
        let settings = below(&mut request, &CLAUDE_OPTIONS).ok_or_else(unreadable)?;
        for (part, setting, told) in [
            ("permissions", "ask", json!(asks_about)),
            ("sandbox", "autoAllowBashIfSandboxed", json!(false)),
        ] {
            let part = below(settings, &[part]).ok_or_else(unreadable)?;
            part[setting] = told;
        }
        Ok(request.to_string())
    }
}

/// The object at `names` below `at`, made where there is none.
fn below<'a>(at: &'a mut Value, names: &[&str]) -> Option<&'a mut Value> {
    let found = names.iter().try_fold(at, |at, name| {
        let fields = at.as_object_mut()?;
        Some(fields.entry(*name).or_insert_with(|| json!({})))
    })?;
    found.is_object().then_some(found)
}

fn tool_of(rule: &str) -> &str {
    rule.split('(').next().unwrap_or(rule).trim()
}

/// Whether a program told to ask about `asks_about` asks about what `rule` allows.
fn is_asked(rule: &str, asks_about: &[String]) -> bool {
    let tool = tool_of(rule);
    FILE_TOOLS.contains(&tool)
        || tool.starts_with("mcp__")
        || asks_about.iter().any(|asked| asked == rule)
}

/// What the settings files of one folder let Claude Code do without a question.
#[derive(Debug, Default)]
struct LetsGo {
    /// Those by which something may change.
    rules: Vec<String>,
    /// Every command that its sandbox holds.
    sandboxed_commands: bool,
}

impl LetsGo {
    fn in_folder(folder: &Path) -> Result<Self, Unreadable> {
        let mut found = Self::default();
        for file in claude_settings(folder)? {
            if let Some(text) = settings_file::read(&file)? {
                found.add(&text)?;
            }
        }
        Ok(found)
    }

    fn add(&mut self, text: &[u8]) -> Result<(), Unreadable> {
        let text = String::from_utf8_lossy(text);
        let settings = text.trim_start_matches('\u{feff}').trim();
        // Claude Code reads an empty file as one that says nothing, and opens no conversation beside a
        // broken one.
        if settings.is_empty() {
            return Ok(());
        }
        let settings: Value = serde_json::from_str(settings).map_err(|_| Unreadable)?;
        let allowed = settings.pointer("/permissions/allow");
        let allowed = allowed.and_then(Value::as_array).into_iter().flatten();
        let writes = allowed
            .filter_map(Value::as_str)
            .filter(|rule| !READS.contains(&tool_of(rule)));
        self.rules.extend(writes.map(str::to_string));
        let sandboxed = settings.pointer("/sandbox/autoAllowBashIfSandboxed");
        self.sandboxed_commands |= sandboxed.and_then(Value::as_bool) == Some(true);
        Ok(())
    }
}

/// Every settings file of a repository that Claude Code takes allows from for a session in `folder`: its
/// own, those of the folders above it up to the repository's, and in a linked worktree those of the main
/// checkout, where it writes them.
fn claude_settings(folder: &Path) -> Result<Vec<PathBuf>, Unreadable> {
    let mut above = folder.ancestors();
    let top = above
        .find(|above| above.join(".git").exists())
        .unwrap_or(folder);
    let below = folder.strip_prefix(top).unwrap_or_else(|_| Path::new(""));
    let checkouts = [Some(top.to_path_buf()), main_checkout(top)?];
    let files = checkouts.into_iter().flatten().flat_map(|checkout| {
        let folders = below.ancestors().map(move |below| checkout.join(below));
        folders.flat_map(|folder| CLAUDE_SETTINGS.map(|file| folder.join(file)))
    });
    Ok(files.collect())
}

/// The checkout beside the common Git folder of the linked worktree at `top`. Read from Git's own files,
/// as the program does: a Git that does not answer would hide a file the program still reads.
fn main_checkout(top: &Path) -> Result<Option<PathBuf>, Unreadable> {
    let git = top.join(".git");
    if git.is_dir() {
        return Ok(None);
    }
    let Some(named) = line_of(&git)? else {
        return Ok(None);
    };
    let Some(record) = named.strip_prefix("gitdir:") else {
        return Ok(None);
    };
    let record = top.join(record.trim());
    let Some(common) = line_of(&record.join("commondir"))? else {
        return Ok(None);
    };
    match confined_files::real_path(&record.join(common)) {
        Ok(common) => Ok(common.parent().map(Path::to_path_buf)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(_) => Err(Unreadable),
    }
}

fn line_of(file: &Path) -> Result<Option<String>, Unreadable> {
    let Some(line) = settings_file::read(file)? else {
        return Ok(None);
    };
    let line = String::from_utf8(line).map_err(|_| Unreadable)?;
    Ok(Some(line.trim().to_string()))
}

#[cfg(test)]
#[path = "kept_allows_tests.rs"]
mod tests;
