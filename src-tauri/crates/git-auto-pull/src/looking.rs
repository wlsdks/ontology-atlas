//! What is there now: which branch is `main`, where it is checked out, what origin's has more, and the
//! facts the rules judge. It reads this computer alone and changes nothing.

use std::path::{Path, PathBuf};

use atlas_contract::Moment;
use confined_files::repository_folder;
use git_calls::base_line::base_line;
use git_calls::repo::get_remote_url;
use git_calls::runner::{
    LocalReadFailure, filtered_files, lone_local_git_read, replaces_a_filter, run_git,
};
use git_calls::worktree_places::checkout_dir;
use git_review::arriving::{ArrivesBy, Arriving};
use git_review::repository_files::Listing;
use hardened_git::{Filtered, OperationInProgress, branches_held, head_moves, worktree_listing};
use shown_changes::unseen_edits::{marked_names, unseen_among};

use crate::rules::{Facts, InWay, waits_for};

/// Whether Claude Code works in a folder or waits for an answer there.
pub type HasAgent = dyn Fn(&Path) -> bool + Send + Sync;

pub(crate) enum Found {
    NoOrigin,
    NoBranch { branch: Option<String> },
    Main(Main),
}

/// The default branch, which follows origin's of its name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Main {
    pub(crate) origin_url: String,
    pub(crate) branch: String,
    pub(crate) commit: String,
    /// Where origin's was as it was last fetched.
    pub(crate) origins: String,
    pub(crate) place: Place,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Place {
    /// The worktree that has it checked out.
    In(PathBuf),
    Nowhere,
    Several(Vec<PathBuf>),
    Gone(PathBuf),
}

/// What a move rests on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Seen {
    pub(crate) main: Main,
    /// Commits of origin's that `main` lacks.
    pub(crate) behind: u32,
    pub(crate) facts: Facts,
}

pub(crate) fn find_main(top: &Path) -> Result<Found, String> {
    let Some(origin_url) = get_remote_url(top, "origin")? else {
        return Ok(Found::NoOrigin);
    };
    let read = |args: &[&str]| {
        let out = run_git(top, args).ok().filter(|out| out.success);
        out.map(|out| out.stdout)
    };
    let Some(branch) = base_line(&read).map(|line| line.branch) else {
        return Ok(Found::NoBranch { branch: None });
    };
    let named = [
        format!("refs/heads/{branch}"),
        format!("refs/remotes/origin/{branch}"),
    ];
    let format = "--format=%(refname) %(objectname) %(upstream)";
    let refs = printed(top, &["for-each-ref", format, &named[0], &named[1]])?;
    let of = |name: &str| {
        refs.lines().find_map(|line| {
            let mut words = line.split(' ');
            (words.next() == Some(name)).then(|| {
                let commit = words.next().unwrap_or_default().to_string();
                (commit, words.next().unwrap_or_default().to_string())
            })
        })
    };
    let (Some((commit, follows)), Some((origins, _))) = (of(&named[0]), of(&named[1])) else {
        return Ok(Found::NoBranch {
            branch: Some(branch),
        });
    };
    if follows != named[1] {
        return Ok(Found::NoBranch {
            branch: Some(branch),
        });
    }
    let place = place_of(top, &branch)?;
    Ok(Found::Main(Main {
        origin_url,
        branch,
        commit,
        origins,
        place,
    }))
}

fn printed(top: &Path, args: &[&str]) -> Result<String, String> {
    let out = run_git(top, args)?;
    if out.success {
        Ok(out.stdout)
    } else {
        Err(format!("git {}: {}", args.join(" "), out.stderr.trim()))
    }
}

/// Each worktree of the repository, with the branch it is on.
fn worktrees(top: &Path) -> Result<Vec<(PathBuf, Option<String>)>, String> {
    let ask = |args: &[&str]| lone_local_git_read(top, args);
    let listing = worktree_listing(ask, LocalReadFailure::is_refusal)
        .map_err(|_| "the worktrees were not listed".to_string())?;
    let read = listing.split("\0\0").filter_map(|worktree| {
        let mut lines = worktree.split('\0').filter(|line| !line.is_empty());
        let folder = lines.next()?.strip_prefix("worktree ")?;
        let branch = lines.find_map(|line| line.strip_prefix("branch refs/heads/"));
        Some((folder.into(), branch.map(String::from)))
    });
    Ok(read.collect())
}

fn place_of(top: &Path, branch: &str) -> Result<Place, String> {
    let has_it =
        |(folder, on): (PathBuf, Option<String>)| (on.as_deref() == Some(branch)).then_some(folder);
    let mut folders: Vec<_> = worktrees(top)?.into_iter().filter_map(has_it).collect();
    let Some(folder) = folders.pop() else {
        return Ok(Place::Nowhere);
    };
    if !folders.is_empty() {
        folders.push(folder);
        return Ok(Place::Several(folders));
    }
    // A record can name a folder that another repository stands in by now.
    let is_its_own = folder.is_dir() && repository_folder(&folder) == repository_folder(top);
    Ok(if is_its_own {
        Place::In(folder)
    } else {
        Place::Gone(folder)
    })
}

/// What stands against a move of `main` at `now`. It stops at the first rule that holds.
pub(crate) fn look(
    top: &Path,
    main: Main,
    now: Moment,
    has_agent: &HasAgent,
) -> Result<Seen, String> {
    let range = format!("{}...{}", main.commit, main.origins);
    let counts = printed(top, &["rev-list", "--left-right", "--count", &range])?;
    let counts = counts.trim().split_once('\t');
    let counts = counts.and_then(|(own, theirs)| Some((own.parse().ok()?, theirs.parse().ok()?)));
    let (unsent, behind): (u32, u32) = counts.ok_or("git rev-list counted nothing")?;
    let mut seen = Seen {
        main,
        behind,
        facts: Facts::default(),
    };
    if behind == 0 {
        return Ok(seen);
    }
    let facts = &mut seen.facts;
    facts.unfinished = unfinished(top, &seen.main)?.map(Into::into);
    facts.unsent = unsent;
    let Place::In(folder) = &seen.main.place else {
        return Ok(seen);
    };
    let to = &seen.main.origins;
    let is_clear = |facts: &Facts| waits_for(facts, now).is_none();
    if is_clear(facts) {
        facts.files = changed_files(folder)?;
    }
    if is_clear(facts) {
        facts.in_way = in_way(folder, to)?;
    }
    if is_clear(facts) {
        facts.has_agent = has_agent(folder);
    }
    if is_clear(facts) {
        facts.moved_at = moved_at(folder)?;
        facts.is_index_locked = is_index_locked(folder);
    }
    Ok(seen)
}

/// What is unfinished in the folder of `main`, or in whichever worktree gives `main` back when it ends.
fn unfinished(top: &Path, main: &Main) -> Result<Option<OperationInProgress>, String> {
    for (folder, _) in worktrees(top)? {
        let Some(git_dir) = checkout_dir(&folder) else {
            continue;
        };
        let act = OperationInProgress::in_git_dir(&git_dir);
        if act.is_none() {
            continue;
        }
        let held = branches_held(&git_dir).map_err(|error| error.to_string())?;
        if main.place == Place::In(folder) || held.contains(&main.branch) {
            return Ok(act);
        }
    }
    Ok(None)
}

/// As `git status` names them, with the edits Git was told not to look for.
fn changed_files(folder: &Path) -> Result<u32, String> {
    let names = marked_names(folder, ".")?;
    let unseen = unseen_among(folder, ".", &names)?;
    let listing = Listing::read_beside(folder, &names, &unseen)?;
    Ok(u32::try_from(listing.files.len()).unwrap_or(u32::MAX))
}

/// What a move to `commit` would write over that no commit holds, by the look a switch of branches has:
/// Pull lets an ignored file go that holds the very text that comes, and nobody is there to ask here.
fn in_way(folder: &Path, commit: &str) -> Result<Option<InWay>, String> {
    if replaces_a_filter(folder)?
        && !filtered_files(folder, &[], Filtered::CheckedOut(commit))?.is_empty()
    {
        return Ok(Some(InWay::NotForeseen));
    }
    let arriving = Arriving::between(folder, "HEAD", commit, ArrivesBy::Switch)?;
    let mut standing = arriving.standing(folder)?;
    standing.extend(arriving.over_changes(folder)?);
    if let Some(file) = standing.into_iter().next() {
        return Ok(Some(InWay::File(file)));
    }
    // A clone without all its content: Git would ask origin on the way.
    let is_whole = arriving.not_here(folder)?.is_empty();
    Ok((!is_whole).then_some(InWay::NotForeseen))
}

fn moved_at(folder: &Path) -> Result<Option<i64>, String> {
    let moves = head_moves("HEAD", |args| {
        let out = run_git(folder, args)?;
        Ok::<_, String>(out.success.then(|| out.stdout.into_bytes()))
    })?;
    Ok(moves.first().map(|newest| newest.at))
}

fn is_index_locked(folder: &Path) -> bool {
    let lock = checkout_dir(folder).map(|git_dir| git_dir.join("index.lock"));
    lock.is_some_and(|lock| std::fs::symlink_metadata(lock).is_ok())
}
