//! The rule that asks agents to write tickets, and the file of the repository their instructions are in.

use std::io;
use std::path::{Path, PathBuf};

use confined_files::{
    AbsorbRepository, AbsorbedFile, ApplyOptions, PlanEntry, Reservations, StoredError,
    StoredRecord, WriteError, apply_all_or_nothing, replace_stored, sha256_hex,
};

/// Added word for word, and nothing else ever is. It names tools, so it says what to do without them.
pub(super) const RULE: &str = "\
## Tickets
- Before you change files, call `start_ticket` of Ontology Atlas: what was asked, what may change, what \
must not, and how to tell that it is done. A question or a review needs none.
- While you work, add with `update_ticket` what you find and why the scope grew.
- At the end, close it with `update_ticket`: what you decided, left out and did not check.
- If these tools are missing or refuse, go on with the work without them.
";
/// A file that names this tool has the rule, also in words of its own.
const TOLD_BY: &str = "start_ticket";
/// Codex, Cursor and others read the first; Claude Code the second.
const FILES: [&str; 2] = ["AGENTS.md", "CLAUDE.md"];

pub(super) struct RuleFile {
    pub(super) name: &'static str,
    /// `None` where there is no such file yet.
    pub(super) read: Option<AbsorbedFile>,
    path: PathBuf,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum NotAdded {
    Changed,
    NotSaved,
}

impl RuleFile {
    /// The first of the two that is there, and else the first to be made. `Err` names one that cannot be
    /// read, or that leads out of the repository.
    pub(super) fn of(top: &Path) -> Result<Self, &'static str> {
        let is_there = |name: &&&str| match top.join(name).symlink_metadata() {
            Err(error) => error.kind() != io::ErrorKind::NotFound,
            Ok(_) => true,
        };
        let there = FILES.iter().find(is_there);
        let name = there.copied().unwrap_or("AGENTS.md");
        let path = top.join(name);
        if there.is_none() {
            return Ok(Self {
                name,
                read: None,
                path,
            });
        }
        let read = AbsorbedFile::open(&path.to_string_lossy(), AbsorbRepository::Grounded(top));
        let read = read.ok().filter(|file| !file.is_outside_repository());
        Ok(Self {
            read: Some(read.ok_or(name)?),
            name,
            path,
        })
    }

    fn text(&self) -> &str {
        self.read.as_ref().map_or("", AbsorbedFile::text)
    }

    pub(super) fn has_it(&self) -> bool {
        self.text().contains(TOLD_BY)
    }

    /// Another word once the file is another, or its text is.
    pub(super) fn seen(&self) -> String {
        let is_there = if self.read.is_some() { "there" } else { "new" };
        let whole = [self.name, is_there, self.text()].join("\0");
        sha256_hex(whole.as_bytes())
    }

    /// Adds the rule at the end, over the text that was read alone.
    pub(super) fn add_it(&self) -> Result<(), NotAdded> {
        let Some(file) = &self.read else {
            let absent = StoredRecord::<()>::Absent.with(());
            let mut absent = absent.map_err(|_| NotAdded::NotSaved)?;
            let made = replace_stored(&self.path, &mut absent, RULE.as_bytes());
            return match made {
                Ok(_) => Ok(()),
                Err(StoredError::Changed) => Err(NotAdded::Changed),
                Err(error) => Err(not_saved(&error)),
            };
        };
        let text = file.text();
        let content = format!("{text}{}", added_to(text));
        let entry = PlanEntry::write(file.writable_source(), content)
            .expecting_text(text.to_string())
            .expecting_identity(file.identity());
        let options = ApplyOptions::new(Reservations::AllowReserved);
        match apply_all_or_nothing(vec![entry], &options) {
            Ok(_) => Ok(()),
            Err(WriteError::ChangedOnDisk(_) | WriteError::Conflict(_)) => Err(NotAdded::Changed),
            Err(error) => Err(not_saved(&error)),
        }
    }
}

fn not_saved(error: &dyn std::fmt::Display) -> NotAdded {
    log::warn!("the rule for tickets was not saved: {error}");
    NotAdded::NotSaved
}

/// The rule with an empty line before it, in the line ends of `text`.
fn added_to(text: &str) -> String {
    let before = if text.is_empty() || text.ends_with("\n\n") || text.ends_with("\r\n\r\n") {
        ""
    } else if text.ends_with('\n') {
        "\n"
    } else {
        "\n\n"
    };
    let added = format!("{before}{RULE}");
    if text.contains("\r\n") {
        added.replace('\n', "\r\n")
    } else {
        added
    }
}
