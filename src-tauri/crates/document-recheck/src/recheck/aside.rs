//! The branch a recheck's results go to while the remote's default branch is checked out, which Atlas
//! never commits on: what it has answered, and whether it is Atlas's own.
//!
//! Each commit there names, line by line, the documents it answered and the text of the default branch
//! each answer was given on. So an answer stands exactly as long as `HEAD` has that text.

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::path::Path;

use git_calls::branch_checkout::checkout_with;

use super::{RecheckHold, remote_default, short_detail};
use crate::repo::{checked_out_ref, read_head, valid_hash};
use crate::runner::run_git;

pub(super) mod commit;

pub const ASIDE_BRANCH: &str = "atlas/recheck";
const REFERENCE: &str = "refs/heads/atlas/recheck";
/// Begins a line `<blob at HEAD> <path from the top>` of a commit's message. A commit without one is
/// not Atlas's.
const ANSWERED: &str = "Atlas-Recheck: ";
/// The commits read from the tip down; an answer below them counts as none.
const RUNS_MAX: &str = "--max-count=4096";

/// The commit that last answered a document.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Answer {
    pub(crate) commit: String,
    pub(crate) committed_at: String,
}

/// By the document's path from the top, as [`as_one_name`] gives it.
pub(crate) type Answers = HashMap<String, Answer>;

/// A Mac's disk takes a syllable composed and apart for one name, and Git there may print either.
pub(crate) fn as_one_name(path: &str) -> Cow<'_, str> {
    if cfg!(target_os = "macos") {
        vault_document::nfc(path)
    } else {
        Cow::Borrowed(path)
    }
}

/// What the side branch has answered of the text now at `HEAD`; none unless the default branch is
/// checked out. One read of Git where there is no such branch.
pub(crate) fn answers_here(top: &Path) -> Answers {
    let read = || {
        let Some(tip) = Tip::read(top)? else {
            return Ok(Answers::new());
        };
        let default = remote_default(top)?.map(|branch| format!("refs/heads/{branch}"));
        let Some(head) = read_head(top)?.filter(|_| default.is_some()) else {
            return Ok(Answers::new());
        };
        if checked_out_ref(top)? != default {
            return Ok(Answers::new());
        }
        let branch = AsideBranch::read(top, &head, tip)?;
        Ok(branch.map_or_else(Answers::new, |branch| branch.answers()))
    };
    read().unwrap_or_else(|error: String| {
        log::warn!("what was answered on {ASIDE_BRANCH} could not be read: {error}");
        Answers::new()
    })
}

/// A file as a commit holds it.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Stored {
    mode: String,
    id: String,
}

struct Tip {
    commit: String,
    leads_elsewhere: bool,
    is_run: bool,
}

impl Tip {
    fn read(top: &Path) -> Result<Option<Self>, String> {
        let format = "--format=%(refname)%00%(objectname)%00%(symref)%00%(contents)";
        let out = run_git(top, &["for-each-ref", format, REFERENCE])?;
        if !out.success {
            return Err(short_detail(&out.stderr));
        }
        let mut fields = out.stdout.splitn(4, '\0');
        // Without the branch Git lists those below its name.
        if fields.next() != Some(REFERENCE) {
            return Ok(None);
        }
        Ok(Some(Self {
            commit: fields.next().unwrap_or_default().to_string(),
            leads_elsewhere: fields.next() != Some(""),
            is_run: fields
                .next()
                .is_some_and(|message| !named_in(message).is_empty()),
        }))
    }
}

/// A commit Atlas made there.
struct Run {
    answer: Answer,
    /// The text at `HEAD` each document was answered on, as a blob, and its path.
    named: Vec<(String, String)>,
}

fn named_in(message: &str) -> Vec<(String, String)> {
    let lines = message
        .lines()
        .filter_map(|line| line.strip_prefix(ANSWERED));
    lines
        .filter_map(|line| line.split_once(' '))
        .filter(|(blob, path)| valid_hash(blob) && !path.is_empty())
        .map(|(blob, path)| (blob.to_string(), path.to_string()))
        .collect()
}

/// A file that is not the same at `HEAD` and at the tip.
struct Differs {
    path: String,
    at_head: Stored,
    at_tip: Stored,
}

struct AsideBranch {
    tip: String,
    /// Atlas's commits that `HEAD` does not hold, the newest first.
    runs: Vec<Run>,
    /// Whether `HEAD` lacks other commits below them, as after an amend of the default branch.
    has_others_below: bool,
    /// By [`as_one_name`].
    differing: HashMap<String, Differs>,
}

impl AsideBranch {
    /// `None` when it is not Atlas's own.
    fn read(top: &Path, head: &str, tip: Tip) -> Result<Option<Self>, String> {
        let mut branch = Self {
            tip: tip.commit,
            runs: Vec::new(),
            has_others_below: false,
            differing: HashMap::new(),
        };
        if tip.leads_elsewhere {
            return Ok(None);
        }
        if !tip.is_run {
            return Ok(is_ancestor(top, &branch.tip, head)?.then_some(branch));
        }
        let below = format!("^{head}");
        let args = [
            "-c",
            "i18n.logOutputEncoding=UTF-8",
            "log",
            "--first-parent",
            RUNS_MAX,
            "-z",
            "--format=%H%x1f%cI%x1f%B",
            &branch.tip,
            &below,
        ];
        let commits = succeeded(top, &args)?;
        for commit in commits.split('\0').filter(|commit| !commit.is_empty()) {
            let mut fields = commit.splitn(3, '\u{1f}');
            let mut next = || fields.next().unwrap_or_default().to_string();
            let answer = Answer {
                commit: next(),
                committed_at: next(),
            };
            let named = named_in(&next());
            if named.is_empty() {
                branch.has_others_below = true;
            } else if branch.has_others_below {
                return Ok(None);
            } else {
                branch.runs.push(Run { answer, named });
            }
        }
        if !branch.runs.is_empty() {
            branch.differing = differing(top, head, &branch.tip)?;
        }
        Ok(Some(branch))
    }

    /// Of a document answered more than once, the newest answer.
    fn answers(&self) -> Answers {
        let mut seen = HashSet::new();
        let mut answers = Answers::new();
        for run in &self.runs {
            for (answered_on, path) in &run.named {
                let path = as_one_name(path).into_owned();
                let stands = self
                    .differing
                    .get(&path)
                    .is_some_and(|differs| differs.at_head.id == *answered_on);
                if seen.insert(path.clone()) && stands {
                    answers.insert(path, run.answer.clone());
                }
            }
        }
        answers
    }

    fn has_text_head_lacks(&self) -> bool {
        let mut named = self.runs.iter().flat_map(|run| &run.named);
        named.any(|(_, path)| self.differing.contains_key(&*as_one_name(path)))
    }
}

fn is_ancestor(top: &Path, older: &str, newer: &str) -> Result<bool, String> {
    let args = ["merge-base", "--is-ancestor", older, newer];
    run_git(top, &args).map(|out| out.success)
}

fn succeeded(top: &Path, args: &[&str]) -> Result<String, String> {
    let out = run_git(top, args)?;
    if out.success {
        Ok(out.stdout)
    } else {
        Err(short_detail(&out.stderr))
    }
}

fn differing(top: &Path, head: &str, tip: &str) -> Result<HashMap<String, Differs>, String> {
    let args = [
        "diff-tree",
        "-r",
        "-z",
        "--raw",
        "--no-abbrev",
        "--no-renames",
        head,
        tip,
    ];
    let raw = succeeded(top, &args)?;
    let mut fields = raw.split('\0');
    let mut differing = HashMap::new();
    // `:<mode> <mode> <id> <id> <status>`, then the name.
    while let (Some(facts), Some(path)) = (fields.next(), fields.next()) {
        let mut facts = facts.trim_start_matches(':').split(' ').map(str::to_string);
        let mut next = || facts.next().unwrap_or_default();
        let (head_mode, tip_mode, head_id, tip_id) = (next(), next(), next(), next());
        let stored = |mode, id| Stored { mode, id };
        let differs = Differs {
            path: path.to_string(),
            at_head: stored(head_mode, head_id),
            at_tip: stored(tip_mode, tip_id),
        };
        differing.insert(as_one_name(path).into_owned(), differs);
    }
    Ok(differing)
}

/// The side branch as a commit finds it; `None` where there is none yet.
pub(super) struct Aside(Option<AsideBranch>);

impl Aside {
    /// The hold when the branch cannot take a commit.
    pub(super) fn place(top: &Path, head: &str) -> Result<Result<Self, RecheckHold>, String> {
        let hold = |detail| RecheckHold {
            reason: "aside",
            detail,
        };
        if let Some(folder) = checkout_with(top, ASIDE_BRANCH, None)? {
            let name = folder.file_name().unwrap_or(folder.as_os_str());
            return Ok(Err(hold(name.to_string_lossy().into_owned())));
        }
        let Some(tip) = Tip::read(top)? else {
            return Ok(Ok(Self(None)));
        };
        Ok(match AsideBranch::read(top, head, tip)? {
            Some(branch) => Ok(Self(Some(branch))),
            None => Err(hold(ASIDE_BRANCH.to_string())),
        })
    }

    pub(super) fn answers(&self) -> Answers {
        self.0
            .as_ref()
            .map_or_else(Answers::new, AsideBranch::answers)
    }
}
