//! What Git tells of a repository for its tree: where its refs stand, all in one question, and its
//! history as far as that is needed.

use std::collections::HashMap;
use std::time::Duration;

use super::graph::{Graph, Name};
use super::reading::{History, Read, Tips, Walked};
use crate::base_line::{BaseLine, base_line};
use crate::repo::{checked_out_ref, read_head};
use crate::repository_refs::{Asked, excluding};
use crate::runner::{run_git_while, run_git_with_input};
use atlas_contract::coded_error::coded;

/// What the tree can do without when a history is long and its branches old; Git reads some 300,000
/// commits in it.
const WALK_LIMIT: Duration = Duration::from_secs(3);

/// Tags too, since a commit's title comes with them. `origin/HEAD` stands with the hash of the branch it
/// names.
const REFS: [&str; 7] = [
    "for-each-ref",
    "--format=%(objectname) %(refname) %(upstream) %(symref) %(HEAD)",
    "refs/heads",
    "refs/tags",
    "refs/remotes/origin/HEAD",
    "refs/remotes/origin/main",
    "refs/remotes/origin/master",
];

/// Where the refs stand, and `HEAD`.
#[derive(Default)]
pub(super) struct Refs {
    /// As Git printed it: the same text says that nothing moved.
    pub(super) printed: String,
    /// By full name.
    commits: HashMap<String, Name>,
    upstreams: HashMap<String, String>,
    /// The full name of the branch that `origin/HEAD` names.
    remote_default: Option<String>,
    pub(super) checked_out: Option<String>,
    head: Option<Name>,
}

impl Refs {
    /// `git` may stand in any folder of the repository.
    pub(super) fn read(git: &Asked<'_>) -> Result<Self, String> {
        let mut printed = git.printed(&REFS)?;
        if !printed.lines().any(|row| row.ends_with(" *")) {
            // Detached, or before its first commit.
            let branch = checked_out_ref(git.repo_root)?;
            let head = read_head(git.repo_root)?;
            printed.push_str(&format!(
                "HEAD {} {}\n",
                head.unwrap_or_default(),
                branch.unwrap_or_default()
            ));
        }
        Ok(Self::of(printed))
    }

    fn of(printed: String) -> Self {
        let mut refs = Self::default();
        for row in printed.lines() {
            let mut words = row.split(' ');
            let mut word = || words.next().unwrap_or_default();
            let (hash, name, upstream, symref) = (word(), word(), word(), word());
            let is_checked_out = word() == "*";
            if hash == "HEAD" {
                refs.head = Name::read(name);
                refs.checked_out = upstream.strip_prefix("refs/heads/").map(str::to_string);
                continue;
            }
            let Some(commit) = Name::read(hash).filter(|_| !name.starts_with("refs/tags/")) else {
                continue;
            };
            if is_checked_out {
                refs.head = Some(commit);
                refs.checked_out = name.strip_prefix("refs/heads/").map(str::to_string);
            }
            if name == "refs/remotes/origin/HEAD" {
                refs.remote_default = Some(symref.to_string());
                refs.commits.insert(symref.to_string(), commit);
                continue;
            }
            refs.upstreams
                .insert(name.to_string(), upstream.to_string());
            refs.commits.insert(name.to_string(), commit);
        }
        refs.printed = printed;
        refs
    }

    fn without(mut self, broken: &[String]) -> Self {
        for name in broken {
            let commit = self.commits.remove(name);
            if self.head.is_some() && self.head == commit {
                self.head = None;
            }
        }
        self
    }

    /// The default branch as every other read of it tells, with no Git but for `is_held`: whether the
    /// second commit is or holds the first.
    pub(super) fn default_branch(&self, is_held: &dyn Fn(Name, Name) -> bool) -> Option<BaseLine> {
        let commit = |name: &str| self.commits.get(name).copied();
        base_line(&|args: &[&str]| match args {
            ["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"] => self.remote_default.clone(),
            ["rev-parse", "--verify", "--quiet", name] => commit(name).map(|it| it.to_string()),
            ["rev-parse", "--symbolic-full-name", of] => {
                let branch = of.strip_suffix("@{upstream}")?;
                self.upstreams.get(&format!("refs/heads/{branch}")).cloned()
            }
            ["merge-base", "--is-ancestor", older, newer] => {
                is_held(commit(older)?, commit(newer)?).then(String::new)
            }
            _ => None,
        })
    }

    fn tips(&self, default: Option<&BaseLine>) -> Tips {
        let commit = |name: &str| self.commits.get(name).copied();
        let head = |(name, commit): (&String, &Name)| {
            Some((name.strip_prefix("refs/heads/")?.to_string(), *commit))
        };
        let mut heads: Vec<(String, Name)> = self.commits.iter().filter_map(head).collect();
        heads.sort_unstable();
        let remote = default.map(|it| format!("refs/remotes/origin/{}", it.branch));
        Tips {
            trunk: default.map_or(self.head, |default| commit(&default.reference)),
            mine: self.head,
            heads,
            also: remote.and_then(|name| commit(&name)).into_iter().collect(),
        }
    }
}

/// What a tree is laid out of, and what it is told with.
pub(super) struct Found {
    pub(super) read: Read,
    pub(super) refs: Refs,
    pub(super) default: Option<BaseLine>,
    /// Branches whose commit this computer lacks.
    pub(super) left_out: usize,
}

/// `kept` is what was read before. `None` where a ref moved between two questions.
pub(super) fn find(
    git: &Asked<'_>,
    refs: Refs,
    kept: Option<Read>,
) -> Result<Option<Found>, String> {
    let failed = match found_for(git, refs, kept, &[]) {
        Ok(found) => return Ok(found),
        Err(failed) => failed,
    };
    let broken = git
        .names(&["--format=%(objecttype)"], &["refs/heads"])?
        .broken;
    if broken.is_empty() {
        return Err(failed);
    }
    let refs = Refs::read(git)?.without(&broken);
    found_for(git, refs, None, &broken)
}

fn found_for(
    git: &Asked<'_>,
    refs: Refs,
    kept: Option<Read>,
    broken: &[String],
) -> Result<Option<Found>, String> {
    let broken: Vec<&str> = broken
        .iter()
        .filter_map(|name| name.strip_prefix("refs/heads/"))
        .collect();
    let mut history = OfGit {
        git,
        left_out: excluding(broken.iter().copied()),
    };
    // Merged work is on the remote's branch nearly always, so that is read first and asked after.
    let guess = refs.default_branch(&|_, _| true);
    let tips = refs.tips(guess.as_ref());
    let mut read = match kept {
        Some(kept) => kept.moved_to(&mut history, tips)?,
        None => Read::whole(&mut history, tips)?,
    };
    if !read.is_cut && !read.has_every_tip() {
        return Ok(None);
    }
    let is_held = |older: Name, newer: Name| {
        if read.is_cut {
            let (older, newer) = (older.to_string(), newer.to_string());
            let asked = ["merge-base", "--is-ancestor", &older, &newer];
            return git
                .answer(&asked, None)
                .is_ok_and(|answer| answer.is_some());
        }
        holds(&read.graph, newer, older)
    };
    let default = refs.default_branch(&is_held);
    let tips = refs.tips(default.as_ref());
    if tips.trunk != read.tips.trunk && !read.is_enough_for(&tips) {
        read = Read::whole(&mut history, tips.clone())?;
    }
    read.tips = tips;
    Ok(Some(Found {
        read,
        refs,
        default,
        left_out: broken.len(),
    }))
}

fn holds(graph: &Graph, newer: Name, older: Name) -> bool {
    let both = graph.find(newer).zip(graph.find(older));
    both.is_some_and(|(newer, older)| graph.holds(newer, older))
}

struct OfGit<'a> {
    git: &'a Asked<'a>,
    left_out: Vec<String>,
}

const WALK: [&str; 3] = ["rev-list", "--parents", "--timestamp"];

impl History for OfGit<'_> {
    fn walk(&mut self, tips: &Tips, take: &mut dyn FnMut(&str) -> bool) -> Result<Walked, String> {
        let left = self
            .git
            .budget
            .left()
            .map_err(|_| coded("git-read-timeout", ""))?;
        let beside = tips
            .trunk
            .into_iter()
            .chain(tips.mine)
            .chain(tips.also.iter().copied());
        let beside: Vec<String> = beside.map(|name| name.to_string()).collect();
        let mut args = WALK.to_vec();
        args.extend(self.left_out.iter().map(String::as_str));
        args.push("--branches");
        args.extend(beside.iter().map(String::as_str));
        args.push("--");
        let mut rest: Vec<u8> = Vec::new();
        let ended = run_git_while(
            self.git.repo_root,
            &args,
            Some(left.min(WALK_LIMIT)),
            |printed| {
                for part in printed.split_inclusive(|byte| *byte == b'\n') {
                    rest.extend_from_slice(part);
                    if rest.last() != Some(&b'\n') {
                        break;
                    }
                    let wants_more = std::str::from_utf8(&rest).is_ok_and(&mut *take);
                    rest.clear();
                    if !wants_more {
                        return false;
                    }
                }
                true
            },
        );
        match ended {
            Ok(true) => Ok(Walked::Enough),
            Ok(false) => Err(coded("git-command-failed", "rev-list")),
            Err(error) if error.starts_with("git-read-timeout") => Ok(Walked::Cut),
            Err(error) => Err(error),
        }
    }

    fn since(&mut self, new: &[Name], known: &[Name]) -> Result<String, String> {
        let new = new.iter().map(|name| format!("{name}\n"));
        let known = known.iter().map(|name| format!("^{name}\n"));
        let asked: String = new.chain(known).collect();
        let args = [&WALK[..], &["--stdin"]].concat();
        let printed = run_git_with_input(self.git.repo_root, &args, asked.as_bytes())?;
        if !printed.success() {
            return Err(coded("git-command-failed", "rev-list"));
        }
        Ok(String::from_utf8_lossy(&printed.stdout).into_owned())
    }
}
