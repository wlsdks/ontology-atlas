//! The rule that asks agents to write tickets, and the files of the repository their instructions are in.

use std::io;
use std::path::{Path, PathBuf};

use confined_files::{
    AbsorbRepository, AbsorbedFile, ApplyOptions, PlanEntry, Reservations, StoredError,
    StoredRecord, WriteError, apply_all_or_nothing, replace_stored, sha256_hex,
};

use crate::harness_improve::memory::instructions::imports_agents_md;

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
/// Codex, Cursor and others read the first. Claude Code reads the second where it is there, and the first
/// only where the second imports it or is not there.
const FILES: [&str; 2] = ["AGENTS.md", "CLAUDE.md"];

struct RuleFile {
    name: &'static str,
    /// `None` where there is no such file yet.
    read: Option<AbsorbedFile>,
}

/// The files of a repository that have to have the rule, so that each agent that works there meets it.
pub(super) struct RuleFiles {
    top: PathBuf,
    /// Those that are there, without one whose text an agent reads through the other; and else the one to
    /// be made.
    files: Vec<RuleFile>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum NotAdded {
    Changed,
    NotSaved,
}

impl RuleFile {
    fn text(&self) -> &str {
        self.read.as_ref().map_or("", AbsorbedFile::text)
    }

    fn has_it(&self) -> bool {
        self.text().contains(TOLD_BY)
    }
}

impl RuleFiles {
    /// `Err` names one that cannot be read, or that leads out of the repository.
    pub(super) fn of(top: &Path) -> Result<Self, &'static str> {
        let mut files: Vec<RuleFile> = Vec::new();
        for name in FILES {
            let path = top.join(name);
            let there = path.symlink_metadata();
            if there.is_err_and(|error| error.kind() == io::ErrorKind::NotFound) {
                continue;
            }
            let read = AbsorbedFile::open(&path.to_string_lossy(), AbsorbRepository::Grounded(top));
            let read = read.ok().filter(|file| !file.is_outside_repository());
            let read = read.ok_or(name)?;
            let reads_the_other = files.iter().filter_map(|one| one.read.as_ref()).any(|one| {
                // One may be a link to the other.
                one.path() == read.path() || imports_agents_md(read.text())
            });
            if !reads_the_other {
                files.push(RuleFile {
                    name,
                    read: Some(read),
                });
            }
        }
        if files.is_empty() {
            files.push(RuleFile {
                name: FILES[0],
                read: None,
            });
        }
        Ok(Self {
            top: top.to_path_buf(),
            files,
        })
    }

    fn missing(&self) -> impl Iterator<Item = &RuleFile> {
        self.files.iter().filter(|file| !file.has_it())
    }

    /// The names of those the rule is still to be added to.
    pub(super) fn to_write(&self) -> Vec<String> {
        self.missing().map(|file| file.name.to_string()).collect()
    }

    pub(super) fn having_it(&self) -> Vec<String> {
        let having = self.files.iter().filter(|file| file.has_it());
        having.map(|file| file.name.to_string()).collect()
    }

    /// There is none yet, so the one the rule goes to is made.
    pub(super) fn is_new(&self) -> bool {
        self.files.iter().all(|file| file.read.is_none())
    }

    /// Another word once one of the files is another, or its text is.
    pub(super) fn seen(&self) -> String {
        let one = |file: &RuleFile| {
            let is_there = if file.read.is_some() { "there" } else { "new" };
            sha256_hex([file.name, is_there, file.text()].join("\0").as_bytes())
        };
        let each: Vec<String> = self.files.iter().map(one).collect();
        sha256_hex(each.join("\0").as_bytes())
    }

    /// Adds the rule at the end of each that does not have it, over the texts that were read alone. Each file
    /// is replaced whole: a program that ends between two leaves the second as it was, still to be written.
    pub(super) fn add_it(&self) -> Result<(), NotAdded> {
        if self.is_new() {
            let absent = StoredRecord::<()>::Absent.with(());
            let mut absent = absent.map_err(|_| NotAdded::NotSaved)?;
            let path = self.top.join(FILES[0]);
            let made = replace_stored(&path, &mut absent, RULE.as_bytes());
            return match made {
                Ok(_) => Ok(()),
                Err(StoredError::Changed) => Err(NotAdded::Changed),
                Err(error) => Err(not_saved(&error)),
            };
        }
        let there = self.missing().filter_map(|file| file.read.as_ref());
        let plan = there.map(|file| {
            let text = file.text();
            let content = format!("{text}{}", added_to(text));
            PlanEntry::write(file.writable_source(), content)
                .expecting_text(text.to_string())
                .expecting_identity(file.identity())
        });
        let options = ApplyOptions::new(Reservations::AllowReserved);
        match apply_all_or_nothing(plan.collect(), &options) {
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
