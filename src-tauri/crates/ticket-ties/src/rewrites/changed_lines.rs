//! Which lines a step of work added and replaced, and which commits those had come with. Git prints text of
//! files for it, which goes no further than this file.

use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::path::Path;
use std::sync::{Mutex, PoisonError};

use hardened_git::{CommitId, RepoPath, each_at_once};

use crate::git::{Git, GitFailed};
use crate::kind::{FileKind, file_kind};

use super::kept::Step;

/// The text of some steps. More is asked for in halves.
const MOST_OUTPUT: usize = 64 * 1024 * 1024;
/// The text of one step alone.
const MOST_OF_ONE: usize = 256 * 1024 * 1024;
const GITS_AT_ONCE: usize = 4;
const STEPS_A_RUN: usize = 8;
/// Windows takes 32,000 characters of arguments.
const PARTS_A_RUN: usize = 800;
/// A person may have set another one, which only some of the questions here would follow.
const DIFF_OF_GIT: [&str; 2] = ["-c", "diff.algorithm=myers"];
const LINES_ARE_OLD_AFTER: i64 = 90 * 24 * 60 * 60;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Change {
    pub step: Step,
    pub before: CommitId,
    pub after: CommitId,
    /// When `before` was made, in seconds.
    pub made: i64,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct Lines {
    pub added: u32,
    /// Of the lines it replaced or removed, how many each commit had added. A line older than
    /// [`LINES_ARE_OLD_AFTER`] is nobody's.
    pub replaced: HashMap<CommitId, u32>,
}

#[derive(Debug, Default, PartialEq, Eq)]
struct Edit {
    added: u32,
    replaced: Vec<OldLines>,
}

/// Parts of a file as it was before.
#[derive(Debug, PartialEq, Eq)]
struct OldLines {
    path: RepoPath,
    parts: Vec<Range<u32>>,
}

/// Git for several threads, and why it told nothing of some steps.
pub(super) struct SharedGit<'a> {
    pub folder: &'a Path,
    pub stop: &'a (dyn Fn() -> bool + Sync),
    pub failures: Mutex<Vec<GitFailed>>,
}

impl SharedGit<'_> {
    fn ask(&self, args: &[&str], stdin: &str, most: usize) -> Result<Vec<u8>, GitFailed> {
        let (folder, stop) = (self.folder, self.stop);
        Git { folder, stop }.bytes(args, stdin, most)
    }

    fn failed(&self, error: GitFailed) {
        let mut failures = self.failures.lock().unwrap_or_else(PoisonError::into_inner);
        failures.push(error);
    }

    /// What `changes` did, in their order; `None` of one that Git failed to tell. At most [`GITS_AT_ONCE`]
    /// programs run at a time.
    pub(super) fn lines_of(&self, changes: &[Change]) -> Vec<Option<Lines>> {
        let runs: Vec<&[Change]> = changes.chunks(STEPS_A_RUN).collect();
        let edits = each_at_once(GITS_AT_ONCE, &runs, |changes| self.edits_of(changes));
        let mut edits: Vec<Option<Edit>> = edits.into_iter().flatten().collect();
        let mut asked = Vec::new();
        for (at, (change, edit)) in changes.iter().zip(&mut edits).enumerate() {
            let old = edit.iter_mut().flat_map(|edit| edit.replaced.drain(..));
            asked.extend(old.map(|old| (at, change, old)));
        }
        let writers = each_at_once(GITS_AT_ONCE, &asked, |(_, change, old)| {
            self.writers_of(change, old)
        });
        let of_edit = |edit: Edit| Lines {
            added: edit.added,
            replaced: HashMap::new(),
        };
        let mut lines: Vec<Option<Lines>> =
            edits.into_iter().map(|edit| edit.map(of_edit)).collect();
        for ((at, ..), writers) in asked.iter().zip(writers) {
            let Some(told) = lines.get_mut(*at) else {
                continue;
            };
            match (told.as_mut(), writers) {
                (Some(lines), Some(writers)) => {
                    for (commit, count) in writers {
                        *lines.replaced.entry(commit).or_default() += count;
                    }
                }
                _ => *told = None,
            }
        }
        lines
    }

    fn edits_of(&self, changes: &[Change]) -> Vec<Option<Edit>> {
        match self.compared(changes) {
            Ok(edits) => edits.into_iter().map(Some).collect(),
            Err(error) if changes.len() > 1 && error.is_of_one_part() => {
                let (one, other) = changes.split_at(changes.len() / 2);
                let mut edits = self.edits_of(one);
                edits.extend(self.edits_of(other));
                edits
            }
            Err(error) => {
                self.failed(error);
                changes.iter().map(|_| None).collect()
            }
        }
    }

    fn compared(&self, changes: &[Change]) -> Result<Vec<Edit>, GitFailed> {
        let args = [
            "-c",
            "core.quotePath=false",
            "diff-tree",
            "--stdin",
            "--always",
            "-r",
            "-p",
            "-U0",
            "-w",
            "-M",
            "-l2000",
            "--src-prefix=a/",
            "--dst-prefix=b/",
            "--no-ext-diff",
            "--no-textconv",
            "--diff-algorithm=myers",
            // Of a submodule the one line says which commit it stands at.
            "--ignore-submodules=all",
        ];
        let most = match changes {
            [_] => MOST_OF_ONE,
            _ => MOST_OUTPUT,
        };
        let asked: String = changes
            .iter()
            .flat_map(|change| [change.after.as_str(), " ", change.before.as_str(), "\n"])
            .collect();
        let printed = self.ask(&args, &asked, most)?;
        edits_in(&printed, changes).ok_or(GitFailed::NotAnAnswer)
    }

    fn writers_of(&self, change: &Change, old: &OldLines) -> Option<HashMap<CommitId, u32>> {
        let oldest = format!("--max-age={}", change.made - LINES_ARE_OLD_AFTER);
        let parts: Vec<String> = old
            .parts
            .iter()
            .map(|part| format!("-L{},{}", part.start, part.end - 1))
            .collect();
        let mut args = DIFF_OF_GIT.to_vec();
        args.extend(["blame", "-w", "--incremental", oldest.as_str()]);
        args.extend(parts.iter().map(String::as_str));
        args.extend([change.before.as_str(), "--", old.path.as_str()]);
        match self.ask(&args, "", MOST_OUTPUT) {
            Ok(printed) => Some(writers_in(&printed)),
            Err(error) => {
                self.failed(error);
                None
            }
        }
    }
}

fn lines_in(printed: &[u8]) -> impl Iterator<Item = &[u8]> {
    printed.split(|byte| *byte == b'\n')
}

/// `<commit> <line then> <line now> <lines>` starts each run of lines. `boundary` stands only behind the first
/// of a commit's runs, and says that Git looked no further back.
fn writers_in(printed: &[u8]) -> HashMap<CommitId, u32> {
    let mut writers = HashMap::new();
    let mut not_looked_behind = HashSet::new();
    let mut last = None;
    for line in lines_in(printed) {
        if line == b"boundary" {
            not_looked_behind.extend(last.clone());
        } else if let Some((commit, count)) = run_in(line) {
            *writers.entry(commit.clone()).or_default() += count;
            last = Some(commit);
        }
    }
    writers.retain(|commit, _| !not_looked_behind.contains(commit));
    writers
}

fn run_in(line: &[u8]) -> Option<(CommitId, u32)> {
    let mut words = std::str::from_utf8(line).ok()?.split(' ');
    let commit = CommitId::new(words.next()?)?;
    let count = words.nth(2)?.parse().ok()?;
    words.next().is_none().then_some((commit, count))
}

/// The patch under each commit. `None` where it does not fit what was asked.
fn edits_in(printed: &[u8], changes: &[Change]) -> Option<Vec<Edit>> {
    let mut edits: Vec<Edit> = Vec::with_capacity(changes.len());
    let mut changes = changes.iter().peekable();
    let (mut old, mut new) = (None, None);
    let mut lines = lines_in(printed);
    while let Some(line) = lines.next() {
        if changes
            .next_if(|change| change.after.as_str().as_bytes() == line)
            .is_some()
        {
            edits.push(Edit::default());
        } else if let Some(name) = line.strip_prefix(b"--- ") {
            old = path_in(name, b"a/");
        } else if let Some(name) = line.strip_prefix(b"+++ ") {
            new = path_in(name, b"b/");
            let edit = edits.last_mut()?;
            if let Some(path) = old.as_ref().filter(|_| is_code(new.as_ref(), old.as_ref())) {
                edit.replaced.push(OldLines {
                    path: path.clone(),
                    parts: Vec::new(),
                });
            }
        } else if let Some(hunk) = line.strip_prefix(b"@@ -") {
            let (gone, come) = hunk_in(hunk)?;
            // A removed line of the text may look like the head of a file: `-- x` is printed as `--- x`.
            for _ in 0..gone.len() + come.len() {
                while lines.next()?.starts_with(b"\\") {}
            }
            if !is_code(new.as_ref(), old.as_ref()) {
                continue;
            }
            let edit = edits.last_mut()?;
            edit.added = edit.added.checked_add(u32::try_from(come.len()).ok()?)?;
            if gone.is_empty() || old.is_none() {
                continue;
            }
            let of_the_file = edit.replaced.last_mut()?;
            if of_the_file.parts.len() == PARTS_A_RUN {
                let path = of_the_file.path.clone();
                let parts = vec![gone];
                edit.replaced.push(OldLines { path, parts });
            } else {
                of_the_file.parts.push(gone);
            }
        }
    }
    for edit in &mut edits {
        edit.replaced.retain(|old| !old.parts.is_empty());
    }
    changes.next().is_none().then_some(edits)
}

fn is_code(new: Option<&RepoPath>, old: Option<&RepoPath>) -> bool {
    new.or(old)
        .is_some_and(|path| file_kind(path.as_str()) == FileKind::Code)
}

/// `None` of `/dev/null`, and of a name that is no text, whose lines nobody is told of.
fn path_in(name: &[u8], side: &[u8]) -> Option<RepoPath> {
    // Git puts a tab behind a name with a space.
    let name = name.strip_suffix(b"\t").unwrap_or(name);
    let unquoted = match name.strip_prefix(b"\"") {
        Some(quoted) => unquoted(quoted.strip_suffix(b"\"")?)?,
        None => name.to_vec(),
    };
    let path = std::str::from_utf8(unquoted.strip_prefix(side)?).ok()?;
    RepoPath::from_parts(path.split('/'))
}

/// As C writes it, which Git does for a name with a control character, a quote or a backslash.
fn unquoted(quoted: &[u8]) -> Option<Vec<u8>> {
    let mut bytes = quoted.iter().copied();
    let mut name = Vec::with_capacity(quoted.len());
    while let Some(byte) = bytes.next() {
        if byte != b'\\' {
            name.push(byte);
            continue;
        }
        name.push(match bytes.next()? {
            b'a' => 0x07,
            b'b' => 0x08,
            b't' => b'\t',
            b'n' => b'\n',
            b'v' => 0x0b,
            b'f' => 0x0c,
            b'r' => b'\r',
            first @ b'0'..=b'3' => {
                let digit = |byte: u8| (byte as char).to_digit(8);
                let value = digit(first)? * 64 + digit(bytes.next()?)? * 8 + digit(bytes.next()?)?;
                u8::try_from(value).ok()?
            }
            other => other,
        });
    }
    Some(name)
}

/// `<first>[,<lines>] +<first>[,<lines>] @@`: the lines before and after.
fn hunk_in(head: &[u8]) -> Option<(Range<u32>, Range<u32>)> {
    let end = head.windows(3).position(|three| three == b" @@")?;
    let (gone, come) = std::str::from_utf8(head.get(..end)?)
        .ok()?
        .split_once(" +")?;
    let part = |text: &str| {
        let (first, count) = text.split_once(',').unwrap_or((text, "1"));
        let first: u32 = first.parse().ok()?;
        Some(first..first.checked_add(count.parse().ok()?)?)
    };
    Some((part(gone)?, part(come)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id(of: char) -> CommitId {
        CommitId::new(&of.to_string().repeat(40)).unwrap()
    }

    fn changes(of: &[char]) -> Vec<Change> {
        let change = |after: &char| Change {
            step: Step::default(),
            before: id('0'),
            after: id(*after),
            made: 0,
        };
        of.iter().map(change).collect()
    }

    fn old(path: &str, parts: &[Range<u32>]) -> OldLines {
        OldLines {
            path: RepoPath::new(path).unwrap(),
            parts: parts.to_vec(),
        }
    }

    #[test]
    fn text_that_looks_like_a_head_is_counted_as_text() {
        let (c, d) = (id('c'), id('d'));
        let printed = format!(
            "{}\n{}\ndiff --git a/src/a b.sql b/src/new.sql\n\
             --- a/src/a b.sql\t\n+++ b/src/new.sql\n@@ -3,2 +3 @@ select\n--- a/x\n\
             -@@ -1 +1 @@\n\\ No newline at end of file\n+++ b/docs/x.md\n@@ -9 +8,0 @@\n-gone\n\
             diff --git a/docs/a.md b/docs/a.md\n--- a/docs/a.md\n+++ b/docs/a.md\n@@ -1 +1 @@\n-a\n+b\n",
            c.as_str(),
            d.as_str()
        );
        let told = edits_in(printed.as_bytes(), &changes(&['c', 'd'])).unwrap();
        assert_eq!(told[0], Edit::default());
        assert_eq!(told[1].added, 1);
        assert_eq!(told[1].replaced, [old("src/a b.sql", &[3..5, 9..10])]);
    }

    #[test]
    fn an_answer_that_was_cut_or_is_of_other_steps_is_not_taken() {
        let c = id('c');
        let c = c.as_str();
        for printed in [
            format!("{c}\n"),
            format!("{c}\n--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a"),
        ] {
            assert_eq!(edits_in(printed.as_bytes(), &changes(&['c', 'd'])), None);
        }
    }

    #[test]
    fn a_name_with_odd_characters_is_read() {
        let name = path_in(br#""a/src/\"x\\\303\251.ts""#, b"a/").unwrap();
        assert_eq!(name.as_str(), "src/\"x\\é.ts");
        assert_eq!(path_in(b"/dev/null", b"a/"), None);
    }

    #[test]
    fn a_commit_git_did_not_look_behind_has_no_line() {
        let (c, d) = (id('c'), id('d'));
        let (c, d) = (c.as_str(), d.as_str());
        let printed = format!(
            "{c} 1 1 5\nauthor x\nboundary\nfilename a\n{d} 7 8 2\nsummary {c} 1 1 5 x\n\
             filename a\n{c} 20 20 3\nfilename a\n{d} 1 30 1\nfilename a\n"
        );
        assert_eq!(
            writers_in(printed.as_bytes()),
            HashMap::from([(id('d'), 3)])
        );
    }
}
