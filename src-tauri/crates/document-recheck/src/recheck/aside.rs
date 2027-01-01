//! The branch a recheck's results go to while the remote's default branch is checked out, which Atlas
//! never commits on: what it has answered, and whether it is Atlas's own.
//!
//! Each commit there names, line by line, the documents it answered and the text of the default branch
//! each answer was given on. So an answer stands exactly as long as `HEAD` has that text, whatever
//! branch is checked out.

use std::borrow::Cow;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::Path;

use git_calls::branch_checkout::checkout_with;

use super::{RecheckHold, remote_default, short_detail, tip_of};
use crate::repo::{read_head, valid_hash};
use crate::runner::{run_git, run_git_with_input};

pub(super) mod commit;
mod corrections;

pub const ASIDE_BRANCH: &str = "atlas/recheck";
const REFERENCE: &str = "refs/heads/atlas/recheck";
/// Begins a line `<blob at HEAD> <path from the top>` of a commit's message. A commit without one is
/// not Atlas's.
const ANSWERED: &str = "Atlas-Recheck: ";
/// The same of an answer that changed words of the document, and not its mark alone.
const REWORDED: &str = "Atlas-Recheck-Words: ";
/// `<commit> <time> <blob at HEAD> <path from the top>`: an answer of a commit this branch held
/// before the default branch was rewritten under it.
const KEPT: &str = "Atlas-Recheck-Kept: ";
const KEPT_REWORDED: &str = "Atlas-Recheck-Kept-Words: ";
/// `<blob at HEAD> <path from the top>`: a document whose corrected words found no place in that text;
/// [`GONE`] stands for the blob where `HEAD` had no such document. It is told while `HEAD` has that text.
const DROPPED: &str = "Atlas-Recheck-Dropped: ";
const GONE: &str = "-";
/// The commits read from the tip down; an answer below them counts as none.
const RUNS_MAX: &str = "--max-count=4096";

/// The commit that last answered a document.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Answer {
    pub(crate) commit: String,
    pub(crate) committed_at: String,
    /// Whether it changed words of the document, which its file has once the branch is merged.
    pub(crate) rewords: bool,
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

/// What the side branch has answered of the text now at `HEAD`; none where the remote names no default
/// branch. One read of Git where there is no such branch.
pub(crate) fn answers_here(top: &Path) -> Answers {
    let read = || {
        let Some(tip) = Tip::read(top)? else {
            return Ok(Answers::new());
        };
        let Some(default) = remote_default(top)? else {
            return Ok(Answers::new());
        };
        let Some(head) = read_head(top)? else {
            return Ok(Answers::new());
        };
        let default_tip = tip_of(top, &default)?;
        let branch = AsideBranch::read(top, &head, default_tip.as_deref(), tip)?;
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

impl Stored {
    /// Git gives a file one side lacks a mode of zeros.
    fn is_there(&self) -> bool {
        self.mode != "000000"
    }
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
        let commit = fields.next().unwrap_or_default().to_string();
        let leads_elsewhere = fields.next() != Some("");
        let message = fields.next().unwrap_or_default();
        Ok(Some(Self {
            is_run: !named_in(message, &commit, "").is_empty(),
            commit,
            leads_elsewhere,
        }))
    }
}

/// A document a commit answered.
#[derive(Debug, PartialEq, Eq)]
struct Named {
    path: String,
    /// The text at `HEAD` it was answered on, as a blob.
    answered_on: String,
    answer: Answer,
}

/// A commit Atlas made there.
struct Run {
    commit: String,
    /// Those it answered itself first.
    named: Vec<Named>,
    dropped: Vec<Dropped>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Dropped {
    path: String,
    /// `None` where `HEAD` had no such document.
    at_head: Option<String>,
}

/// What the branch last did with a document.
enum Newest<'a> {
    Answered(&'a Named),
    Dropped(&'a Dropped),
}

/// The documents the commit `commit`, of `committed_at`, names in its message.
fn named_in(message: &str, commit: &str, committed_at: &str) -> Vec<Named> {
    let kept = |line: &str, begins: &str| {
        let mut fields = line.strip_prefix(begins)?.splitn(3, ' ');
        let mut next = || fields.next().map(str::to_string);
        Some((next()?, next()?, next()?))
    };
    let own = |line: &str, begins: &str| {
        let rest = line.strip_prefix(begins)?.to_string();
        Some((commit.to_string(), committed_at.to_string(), rest))
    };
    let named = |line: &str| {
        let mark = own(line, ANSWERED).or_else(|| kept(line, KEPT));
        let words = || own(line, REWORDED).or_else(|| kept(line, KEPT_REWORDED));
        let rewords = mark.is_none();
        let (commit, committed_at, rest) = mark.or_else(words)?;
        let (answered_on, path) = rest.split_once(' ')?;
        let is_whole = valid_hash(&commit) && valid_hash(answered_on) && !path.is_empty();
        is_whole.then(|| Named {
            path: path.to_string(),
            answered_on: answered_on.to_string(),
            answer: Answer {
                commit,
                committed_at,
                rewords,
            },
        })
    };
    message.lines().filter_map(named).collect()
}

fn dropped_in(message: &str) -> Vec<Dropped> {
    let lines = message.lines();
    let dropped = lines.filter_map(|line| {
        let (at_head, path) = line.strip_prefix(DROPPED)?.split_once(' ')?;
        Some(Dropped {
            path: path.to_string(),
            at_head: (at_head != GONE).then(|| at_head.to_string()),
        })
    });
    dropped.collect()
}

/// A file that is not the same at `HEAD` and at the tip.
struct Differs {
    path: String,
    at_head: Stored,
    at_tip: Stored,
}

struct AsideBranch {
    tip: String,
    /// The commit of the default branch the tip was made over; empty without a run.
    made_over: String,
    /// Atlas's commits that `HEAD` does not hold, the newest first.
    runs: Vec<Run>,
    /// Whether `HEAD` lacks other commits below them, as after an amend of the default branch: those are
    /// the person's, and maybe what they took back.
    has_others_below: bool,
    /// Commits that carried answers name and Git has cleaned away.
    lost: HashSet<String>,
    /// By [`as_one_name`].
    differing: HashMap<String, Differs>,
}

impl AsideBranch {
    /// `None` when it is not Atlas's own.
    fn read(
        top: &Path,
        head: &str,
        default_tip: Option<&str>,
        tip: Tip,
    ) -> Result<Option<Self>, String> {
        let mut branch = Self {
            tip: tip.commit,
            made_over: String::new(),
            runs: Vec::new(),
            has_others_below: false,
            lost: HashSet::new(),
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
            "--format=%H%x1f%P%x1f%cI%x1f%B",
            &branch.tip,
            &below,
        ];
        let commits = succeeded(top, &args)?;
        let mut made_over: Option<String> = None;
        let mut below_runs = String::new();
        let mut first_other: Option<&str> = None;
        for commit in commits.split('\0').filter(|commit| !commit.is_empty()) {
            let mut fields = commit.splitn(4, '\u{1f}');
            let mut next = || fields.next().unwrap_or_default();
            let (commit, parents, committed_at, message) = (next(), next(), next(), next());
            let named = named_in(message, commit, committed_at);
            if named.is_empty() {
                first_other = first_other.or(Some(commit));
                continue;
            }
            if let Some(other) = first_other {
                // The default branch took these in and went on, and `HEAD` is behind it.
                if default_tip.is_some_and(|tip| is_ancestor(top, other, tip).unwrap_or(false)) {
                    break;
                }
                return Ok(None);
            }
            let mut parents = parents.split(' ').map(str::to_string);
            below_runs = parents.next().unwrap_or_default();
            made_over = made_over.or_else(|| parents.next());
            branch.runs.push(Run {
                commit: commit.to_string(),
                named,
                dropped: dropped_in(message),
            });
        }
        branch.has_others_below = first_other.is_some();
        if branch.runs.is_empty() {
            return Ok(Some(branch));
        }
        branch.made_over = made_over.unwrap_or(below_runs);
        if !branch.names_all_since_made(top)? {
            return Ok(None);
        }
        branch.lost = branch.lost_commits(top)?;
        branch.differing = differing(top, head, &branch.tip)?;
        Ok(Some(branch))
    }

    /// Whether nothing but documents its commits name differs from what it was made over. A person's
    /// change could stand in a commit of theirs that kept Atlas's words, as after an amend.
    fn names_all_since_made(&self, top: &Path) -> Result<bool, String> {
        let differing = differing(top, &self.made_over, &self.tip)?;
        let named: HashSet<_> = self.named().map(|named| as_one_name(&named.path)).collect();
        Ok(differing.keys().all(|path| named.contains(path.as_str())))
    }

    fn lost_commits(&self, top: &Path) -> Result<HashSet<String>, String> {
        let own: HashSet<&str> = self.runs.iter().map(|run| run.commit.as_str()).collect();
        let named = self.named().map(|named| named.answer.commit.as_str());
        let carried: HashSet<&str> = named.filter(|commit| !own.contains(commit)).collect();
        if carried.is_empty() {
            return Ok(HashSet::new());
        }
        let asked: String = carried.iter().map(|commit| format!("{commit}\n")).collect();
        let out = run_git_with_input(top, &["cat-file", "--batch-check"], asked.as_bytes())?;
        let printed = out.stdout_text();
        let there: HashSet<&str> = printed
            .lines()
            .filter_map(|line| line.split_once(" commit ").map(|(commit, _)| commit))
            .collect();
        let lost = carried.difference(&there);
        Ok(lost.map(ToString::to_string).collect())
    }

    /// The newest first.
    fn named(&self) -> impl Iterator<Item = &Named> {
        self.runs.iter().flat_map(|run| &run.named)
    }

    /// Each document once.
    fn newest(&self) -> impl Iterator<Item = Newest<'_>> {
        let mut seen = HashSet::new();
        let all = self.runs.iter().flat_map(|run| {
            let named = run.named.iter().map(Newest::Answered);
            named.chain(run.dropped.iter().map(Newest::Dropped))
        });
        all.filter(move |newest| {
            seen.insert(as_one_name(match newest {
                Newest::Answered(named) => &named.path,
                Newest::Dropped(dropped) => &dropped.path,
            }))
        })
    }

    /// Without those of documents whose words were dropped since: the branch has the default one's.
    fn newest_answers(&self) -> impl Iterator<Item = &Named> {
        self.newest().filter_map(|newest| match newest {
            Newest::Answered(named) => Some(named),
            Newest::Dropped(_) => None,
        })
    }

    /// Of a document answered more than once, the newest answer; none of a lost commit, of which nothing
    /// says any more on which code it was given.
    fn answers(&self) -> Answers {
        let mut answers = Answers::new();
        for named in self.newest_answers() {
            let path = as_one_name(&named.path).into_owned();
            let stands = self
                .differing
                .get(&path)
                .is_some_and(|differs| differs.at_head.id == named.answered_on);
            let is_lost = self.lost.contains(&named.answer.commit);
            if stands && !is_lost {
                answers.insert(path, named.answer.clone());
            }
        }
        answers
    }

    /// Those its commits say were dropped, that none answered since and `HEAD` has as they were then.
    fn said_dropped(&self, top: &Path, head: &str) -> Result<Vec<Dropped>, String> {
        let newest = self.newest().filter_map(|newest| match newest {
            Newest::Dropped(dropped) => Some(dropped),
            Newest::Answered(_) => None,
        });
        let dropped: Vec<&Dropped> = newest.collect();
        if dropped.is_empty() {
            return Ok(Vec::new());
        }
        let paths: Vec<&str> = dropped.iter().map(|one| one.path.as_str()).collect();
        let now = commit::stored_at(top, head, &paths)?;
        let stands = |one: &&Dropped| {
            let now = now.get(&*as_one_name(&one.path));
            let is_same = now.map(|(_, stored)| &stored.id) == one.at_head.as_ref();
            // Once all is merged, nothing is left to do about a document that is gone.
            is_same && (one.at_head.is_some() || self.has_text_head_lacks())
        };
        Ok(dropped.into_iter().filter(stands).cloned().collect())
    }

    fn has_text_head_lacks(&self) -> bool {
        self.newest_answers()
            .any(|named| self.differing.contains_key(&*as_one_name(&named.path)))
    }
}

fn is_ancestor(top: &Path, older: &str, newer: &str) -> Result<bool, String> {
    let args = ["merge-base", "--is-ancestor", older, newer];
    run_git(top, &args).map(|out| out.success)
}

pub(super) fn succeeded(top: &Path, args: &[&str]) -> Result<String, String> {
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

/// A branch Git allows no [`ASIDE_BRANCH`] beside: one names a folder of its records where the other
/// names a file.
fn name_in_the_way(top: &Path) -> Result<Option<String>, String> {
    let (above, _) = REFERENCE.rsplit_once('/').unwrap_or_default();
    let names = succeeded(top, &["for-each-ref", "--format=%(refname)", above])?;
    let is_in_the_way = |name: &&str| {
        let below = name.strip_prefix(REFERENCE);
        *name == above || below.is_some_and(|rest| rest.starts_with('/'))
    };
    let found = names.lines().find(is_in_the_way);
    Ok(found.map(|name| name.replacen("refs/heads/", "", 1)))
}

/// The side branch as a commit finds it; `None` where there is none yet.
pub(super) struct Aside(Option<AsideBranch>);

impl Aside {
    /// Atlas's branch is checked out there, and a commit would move files under the person.
    pub(super) fn is_open_in(folder: &Path) -> RecheckHold {
        let name = folder.file_name().unwrap_or(folder.as_os_str());
        RecheckHold {
            reason: "aside",
            detail: name.to_string_lossy().into_owned(),
        }
    }

    /// The hold when the branch cannot take a commit.
    pub(super) fn place(top: &Path, head: &str) -> Result<Result<Self, RecheckHold>, String> {
        let hold = |detail| RecheckHold {
            reason: "aside",
            detail,
        };
        if let Some(folder) = checkout_with(top, ASIDE_BRANCH, None)? {
            return Ok(Err(Self::is_open_in(&folder)));
        }
        let Some(tip) = Tip::read(top)? else {
            return Ok(match name_in_the_way(top)? {
                Some(branch) => Err(hold(branch)),
                None => Ok(Self(None)),
            });
        };
        Ok(match AsideBranch::read(top, head, Some(head), tip)? {
            Some(branch) => Ok(Self(Some(branch))),
            None => Err(hold(ASIDE_BRANCH.to_string())),
        })
    }

    /// The branch beside a checked-out one that is not the default; `None` where it is not there, or
    /// not Atlas's own.
    pub(super) fn waiting(
        top: &Path,
        head: &str,
        default_tip: Option<&str>,
    ) -> Result<Option<Self>, String> {
        let (Some(default_tip), Some(tip)) = (default_tip, Tip::read(top)?) else {
            return Ok(None);
        };
        let branch = AsideBranch::read(top, head, Some(default_tip), tip)?;
        Ok(branch.map(|branch| Self(Some(branch))))
    }

    pub(super) fn answers(&self) -> Answers {
        self.0
            .as_ref()
            .map_or_else(Answers::new, AsideBranch::answers)
    }

    /// The documents whose corrected words are not in the file `HEAD` has, as [`as_one_name`] gives them.
    pub(super) fn unmerged(&self, top: &Path, head: &str) -> Result<Unmerged, String> {
        let Some(branch) = &self.0 else {
            return Ok(Unmerged::default());
        };
        let corrections = branch.corrections(top, head)?;
        let one_name = |path: &String| as_one_name(path).into_owned();
        let waiting = corrections.waiting.iter();
        let dropped = branch.said_dropped(top, head)?;
        let dropped = dropped.iter().chain(&corrections.dropped);
        Ok(Unmerged {
            waiting: waiting.map(|waiting| one_name(&waiting.path)).collect(),
            dropped: dropped.map(|one| one_name(&one.path)).collect(),
        })
    }
}

#[derive(Default)]
pub(super) struct Unmerged {
    /// They come with the merge.
    pub(super) waiting: BTreeSet<String>,
    /// They do not: the default branch changed the same words, or has the document no longer.
    pub(super) dropped: BTreeSet<String>,
}
