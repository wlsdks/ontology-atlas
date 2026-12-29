//! What one repository's history says of the year, read with one `git log`: the commits its own
//! configured user made with an agent, and what the project held at each week's end.

use std::collections::HashSet;
use std::path::Path;

use atlas_contract::{Budget, Halt, Late};
use confined_files::composed_name;
use git_calls::base_line::base_line;
use git_calls::repo::read_head;
use git_calls::runner::{LocalReadFailure, local_git_read, run_git_while};

use super::calendar::Calendar;
use super::code_part::code_part;
use super::named_agent::{NamedAgent, agent_named};
use super::person::Person;
use super::standing::{Held, Standing};
use super::{CommitGap, DAYS, WEEKS};

/// Git reads a mailmap whole, before the first commit.
const MAILMAP_MOST: u64 = 1024 * 1024;

const FIELDS: usize = 8;

pub(super) struct History {
    /// `None` when Git does not say who the person is.
    pub(super) own: Option<OwnCommits>,
    /// Of each week, the one that holds today first; `None` before the first commit of a branch or
    /// where the history is cut.
    pub(super) standing: Vec<Option<Held>>,
    /// How many of the last days the history on this computer reaches whole.
    pub(super) days_known: usize,
    pub(super) gaps: Vec<CommitGap>,
}

pub(super) struct OwnCommits {
    /// By how many days ago the author made them.
    pub(super) days: Vec<DayCommits>,
    /// The parts of the code they touched, by week.
    pub(super) parts: Vec<HashSet<String>>,
}

#[derive(Clone, Default)]
pub(super) struct DayCommits {
    pub(super) all: u64,
    /// In the order of [`NamedAgent::ALL`]; a commit that names two agents is in both.
    pub(super) by_agent: [u64; NamedAgent::ALL.len()],
}

impl DayCommits {
    fn add(&mut self, named: &[NamedAgent]) {
        self.all += 1;
        for (commits, agent) in self.by_agent.iter_mut().zip(NamedAgent::ALL) {
            *commits += u64::from(named.contains(&agent));
        }
    }
}

impl std::ops::AddAssign<&Self> for DayCommits {
    fn add_assign(&mut self, other: &Self) {
        self.all += other.all;
        for (commits, more) in self.by_agent.iter_mut().zip(other.by_agent) {
            *commits += more;
        }
    }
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
    map: Option<&str>,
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

    let since = format!("--since-as-filter=@{}", calendar.before_the_first());
    // The project's own line, so that another branch checked out changes no count.
    let trunk = match &main {
        Some(main) => {
            let tip = said(&["rev-parse", "--verify", &format!("{main}^{{commit}}")])?;
            Some(tip.ok_or(CommitGap::Unreadable)?.trim().to_string())
        }
        None => head.clone(),
    };
    let standing = match &trunk {
        Some(trunk) => {
            let mut asked = vec!["ls-tree", "-r", "-z", "--name-only", trunk, "--"];
            asked.extend([".claude/", ".agents/"]);
            let composed = map.map(composed_name);
            match map {
                Some("") => asked.truncate(6),
                // Git holds the one or the other, by the computer that added it.
                Some(map) => asked.extend([map].into_iter().chain(composed.as_deref())),
                None => {}
            }
            let files = said(&asked)?.ok_or(CommitGap::Unreadable)?;
            let line = said(&["rev-list", "--first-parent", &since, trunk])?;
            let line = line.ok_or(CommitGap::Unreadable)?;
            let line = line.lines().map(str::to_string).collect();
            let files = files.split('\0');
            Some(Standing::at_head(line, map, files))
        }
        None => None,
    };
    let mut walk = Walk {
        calendar,
        own: person.is_some().then(|| OwnCommits {
            days: vec![DayCommits::default(); DAYS],
            parts: vec![HashSet::new(); WEEKS],
        }),
        person,
        is_shallow,
        standing,
        days_known: calendar.day_count(),
        commit: Commit::default(),
    };
    let tips: Vec<&str> = [&head, &main]
        .into_iter()
        .filter_map(Option::as_deref)
        .collect();
    if !tips.is_empty() {
        read_log(root, &tips, &since, budget, &mut walk)?;
    }
    Ok(walk.ended())
}

/// The fields of [`Commit`], each ended by a NUL, which no message can hold; `-z` ends each name
/// after them with one too. An author is read through the mailmap of the working tree only when that
/// is an ordinary file of at most [`MAILMAP_MOST`]: another would hold Git or fill the memory.
fn format_of(root: &Path) -> String {
    let is_bounded = match std::fs::symlink_metadata(root.join(".mailmap")) {
        Ok(found) => found.is_file() && found.len() <= MAILMAP_MOST,
        Err(error) => error.kind() == std::io::ErrorKind::NotFound,
    };
    let (address, name) = if is_bounded {
        ("%aE", "%aN")
    } else {
        ("%ae", "%an")
    };
    format!(
        "--format=tformat:%H%x00%P%x00%ae%x00{address}%x00{name}%x00%at%x00%ct%x00%(trailers:key=Co-Authored-By,valueonly,unfold,separator=%x1f)"
    )
}

/// Children before parents, so that the first-parent line is met in its order; a merge's names are
/// what it changed on that line. `since` leaves a commit out by its own date and goes on behind it:
/// one made under a wrong clock hides no other.
fn read_log(
    root: &Path,
    tips: &[&str],
    since: &str,
    budget: &Budget,
    walk: &mut Walk<'_>,
) -> Result<(), CommitGap> {
    let format = format_of(root);
    let options = [
        // A first commit without its names would leave what it added standing before it.
        "-c",
        "log.showRoot=true",
        "log",
        "-z",
        "--encoding=UTF-8",
        "--topo-order",
        "--name-status",
        "--no-renames",
        "--diff-merges=first-parent",
        &format,
        since,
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
        let landed_ago = committed.parse().map_or_else(
            |_| self.calendar.day_count(),
            |at| self.calendar.days_since(at),
        );
        let mut parents = parents.split(' ').filter(|parent| !parent.is_empty());
        let first_parent = parents.next();
        let is_cut = self.is_shallow && first_parent.is_none();
        if is_cut {
            self.days_known = self.days_known.min(landed_ago);
        }
        if let Some(standing) = &mut self.standing
            && standing.has_on_its_line(id)
        {
            standing.reach(self.calendar.week_of(landed_ago));
            self.commit.is_on_the_line = true;
        }
        // By the mailmap, or as written where the mailmap replaces the very address that is set.
        let is_own = self.person.as_ref().is_some_and(|person| {
            person.has_address(address) || person.has_address(written) || person.has_name(name)
        });
        if !is_own || parents.next().is_some() {
            return;
        }
        let named: Vec<NamedAgent> = co_authors.split('\u{1f}').filter_map(agent_named).collect();
        if named.is_empty() {
            return;
        }
        let made_ago = authored
            .parse()
            .ok()
            .and_then(|at| self.calendar.days_ago(at));
        if let (Some(ago), Some(own)) = (made_ago, &mut self.own)
            && let Some(day) = own.days.get_mut(ago)
        {
            day.add(&named);
            // The commit a shallow clone ends at names every file as added.
            self.commit.own_week = (!is_cut).then_some(self.calendar.week_of(ago));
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
        // A cut on the first of the days leaves out none of the others.
        if self.days_known + 1 < self.calendar.day_count() {
            gaps.push(CommitGap::HistoryCut);
        }
        let weeks = self.standing.map_or_default(Standing::into_weeks);
        let mut standing: Vec<Option<Held>> = weeks.into_iter().map(Some).collect();
        standing.truncate(self.calendar.week_of(self.days_known) + 1);
        standing.resize(WEEKS, None);
        History {
            own: self.own,
            standing,
            days_known: self.days_known,
            gaps,
        }
    }
}
