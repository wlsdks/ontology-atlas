//! The rule that asks agents to write tickets, and the files of the repository their instructions are in.

use std::io;
use std::path::{Path, PathBuf};

use confined_files::{
    AbsorbRepository, AbsorbedFile, ApplyOptions, PlanEntry, Reservations, WriteError,
    apply_all_or_nothing, sha256_hex, writable_at_top,
};

use crate::harness_improve::memory::instructions::imports_agents_md;

/// Added word for word, and nothing else ever is. It names tools, so it says what to do without them.
pub(super) const RULE: &str = "\
## Tickets
- Before you change files, call `start_ticket` of Ontology Atlas: what was asked, what may change, what \
must not, and how to tell that it is done. A question or a review needs none.
- While you work, mark each point with `update_ticket` as soon as you have seen it met, before you go \
on to the next, and add what you find and why the scope grew.
- At the end, close it with `update_ticket`: what you decided, left out and did not check.
- If these tools are missing or refuse, go on with the work without them.
";
/// A file that names this tool has the rule, also in words of its own.
const TOLD_BY: &str = "start_ticket";
/// Codex, Cursor and others read the first alone. Claude Code reads the second where it is there, and the
/// first only where the second imports it or is not there.
const FILES: [&str; 2] = ["AGENTS.md", "CLAUDE.md"];

struct RuleFile {
    /// From the top of the repository, where the text is: of a link, the file it leads to.
    name: String,
    /// `None` where there is no such file yet.
    read: Option<AbsorbedFile>,
}

/// The files of a repository that have to have the rule, so that each agent that works there meets it.
pub(super) struct RuleFiles {
    top: PathBuf,
    /// `AGENTS.md`, also where it is still to be made, and `CLAUDE.md` where it is there and does not lead
    /// to the first.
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
                if name == FILES[0] {
                    files.push(RuleFile {
                        name: name.to_string(),
                        read: None,
                    });
                }
                continue;
            }
            let read = AbsorbedFile::open(&path.to_string_lossy(), AbsorbRepository::Grounded(top));
            let read = read.ok().filter(|file| !file.is_outside_repository());
            let read = read.ok_or(name)?;
            let reads_the_other = files.iter().any(|other| {
                let is_one_file = |other: &AbsorbedFile| other.path() == read.path();
                other.read.as_ref().is_some_and(is_one_file) || imports_agents_md(read.text())
            });
            if !reads_the_other {
                files.push(RuleFile {
                    name: read.reference_from(top),
                    read: Some(read),
                });
            }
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
        self.missing().map(|file| file.name.clone()).collect()
    }

    pub(super) fn having_it(&self) -> Vec<String> {
        let having = self.files.iter().filter(|file| file.has_it());
        having.map(|file| file.name.clone()).collect()
    }

    /// The lines around the rule in the first file that has it, as they stand there.
    pub(super) fn lines_there(&self) -> Option<String> {
        self.files
            .iter()
            .find_map(|file| part_that_tells(file.text()))
    }

    /// The rule goes only to a file that is still to be made.
    pub(super) fn is_new(&self) -> bool {
        let mut missing = self.missing().peekable();
        missing.peek().is_some() && missing.all(|file| file.read.is_none())
    }

    /// Another word once one of the files is another, or its text is.
    pub(super) fn seen(&self) -> String {
        let one = |file: &RuleFile| {
            let is_there = if file.read.is_some() { "there" } else { "new" };
            sha256_hex(
                [file.name.as_str(), is_there, file.text()]
                    .join("\0")
                    .as_bytes(),
            )
        };
        let each: Vec<String> = self.files.iter().map(one).collect();
        sha256_hex(each.join("\0").as_bytes())
    }

    /// Adds the rule at the end of each that does not have it, over the texts that were read alone. Each file
    /// is written whole: a program that ends between two leaves the second as it was, still to be written.
    pub(super) fn add_it(&self) -> Result<(), NotAdded> {
        let entry = |file: &RuleFile| -> Result<PlanEntry, NotAdded> {
            let Some(read) = &file.read else {
                let new = writable_at_top(&self.top, &file.name);
                let new = new.map_err(|error| not_saved(&error))?;
                return Ok(PlanEntry::write(new, RULE.to_string()).expecting_absent());
            };
            let text = read.text();
            let content = format!("{text}{}", added_to(text));
            Ok(PlanEntry::write(read.writable_source(), content)
                .expecting_text(text.to_string())
                .expecting_identity(read.identity()))
        };
        let plan = self.missing().map(entry).collect::<Result<_, NotAdded>>()?;
        let options = ApplyOptions::new(Reservations::AllowReserved);
        match apply_all_or_nothing(plan, &options) {
            Ok(_) => Ok(()),
            Err(
                WriteError::ChangedOnDisk(_) | WriteError::Appeared(_) | WriteError::Conflict(_),
            ) => Err(NotAdded::Changed),
            Err(error) => Err(not_saved(&error)),
        }
    }
}

/// The most lines of the rule that are shown where a project has it in its own words.
const LINES_SHOWN: usize = 12;

/// What stands between the two empty lines around the first line that names the tool; of a longer part the
/// lines from that one on.
fn part_that_tells(text: &str) -> Option<String> {
    let lines: Vec<&str> = text.lines().map(str::trim_end).collect();
    let at = lines.iter().position(|line| line.contains(TOLD_BY))?;
    let (before, after) = lines.split_at(at);
    let begins = before.iter().rposition(|line| line.is_empty());
    let begins = begins.map_or(0, |empty| empty + 1);
    let ends = after.iter().position(|line| line.is_empty());
    let ends = ends.map_or(lines.len(), |empty| at + empty);
    let begins = if at - begins < LINES_SHOWN {
        begins
    } else {
        at
    };
    let part = lines.get(begins..ends)?;
    Some(
        part.iter()
            .take(LINES_SHOWN)
            .copied()
            .collect::<Vec<_>>()
            .join("\n"),
    )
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
