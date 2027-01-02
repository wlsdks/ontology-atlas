//! What is shown of each session and task outside the window, by what it does, and in how much of a line.

use std::collections::BTreeMap;
use std::path::PathBuf;

use atlas_contract::Moment;
use tower_watch::Whereabouts;
use unicode_segmentation::UnicodeSegmentation as _;

use super::spelled_out::on_one_line;

/// In a notice a longer name keeps its two ends, which are what tells projects apart.
const NAME_AT_MOST: usize = 24;

/// All of the panel, from the top.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::app_shell) struct Shown {
    /// One whose start nobody saw first, since it may be the longest, then the longest.
    pub(in crate::app_shell) waits: Vec<Session>,
    pub(in crate::app_shell) statement: Option<Statement>,
    /// Those last seen waiting, those that may wait and those that failed.
    pub(in crate::app_shell) others: Vec<Session>,
    /// The last to change first, as in `idle`.
    pub(in crate::app_shell) works: Vec<Session>,
    pub(in crate::app_shell) idle: Vec<Session>,
    /// By its terminal, the session of an agent of a started task that asks, or asked before.
    pub(in crate::app_shell) sessions: BTreeMap<String, String>,
    /// Atlas ends once no agent works.
    pub(in crate::app_shell) leaves: bool,
}

impl Shown {
    /// Whether a session that is not listed is known to wait no more. A lost list still names those
    /// that waited in it.
    pub(in crate::app_shell) const fn is_read(&self) -> bool {
        matches!(
            self.statement,
            None | Some(Statement::Calm | Statement::Lost { .. })
        )
    }
}

impl Session {
    /// Work lists no session of the background, and none of a folder outside Git.
    pub(in crate::app_shell) const fn opens_in_work(&self) -> bool {
        self.task.is_some() || (self.lives.is_some() && !self.is_in_background)
    }
}

/// What Atlas has to say of no session in particular.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::app_shell) enum Statement {
    Calm,
    Lost {
        /// A session waits all the same.
        some_wait: bool,
        last_read_at: Option<Moment>,
    },
    Reading,
    NoFolder,
    SwitchedOff,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::app_shell) struct Session {
    /// Tells it from every other, for as long as it runs.
    pub(in crate::app_shell) agent: String,
    pub(in crate::app_shell) project: String,
    /// None in the project's own folder.
    pub(in crate::app_shell) worktree: Option<String>,
    pub(in crate::app_shell) state: State,
    pub(in crate::app_shell) since_at: Option<Moment>,
    pub(in crate::app_shell) is_in_background: bool,
    /// Where Work shows it, if it does.
    pub(in crate::app_shell) lives: Option<Whereabouts>,
    /// The started task whose agent asks, in place of its session.
    pub(in crate::app_shell) task: Option<OfTask>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::app_shell) enum State {
    Waits(Wish),
    /// It waited when the panel was opened, and does not now.
    WaitsNoMore,
    WasWaiting(Wish, Moment),
    MayWait,
    Failed,
    Works,
    Idle,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::app_shell) enum Wish {
    Leave,
    Answer,
}

/// What only the row of a started task has, without a word of what is asked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::app_shell) struct OfTask {
    pub(in crate::app_shell) id: String,
    pub(in crate::app_shell) terminal: String,
    pub(in crate::app_shell) folder: String,
    pub(in crate::app_shell) repository: PathBuf,
    /// Each request by its id and when it came, the first first.
    pub(in crate::app_shell) asks: Vec<(String, Option<Moment>)>,
}

/// One line of plain text, cut in its middle and never inside a syllable.
pub(in crate::app_shell) fn short(name: &str) -> String {
    let name = on_one_line(name);
    let signs: Vec<&str> = name.graphemes(true).collect();
    if signs.len() <= NAME_AT_MOST {
        return name;
    }
    let (start, end) = (NAME_AT_MOST / 2, NAME_AT_MOST - NAME_AT_MOST / 2 - 1);
    let first = signs.iter().take(start);
    let last = signs.iter().skip(signs.len() - end);
    first.chain(&["…"]).chain(last).copied().collect()
}

/// As much of `words` as `fits`, cut in the middle and never inside a syllable: two names mostly differ at
/// their ends.
pub(in crate::app_shell) fn cut_to_fit(words: &str, fits: impl Fn(&str) -> bool) -> String {
    if fits(words) {
        return words.to_owned();
    }
    let signs: Vec<&str> = words.graphemes(true).collect();
    let with = |kept: usize| {
        let (start, end) = (kept - kept / 2, kept / 2);
        let first: String = signs.iter().take(start).copied().collect();
        let last: String = signs.iter().skip(signs.len() - end).copied().collect();
        format!("{first}…{last}")
    };
    let (mut most, mut too_long) = (0, signs.len());
    while too_long - most > 1 {
        let middle = usize::midpoint(most, too_long);
        if fits(&with(middle)) {
            most = middle;
        } else {
            too_long = middle;
        }
    }
    with(most)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_keeps_both_ends_and_spells_out_hidden_signs() {
        assert_eq!(short("shop"), "shop");
        let cut = short("customer-portal-backend-service");
        assert_eq!(cut, "customer-por…end-service");
        assert_eq!(cut.graphemes(true).count(), NAME_AT_MOST);
        assert_eq!(short("a\u{202e}b\nc"), "a\\u{202e}b c");
        // Korean from a Mac's file system comes as separate letters.
        let apart = "\u{1112}\u{1161}\u{11ab}".repeat(24);
        assert_eq!(short(&apart), apart);
    }
}
