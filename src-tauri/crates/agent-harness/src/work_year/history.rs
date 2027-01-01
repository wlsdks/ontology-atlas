//! What one repository's history says of the year, read with `git log`: the commits its own
//! configured user made with an agent, and what the project held at each week's end.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::Instant;

use atlas_contract::{Budget, Halt, Late};
use confined_files::composed_name;
use git_calls::base_line::base_line;
use git_calls::repo::read_head;
use git_calls::runner::{LocalReadFailure, local_git_read, run_git_while, run_git_with_input};
use hardened_git::{each_at_once, ending_by, exact_second};

use super::calendar::Calendar;
use super::code_part::code_part;
use super::named_agent::{NamedAgent, agent_named};
use super::person::Person;
use super::standing::{Held, Standing};
use super::{CommitGap, DAYS, WEEKS};

/// Git reads a mailmap whole, before the first commit.
const MAILMAP_MOST: u64 = 1024 * 1024;

const FIELDS: usize = 8;
/// Commits one `git log` prints the names of: more hold a core longer, fewer start more programs.
const COMMITS_A_LOG: usize = 2_000;
/// A busy Mac keeps cores for the agents.
const LOGS_AT_ONCE: usize = 6;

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

/// Hears the person's days as the log is read, and whether that was all of it.
pub(super) type TellDays<'a> = dyn Fn(&[DayCommits], bool) + 'a;

/// `map` is the open folder from `root`, if it lies in it. O(changed names of the year); of the
/// names, only those of the parts, the concepts and the agent guides are held.
pub(super) fn history(
    root: &Path,
    map: Option<&str>,
    calendar: &Calendar,
    budget: &Budget,
    tell: &TellDays<'_>,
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

    let since = format!(
        "--since-as-filter={}",
        exact_second(calendar.before_the_first())
    );
    // The project's own line, so that another branch checked out changes no count.
    let trunk = match &main {
        Some(main) => {
            let tip = said(&["rev-parse", "--verify", &format!("{main}^{{commit}}")])?;
            Some(tip.ok_or(CommitGap::Unreadable)?.trim().to_string())
        }
        None => head.clone(),
    };
    let composed = map.map(composed_name);
    let folders: Vec<&str> = match map {
        // Every folder, the two of the agents too.
        Some("") => Vec::new(),
        // Git holds the one or the other, by the computer that added it.
        Some(map) => [".claude/", ".agents/", map]
            .into_iter()
            .chain(composed.as_deref())
            .collect(),
        None => vec![".claude/", ".agents/"],
    };
    let standing = match &trunk {
        Some(trunk) => {
            let mut asked = vec!["ls-tree", "-r", "-z", "--name-only", trunk, "--"];
            asked.extend(&folders);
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
        line: Vec::new(),
        own_commits: Vec::new(),
    };
    let tips: Vec<&str> = [&head, &main]
        .into_iter()
        .filter_map(Option::as_deref)
        .collect();
    if !tips.is_empty() {
        read_log(root, &tips, &since, budget, &mut walk, tell)?;
        walk.tell_days(tell, false);
        walk.read_names(root, &folders, budget)?;
        // Not sooner: without the names the whole history is left out, its days too.
        walk.tell_days(tell, true);
    }
    Ok(walk.ended())
}

/// The fields [`Walk::meet`] takes, each ended by a NUL, which no message can hold. An author is read through the mailmap of the working tree only when that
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

/// Children before parents, so that the first-parent line is met in its order. `since` leaves a commit
/// out by its own date and goes on behind it: one made under a wrong clock hides no other.
fn read_log(
    root: &Path,
    tips: &[&str],
    since: &str,
    budget: &Budget,
    walk: &mut Walk<'_>,
    tell: &TellDays<'_>,
) -> Result<(), CommitGap> {
    let format = format_of(root);
    let options = [
        "log",
        "-z",
        "--encoding=UTF-8",
        "--topo-order",
        &format,
        since,
        "--end-of-options",
    ];
    let args = [&options, tips, &["--"]].concat();
    let mut token = Vec::new();
    let mut fields: Vec<String> = Vec::with_capacity(FIELDS);
    let ended = run_git_while(root, &args, Some(budget.left()?), |printed| {
        for part in printed.split_inclusive(|byte| *byte == 0) {
            token.extend_from_slice(part);
            // The rest of it comes with the next part.
            if token.pop_if(|last| *last == 0).is_none() {
                break;
            }
            fields.push(String::from_utf8_lossy(&token).into_owned());
            token.clear();
            if fields.len() == FIELDS {
                walk.meet(&fields);
                fields.clear();
            }
        }
        walk.tell_days(tell, false);
        true
    });
    if ended == Ok(true) {
        return Ok(());
    }
    budget.left()?;
    Err(CommitGap::Unreadable)
}

/// Gives `take` each name that `commits` changed, with the commit and its status, in the order the
/// commits are given; a merge's names are what it changed on its first parent's line. With `folders`,
/// the names in those alone. Comparing the trees of a commit is nearly all that a history costs, so
/// only commits whose names count are asked. `None` when Git did not print them all.
fn names_of<'a>(
    root: &Path,
    commits: impl Iterator<Item = &'a str>,
    options: &[&str],
    folders: &[&'a str],
    mut take: impl FnMut(&str, &[u8], &str),
) -> Option<()> {
    let args = [
        &[
            // A first commit without its names would leave what it added standing before it.
            "-c",
            "log.showRoot=true",
            "log",
            "--stdin",
            "--no-walk=unsorted",
            "-z",
            "--format=tformat:%H",
            "--name-status",
            "--no-renames",
            "--diff-merges=first-parent",
        ],
        options,
    ]
    .concat();
    let mut asked = String::new();
    let paths = (!folders.is_empty()).then_some("--");
    for line in commits.chain(paths).chain(folders.iter().copied()) {
        asked.push_str(line);
        asked.push('\n');
    }
    let printed = run_git_with_input(root, &args, asked.as_bytes()).ok()?;
    if !printed.success() {
        return None;
    }
    let mut commit = String::new();
    let mut status: Option<&[u8]> = None;
    for token in printed.stdout.split(|byte| *byte == 0) {
        if let Some(status) = status.take() {
            take(&commit, status, &String::from_utf8_lossy(token));
            continue;
        }
        // A line feed parts the names from their commit. A status is one letter, and what is longer
        // the next commit.
        let word = token.strip_prefix(b"\n").unwrap_or(token);
        if word.len() == 1 {
            status = Some(word);
        } else if !word.is_empty() {
            commit = String::from_utf8_lossy(word).into_owned();
        }
    }
    Some(())
}

/// The parts of the code that `commits` touched, each with the week its commit counts for.
fn parts_of(root: &Path, commits: &[(String, usize)]) -> Option<HashSet<(usize, String)>> {
    let weeks: HashMap<&str, usize> = commits
        .iter()
        .map(|(commit, week)| (commit.as_str(), *week))
        .collect();
    let mut parts: HashSet<(usize, String)> = HashSet::new();
    let ids = commits.iter().map(|(commit, _)| commit.as_str());
    names_of(root, ids, &[], &[], |commit, _, file| {
        if let (Some(part), Some(week)) = (code_part(file), weeks.get(commit)) {
            parts.insert((*week, part.to_string()));
        }
    })?;
    Some(parts)
}

type Changes = HashMap<String, Vec<(Vec<u8>, String)>>;

/// The files that `commits` added or took away in `folders`, by commit, each with its status.
fn came_and_went(root: &Path, commits: &[(String, usize)], folders: &[&str]) -> Option<Changes> {
    let mut changes = Changes::new();
    let ids = commits.iter().map(|(commit, _)| commit.as_str());
    names_of(
        root,
        ids,
        &["--diff-filter=AD"],
        folders,
        |commit, status, file| {
            let of_commit = changes.entry(commit.to_string()).or_default();
            of_commit.push((status.to_vec(), file.to_string()));
        },
    )?;
    Some(changes)
}

struct Walk<'a> {
    calendar: &'a Calendar,
    person: Option<Person>,
    own: Option<OwnCommits>,
    is_shallow: bool,
    standing: Option<Standing>,
    days_known: usize,
    /// The commits of the first-parent line in its order, each with the week it landed in.
    line: Vec<(String, usize)>,
    /// The person's own whose parts count, each with the week it was made in.
    own_commits: Vec<(String, usize)>,
}

impl Walk<'_> {
    fn tell_days(&self, tell: &TellDays<'_>, is_log_read: bool) {
        if let Some(own) = &self.own {
            tell(&own.days, is_log_read);
        }
    }

    fn meet(&mut self, fields: &[String]) {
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
        let standing = self.standing.as_ref();
        if standing.is_some_and(|standing| standing.has_on_its_line(id)) {
            let landed = self.calendar.week_of(landed_ago);
            self.line.push((id.clone(), landed));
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
            if !is_cut {
                let made = self.calendar.week_of(ago);
                self.own_commits.push((id.clone(), made));
            }
        }
    }

    /// Counts what the commits that were met changed. `folders` are those `standing` counts files in,
    /// none for the whole repository.
    fn read_names(
        &mut self,
        root: &Path,
        folders: &[&str],
        budget: &Budget,
    ) -> Result<(), CommitGap> {
        let ends = Instant::now() + budget.left()?;
        let own: Vec<_> = self.own_commits.chunks(COMMITS_A_LOG).collect();
        let line: Vec<_> = self.line.chunks(COMMITS_A_LOG).collect();
        let read = ending_by(Some(ends), || {
            let own = each_at_once(LOGS_AT_ONCE, &own, |page| parts_of(root, page));
            let line = each_at_once(LOGS_AT_ONCE, &line, |page| {
                came_and_went(root, page, folders)
            });
            let own: Option<Vec<_>> = own.into_iter().collect();
            let line: Option<Vec<_>> = line.into_iter().collect();
            own.zip(line)
        });
        let Some((parts, changes)) = read else {
            budget.left()?;
            return Err(CommitGap::Unreadable);
        };
        for (week, part) in parts.into_iter().flatten() {
            let weeks = self.own.as_mut().map(|own| &mut own.parts);
            if let Some(parts) = weeks.and_then(|weeks| weeks.get_mut(week)) {
                parts.insert(part);
            }
        }
        let changes: Changes = changes.into_iter().flatten().collect();
        if let Some(standing) = &mut self.standing {
            for (commit, landed) in &self.line {
                standing.reach(*landed);
                for (status, file) in changes.get(commit).into_iter().flatten() {
                    standing.undo(status, file);
                }
            }
        }
        Ok(())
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
