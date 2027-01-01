//! What is there now: which branch is `main`, where it is checked out, what origin's has more, and the
//! facts the rules judge. It reads this computer alone and changes nothing.

use std::path::{Path, PathBuf};

use atlas_contract::Moment;
use confined_files::{
    epoch_milliseconds, folded_name, real_path, repository_folder, segments_below,
};
use git_calls::base_line::base_line;
use git_calls::repo::{find_repo_root, get_remote_url};
use git_calls::runner::{
    LocalReadFailure, filtered_files, is_refused_by_settings, lone_local_git_read,
    merge_starts_named_signer, refuse_setting_changed_on_the_way, replaces_a_filter, run_git,
    run_git_with_input,
};
use git_calls::worktree_places::{checkout_dir, modified};
use git_review::arriving::{ArrivesBy, Arriving};
use git_review::repository_files::{ChangedFile, Listing};
use hardened_git::{Filtered, OperationInProgress, branches_held, head_moves, worktree_listing};
use shown_changes::unseen_edits::{marked_names, unseen_among};

use crate::rules::{AgentThere, Facts, GitLock, InWay, waits_for};

/// What Claude Code does in a folder, where it is in the middle of something there.
pub type AgentIn = dyn Fn(&Path) -> Option<AgentThere> + Send + Sync;

const FORMER_HEAD: &str = "ORIG_HEAD";

/// A folder or a file as a person and the page read it. On Windows Git writes `D:/work`, and what comes from
/// a granted folder may begin with `\\?\`: both are `D:\work` here.
pub(crate) fn as_shown(path: &Path) -> String {
    let shown = real_path(path).unwrap_or_else(|_| path.components().collect());
    shown.to_string_lossy().into_owned()
}

pub(crate) enum Found {
    NoOrigin,
    /// `branch` is origin's default one where it is known.
    Lacks {
        origin_url: String,
        branch: Option<String>,
        what: Lack,
    },
    Main(Main),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Lack {
    /// There is no local branch of the name, or it is another name of some other branch.
    Local,
    /// It follows another branch or none.
    Following,
    /// It follows origin's, of which nothing is here.
    Origins,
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
    /// The worktree is on `branch`, which this disk takes for `main`.
    OtherCase {
        folder: PathBuf,
        branch: String,
    },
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
        return Ok(Found::Lacks {
            origin_url,
            branch: None,
            what: Lack::Local,
        });
    };
    let named = [
        format!("refs/heads/{branch}"),
        format!("refs/remotes/origin/{branch}"),
    ];
    let format = "--format=%(refname) %(objectname) %(upstream) %(symref)";
    let refs = printed(top, &["for-each-ref", format, &named[0], &named[1]])?;
    let of = |name: &str| {
        refs.lines().find_map(|line| {
            let mut words = line.split(' ');
            (words.next() == Some(name)).then(|| {
                let mut word = || words.next().unwrap_or_default().to_string();
                (word(), word(), word())
            })
        })
    };
    let common = repository_folder(top);
    let mut is_alias = named.iter().any(|name| leads_elsewhere(&common, name));
    // Moving an alias would move the branch it stands for, under the files of whoever has that one open.
    let local = of(&named[0]).filter(|(_, _, stands_for)| stands_for.is_empty());
    let origins = of(&named[1]);
    // One that stands for a branch without a commit is not listed.
    is_alias |= match &origins {
        Some((_, _, stands_for)) => !stands_for.is_empty(),
        None => stands_for_another(top, &named[1])?,
    };
    let found = match (local, origins) {
        (None, _) => Err(Lack::Local),
        // A fetch into it would write a branch of the person's, with no rule asked.
        _ if is_alias => Err(Lack::Following),
        (Some((_, follows, _)), _) if follows != named[1] => Err(Lack::Following),
        (Some(_), None) => Err(Lack::Origins),
        (Some((commit, ..)), Some((origins, ..))) => Ok((commit, origins)),
    };
    let (commit, origins) = match found {
        Ok(found) => found,
        Err(what) => {
            return Ok(Found::Lacks {
                origin_url,
                branch: Some(branch),
                what,
            });
        }
    };
    let place = place_of(top, &branch)?;
    Ok(Found::Main(Main {
        origin_url,
        branch,
        commit,
        origins,
        place,
    }))
}

/// Whether what is written to the ref `name` lands on another one.
pub(crate) fn is_written_elsewhere(top: &Path, name: &str) -> Result<bool, String> {
    Ok(leads_elsewhere(&repository_folder(top), name) || stands_for_another(top, name)?)
}

fn stands_for_another(top: &Path, name: &str) -> Result<bool, String> {
    says_yes(top, &["symbolic-ref", "-q", name])
}

/// The answer to a question of yes or no, by Git's exit code alone: it may warn of a setting beside either.
pub(crate) fn says_yes(top: &Path, args: &[&str]) -> Result<bool, String> {
    let out = run_git_with_input(top, args, b"")?;
    match out.code {
        Some(0) => Ok(true),
        Some(1) => Ok(false),
        _ => Err(format!(
            "git {}: {}",
            args.join(" "),
            out.stderr_text().trim()
        )),
    }
}

/// Whether a folder on the way to the file of the ref `name` is a link: Git replaces a file that is one,
/// and follows a folder.
fn leads_elsewhere(common: &Path, name: &str) -> bool {
    let file = common.join(name);
    let mut folders = file.ancestors().skip(1).take_while(|it| *it != common);
    folders.any(Path::is_symlink)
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

/// Whether `on` is `branch` to Git, which keeps a branch in a file of its name: `git checkout Main` puts a
/// folder on `main` where the disk takes both names for one, and says `Main` ever after.
fn is_the_branch(top: &Path, on: &str, branch: &str) -> bool {
    if on == branch {
        return true;
    }
    let common = repository_folder(top);
    let [one, other] = [on, branch].map(|name| common.join("refs/heads").join(name));
    if one.is_file() || other.is_file() {
        return is_same(&one, &other);
    }
    // Both names lead to no file: Git packed the branch, or keeps no such files at all.
    if common.join("reftable").exists() {
        return false;
    }
    let folded = |name| folded_name(name).replace('ß', "ss");
    let differs_in_case_alone = on.to_lowercase() == branch.to_lowercase();
    folded(on) == folded(branch)
        && (!differs_in_case_alone || is_same(&common.join("HEAD"), &common.join("head")))
}

fn place_of(top: &Path, branch: &str) -> Result<Place, String> {
    let has_it = |(folder, on): (PathBuf, Option<String>)| {
        let on = on.filter(|on| is_the_branch(top, on, branch))?;
        Some((folder, on))
    };
    let mut found: Vec<_> = worktrees(top)?.into_iter().filter_map(has_it).collect();
    let Some((folder, on)) = found.pop() else {
        return Ok(Place::Nowhere);
    };
    if !found.is_empty() {
        let others = found.into_iter().map(|(folder, _)| folder);
        return Ok(Place::Several(others.chain([folder]).collect()));
    }
    // A record can name a folder that another repository stands in by now, and settings can have Git write
    // its files elsewhere.
    let is_its_own = folder.is_dir()
        && repository_folder(&folder) == repository_folder(top)
        && find_repo_root(&folder)?.is_some_and(|written| is_same(&written, &folder));
    Ok(if !is_its_own {
        Place::Gone(folder)
    } else if on == branch {
        Place::In(folder)
    } else {
        Place::OtherCase { folder, branch: on }
    })
}

pub(crate) fn is_same(one: &Path, other: &Path) -> bool {
    one == other
        || matches!((real_path(one), real_path(other)), (Ok(one), Ok(other)) if one == other)
}

/// What stands against a move of `main` at `now`. It stops at the first rule that holds.
pub(crate) fn look(
    top: &Path,
    main: Main,
    now: Moment,
    agent_in: &AgentIn,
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
        facts.lock = lock_on(&repository_folder(top), None, &seen.main.branch);
        if seen.main.place == Place::Nowhere {
            facts.names_a_program = !is_the_repository_itself(top);
        }
        return Ok(seen);
    };
    let lock = lock_on(
        &repository_folder(top),
        checkout_dir(folder).as_deref(),
        &seen.main.branch,
    );
    facts.lock = lock.clone().filter(|lock| lock.was_left(now));
    let to = &seen.main.origins;
    let is_clear = |facts: &Facts| waits_for(facts, now).is_none();
    if is_clear(facts) {
        facts.files = u32::try_from(changed_files(folder)?.len()).unwrap_or(u32::MAX);
    }
    if is_clear(facts) {
        facts.in_way = former_head_elsewhere(folder)?;
    }
    if is_clear(facts) {
        facts.in_way = in_way(folder, &seen.main.commit, to)?;
    }
    if is_clear(facts) {
        facts.agent = agent_in(folder);
    }
    if is_clear(facts) {
        facts.moved_at = moved_at(folder)?;
        facts.lock = lock;
    }
    if is_clear(facts) {
        facts.names_a_program = can_change_settings(folder)? || merge_starts_named_signer(folder)?;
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
        if main.place == Place::In(folder)
            || held.iter().any(|on| is_the_branch(top, on, &main.branch))
        {
            return Ok(act);
        }
    }
    Ok(None)
}

/// As `git status` names them, with the edits Git was told not to look for. A submodule that only stands on
/// another commit holds nothing unsaved: a move leaves it so, and no stash or commit is due for it.
pub(crate) fn changed_files(folder: &Path) -> Result<Vec<ChangedFile>, String> {
    let names = marked_names(folder, ".")?;
    let unseen = unseen_among(folder, ".", &names)?;
    let mut files = Listing::read_beside(folder, &names, &unseen)?.files;
    files.retain(|file| !file.only_stands_on_another_commit());
    Ok(files)
}

/// A merge notes where the branch stood in `ORIG_HEAD`. Where that stands for a branch, the note is written
/// over that one.
fn former_head_elsewhere(folder: &Path) -> Result<Option<InWay>, String> {
    if !stands_for_another(folder, FORMER_HEAD)? {
        return Ok(None);
    }
    let file = checkout_dir(folder).unwrap_or_default().join(FORMER_HEAD);
    // Below the folder as Git names the other files in the way.
    let below = segments_below(folder, &file).map(|parts| parts.join("/"));
    Ok(Some(InWay::File(below.unwrap_or_else(|| as_shown(&file)))))
}

/// What a move to `commit` would write over that no commit holds, by the look a switch of branches has:
/// Pull lets an ignored file go that holds the very text that comes, and nobody is there to ask here.
fn in_way(folder: &Path, from: &str, commit: &str) -> Result<Option<InWay>, String> {
    // A filter such as Git LFS may load what the commit says from where the commit says.
    if !filtered_files(folder, &[], Filtered::MovedByAny(from, commit))?.is_empty() {
        return Ok(Some(InWay::NotForeseen));
    }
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

/// The first file that would keep the move out: of the folder's own Git folder, or of the branch.
fn lock_on(common: &Path, git_dir: Option<&Path>, branch: &str) -> Option<GitLock> {
    let of_the_folder = ["index.lock", "HEAD.lock"].map(|name| Some(git_dir?.join(name)));
    let of_the_branch = common.join(format!("refs/heads/{branch}.lock"));
    let mut files = of_the_folder.into_iter().flatten().chain([of_the_branch]);
    files.find_map(|file| lock_at(&file))
}

pub(crate) fn lock_at(file: &Path) -> Option<GitLock> {
    let made_at = epoch_milliseconds(modified(file)?).div_euclid(1_000);
    Some(GitLock {
        file: as_shown(file),
        made_at,
    })
}

/// Whether what comes could name a program that Git starts after it wrote the files, as a pull asks.
fn can_change_settings(folder: &Path) -> Result<bool, String> {
    match refuse_setting_changed_on_the_way(folder) {
        Ok(()) => Ok(false),
        Err(error) if is_a_refusal(&error) => Ok(true),
        Err(error) => Err(error),
    }
}

/// Whether `.` leads a fetch to this very repository: its settings can give the name another address, or a
/// program to reach it with.
fn is_the_repository_itself(top: &Path) -> bool {
    let says = |args: &[&str]| run_git(top, args).map(|out| out.stdout);
    let named = says(&["config", "--get-regexp", r"^remote\.\.\."]);
    let address = says(&["ls-remote", "--get-url", "."]);
    named.is_ok_and(|named| named.is_empty()) && address.is_ok_and(|url| url.trim_end() == ".")
}

/// The repository's own settings keep the run from starting.
pub(crate) fn is_a_refusal(error: &str) -> bool {
    let code = error.split(':').next().unwrap_or_default();
    [
        "network-local-command-config",
        "git-key-gone",
        "git-key-open",
    ]
    .contains(&code)
        || is_refused_by_settings(error)
}
