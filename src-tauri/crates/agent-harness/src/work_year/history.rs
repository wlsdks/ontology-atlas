//! What one repository's history says of the year, read with one `git log`: the commits its own
//! configured user made with an agent, and what the project held at each week's end.

use std::collections::HashSet;
use std::path::Path;

use atlas_contract::{Budget, Halt, Late};
use git_calls::base_line::base_line;
use git_calls::repo::read_head;
use git_calls::runner::{LocalReadFailure, local_git_read, run_git_while};

use super::calendar::Calendar;
use super::code_part::code_part;
use super::named_agent::is_agent;
use super::person::Person;
use super::standing::{Held, Standing};
use super::{CommitGap, DAYS, WEEK_DAYS, WEEKS};

/// The fields of [`Commit`], each ended by a NUL, which no message can hold; `-z` ends each name
/// after them with one too.
const FORMAT: &str = "--format=tformat:%H%x00%P%x00%ae%x00%aE%x00%aN%x00%at%x00%ct%x00%(trailers:key=Co-Authored-By,valueonly,unfold,separator=%x1f)";
const FIELDS: usize = 8;

pub(super) struct History {
    /// `None` when Git does not say who the person is.
    pub(super) own: Option<OwnCommits>,
    /// Of each week, the one that ends today first; `None` before the first commit of a branch or
    /// where the history is cut.
    pub(super) standing: Vec<Option<Held>>,
    /// How many of the last days the history on this computer reaches whole.
    pub(super) days_known: usize,
    pub(super) gaps: Vec<CommitGap>,
}

pub(super) struct OwnCommits {
    /// By how many days ago the author made them.
    pub(super) days: Vec<u64>,
    /// The parts of the code they touched, by week.
    pub(super) parts: Vec<HashSet<String>>,
}

impl From<Late> for CommitGap {
    fn from(Late: Late) -> Self {
        Self::TooSlow
    }
}

/// `map` is the open folder from `root`, if it lies in it. O(changed names of the year); of the
/// names, only those of the parts, the concepts and the agent guides are held.
pub(super) fn history(
    root: &Path,
    map: Option<String>,
    calendar: &Calendar,
    budget: &Budget,
) -> Result<History, CommitGap> {
    let said = |args: &[&str]| match local_git_read(root, args, budget) {
        Ok(text) => Ok(Some(text)),
        Err(Halt::Late) => Err(CommitGap::TooSlow),
        Err(Halt::Refused(LocalReadFailure::Refused)) => Ok(None),
        Err(Halt::Refused(_)) => Err(CommitGap::Unreadable),
    };
    let person = Person::configured(
        said(&["config", "--get", "user.email"])?,
        said(&["config", "--get", "user.name"])?,
    );
    let is_shallow = said(&["rev-parse", "--is-shallow-repository"])?
        .ok_or(CommitGap::Unreadable)?
        .trim()
        == "true";
    let head = read_head(root).map_err(|_| CommitGap::Unreadable)?;
    let main = base_line(&|args| said(args).ok()?).map(|line| line.reference);
    // A look for the main branch that ran out of time says there is none.
    budget.left()?;

    let standing = match &head {
        Some(head) => {
            let mut asked = vec!["ls-tree", "-r", "-z", "--name-only", head, "--"];
            asked.extend([".claude/", ".agents/"]);
            match map.as_deref() {
                Some("") => asked.truncate(6),
                Some(map) => asked.push(map),
                None => {}
            }
            let files = said(&asked)?.ok_or(CommitGap::Unreadable)?;
            Some(Standing::at_head(head.clone(), map, files.split('\0')))
        }
        None => None,
    };
    let mut walk = Walk {
        calendar,
        own: person.is_some().then(|| OwnCommits {
            days: vec![0; DAYS],
            parts: vec![HashSet::new(); WEEKS],
        }),
        person,
        is_shallow,
        standing,
        days_known: DAYS,
        commit: Commit::default(),
    };
    let tips: Vec<&str> = [&head, &main]
        .into_iter()
        .filter_map(Option::as_deref)
        .collect();
    if !tips.is_empty() {
        read_log(root, &tips, budget, &mut walk)?;
    }
    Ok(walk.ended())
}

/// Children before parents, so that the first-parent line is met in its order; a merge's names are
/// what it changed on that line.
fn read_log(
    root: &Path,
    tips: &[&str],
    budget: &Budget,
    walk: &mut Walk<'_>,
) -> Result<(), CommitGap> {
    let since = format!("--since=@{}", walk.calendar.before_the_first());
    let options = [
        "log",
        "-z",
        "--encoding=UTF-8",
        "--topo-order",
        "--name-status",
        "--no-renames",
        "--diff-merges=first-parent",
        FORMAT,
        &since,
        "--end-of-options",
    ];
    let args = [&options, tips, &["--"]].concat();
    let mut token = Vec::new();
    let mut fields: Vec<String> = Vec::with_capacity(FIELDS);
    let mut status: Option<Vec<u8>> = None;
    let ended = run_git_while(root, &args, Some(budget.left()?), |printed| {
        for part in printed.split_inclusive(|byte| *byte == 0) {
            token.extend_from_slice(part);
            // The rest of it comes with the next part.
            if token.pop_if(|last| *last == 0).is_none() {
                break;
            }
            if fields.len() < FIELDS {
                fields.push(String::from_utf8_lossy(&token).into_owned());
                if fields.len() == FIELDS {
                    walk.meet(&fields);
                }
            } else if let Some(status) = status.take() {
                walk.touch(&status, &String::from_utf8_lossy(&token));
            } else {
                // A line feed parts the names from the fields. A status is one letter, and what is
                // longer the name of the next commit.
                let word = token.strip_prefix(b"\n").unwrap_or(&token);
                if word.len() == 1 {
                    status = Some(word.to_vec());
                } else if !word.is_empty() {
                    fields.clear();
                    fields.push(String::from_utf8_lossy(word).into_owned());
                }
            }
            token.clear();
        }
        true
    });
    if ended == Ok(true) {
        return Ok(());
    }
    budget.left()?;
    Err(CommitGap::Unreadable)
}

/// What the names after a commit's fields count for.
#[derive(Default)]
struct Commit {
    /// The week of a commit whose parts count.
    own_week: Option<usize>,
    is_on_the_line: bool,
}

struct Walk<'a> {
    calendar: &'a Calendar,
    person: Option<Person>,
    own: Option<OwnCommits>,
    is_shallow: bool,
    standing: Option<Standing>,
    days_known: usize,
    commit: Commit,
}

impl Walk<'_> {
    fn meet(&mut self, fields: &[String]) {
        self.commit = Commit::default();
        let [
            id,
            parents,
            written,
            address,
            name,
            authored,
            committed,
            co_authors,
        ] = fields
        else {
            return;
        };
        let landed_ago = committed
            .parse()
            .map_or(DAYS, |at| self.calendar.days_since(at));
        let mut parents = parents.split(' ').filter(|parent| !parent.is_empty());
        let first_parent = parents.next();
        let is_cut = self.is_shallow && first_parent.is_none();
        if is_cut {
            self.days_known = self.days_known.min(landed_ago);
        }
        if let Some(standing) = &mut self.standing
            && standing.is_next(id)
        {
            standing.reach(landed_ago, first_parent);
            self.commit.is_on_the_line = true;
        }
        // By the mailmap, or as written where the mailmap replaces the very address that is set.
        let is_own = self.person.as_ref().is_some_and(|person| {
            person.has_address(address) || person.has_address(written) || person.has_name(name)
        });
        if !is_own || parents.next().is_some() || !co_authors.split('\u{1f}').any(is_agent) {
            return;
        }
        let made_ago = authored
            .parse()
            .ok()
            .and_then(|at| self.calendar.days_ago(at));
        if let (Some(ago), Some(own)) = (made_ago, &mut self.own)
            && let Some(day) = own.days.get_mut(ago)
        {
            *day += 1;
            // The commit a shallow clone ends at names every file as added.
            self.commit.own_week = (!is_cut).then_some(ago / WEEK_DAYS);
        }
    }

    fn touch(&mut self, status: &[u8], file: &str) {
        if self.commit.is_on_the_line
            && let Some(standing) = &mut self.standing
        {
            standing.undo(status, file);
        }
        if let Some(week) = self.commit.own_week
            && let Some(part) = code_part(file)
            && let Some(parts) = self.own.as_mut().and_then(|own| own.parts.get_mut(week))
            && !parts.contains(part)
        {
            parts.insert(part.to_string());
        }
    }

    fn ended(self) -> History {
        let mut gaps = Vec::new();
        if self.person.is_none() {
            gaps.push(CommitGap::NoPerson);
        }
        if self.days_known < DAYS {
            gaps.push(CommitGap::HistoryCut);
        }
        let weeks = self.standing.map_or_default(Standing::into_weeks);
        let mut standing: Vec<Option<Held>> = weeks.into_iter().map(Some).collect();
        standing.truncate(self.days_known / WEEK_DAYS + 1);
        standing.resize(WEEKS, None);
        History {
            own: self.own,
            standing,
            days_known: self.days_known,
            gaps,
        }
    }
}
