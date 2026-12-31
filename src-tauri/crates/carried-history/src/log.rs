//! The commits of a range as one `git log` prints them.

/// Children come before their parents, and a merge lists what it changed on its first parent's line.
/// `--diff-merges` needs Git 2.31.
pub const LOG_OPTIONS: [&str; 7] = [
    "-z",
    "--topo-order",
    "--format=%x1e%H %cI %P",
    "--raw",
    "--no-abbrev",
    "--no-renames",
    "--diff-merges=first-parent",
];

const COMMIT_START: char = '\u{1e}';

/// A commit of the range.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Step<'a> {
    pub commit: &'a str,
    /// The commit time, `%cI`.
    pub committed_at: &'a str,
    pub parents: Vec<&'a str>,
    /// Against the first parent; all files of a commit without one.
    pub changes: Vec<Change<'a>>,
}

/// What a commit left at a path. A path taken away has the mode `000000`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Change<'a> {
    pub mode: &'a str,
    pub object: &'a str,
    pub path: &'a str,
}

impl Change<'_> {
    pub(crate) fn takes_away(&self) -> bool {
        self.mode == "000000"
    }
}

/// Reads what `git log` with [`LOG_OPTIONS`] printed. A path is the whole token behind its line, so a
/// name may hold a tab, a quote or [`COMMIT_START`]. `None` for a text of another shape.
pub fn steps_in(printed: &str) -> Option<Vec<Step<'_>>> {
    let mut steps: Vec<Step<'_>> = Vec::new();
    let mut tokens = printed.split('\0');
    while let Some(token) = tokens.next() {
        if let Some(commit) = token.strip_prefix(COMMIT_START) {
            let mut words = commit.split(' ').filter(|word| !word.is_empty());
            steps.push(Step {
                commit: words.next()?,
                committed_at: words.next()?,
                parents: words.collect(),
                changes: Vec::new(),
            });
            continue;
        }
        let line = token.trim_start_matches('\n');
        if line.is_empty() {
            continue;
        }
        let mut fields = line.strip_prefix(':')?.split(' ');
        let (_, mode, _, object) = (
            fields.next()?,
            fields.next()?,
            fields.next()?,
            fields.next()?,
        );
        let path = tokens.next()?;
        steps
            .last_mut()?
            .changes
            .push(Change { mode, object, path });
    }
    Some(steps)
}
