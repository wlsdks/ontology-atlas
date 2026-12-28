//! The log Git keeps of where `HEAD` or a branch stood, and which of its rows made a commit there.

/// The most rows of a log that are looked through.
const MOST_MOVES: usize = 1000;

/// One row of such a log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeadMove {
    pub commit: String,
    /// What moved it, in Git's words. Empty where Git gives none, as in the first row of a worktree.
    pub why: String,
}

impl HeadMove {
    /// Whether the row tells of a commit made there, and not of one that was moved to.
    pub fn is_made(&self) -> bool {
        const ALWAYS: [&str; 4] = ["commit", "cherry-pick", "revert", "am"];
        /// The steps of a rebase, also of one that a pull runs, that write a commit.
        const STEPS: [&str; 7] = [
            "(pick)",
            "(reword)",
            "(edit)",
            "(squash)",
            "(fixup)",
            "(continue)",
            "(merge)",
        ];
        let why = self.why.as_str();
        let (act, _) = why.split_once(": ").unwrap_or((why, ""));
        let mut words = act.split(' ');
        words.next().is_some_and(|word| ALWAYS.contains(&word))
            || words.next_back().is_some_and(|step| STEPS.contains(&step))
            || why.contains(": Merge made by ")
    }
}

/// The commits `name` stood at and why, the newest first; none where Git keeps no log or cannot read it,
/// which `ask` answers with `None`.
pub fn head_moves<E>(
    name: &str,
    ask: impl FnOnce(&[&str]) -> Result<Option<Vec<u8>>, E>,
) -> Result<Vec<HeadMove>, E> {
    let most = format!("--max-count={MOST_MOVES}");
    let printed = ask(&["log", "-g", &most, "--format=%H %gs", name, "--"])?;
    let rows = String::from_utf8_lossy(printed.as_deref().unwrap_or_default()).into_owned();
    let rows = rows.lines().filter_map(|row| row.split_once(' '));
    Ok(rows
        .map(|(commit, why)| HeadMove {
            commit: commit.to_string(),
            why: why.to_string(),
        })
        .collect())
}
