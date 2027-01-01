//! The branches, remote branches and tags, all from one run of `git for-each-ref`, and one more that
//! counts how far the branches are from those they follow.

use std::collections::{HashMap, HashSet};
use std::time::Duration;

use atlas_contract::{Budget, Count, Moment};
use shown_changes::held_files::RefNames;

use super::{
    Apart, Asked, CommitTag, ListedNames, ListedWorktree, LocalBranch, MOST_NAMED, RemoteBranch,
    RemoteBranches, Upstream, cut_to, excluding, moment_of, newest_first,
};

/// The parts of [`ROW`], each but the last ended by a NUL, which no name can hold.
const PARTS: usize = 10;
const ROW: &str = "--format=%(refname)%00%(HEAD)%00%(objecttype)%00%(objectname)%00%(creatordate:unix)%00%(*objecttype)%00%(*objectname)%00%(*committerdate:unix)%00%(upstream)%00%(contents:subject)";

pub(super) struct Named {
    pub(super) branches: Vec<LocalBranch>,
    pub(super) remotes: Vec<RemoteBranches>,
    pub(super) tags: Vec<CommitTag>,
    pub(super) has_stash: bool,
    /// The local branches and the tags whose object this computer lacks. Git lists nothing with one.
    pub(super) broken_branches: usize,
    pub(super) broken_tags: usize,
}

const FOLDERS: [&str; 4] = ["refs/heads", "refs/remotes", "refs/tags", "refs/stash"];

pub(super) fn read(
    git: &Asked<'_>,
    worktrees: &[ListedWorktree],
    counting_limit: Duration,
) -> Result<Named, String> {
    let remotes = git.printed(&["remote"])?;
    let mut named = Named {
        branches: Vec::new(),
        remotes: remotes.lines().map(without_branches).collect(),
        tags: Vec::new(),
        has_stash: false,
        broken_branches: 0,
        broken_tags: 0,
    };
    let compared = RefNames::of(git.repo_root);
    let (here, elsewhere): (Vec<_>, Vec<_>) =
        worktrees.iter().partition(|worktree| worktree.is_this);
    let form_of = |worktree: &ListedWorktree| Some(compared.form(worktree.branch.as_deref()?));
    let open_elsewhere: HashMap<String, &ListedWorktree> = (elsewhere.into_iter())
        .filter_map(|worktree| Some((form_of(worktree)?, worktree)))
        .collect();
    let ListedNames {
        rows: listed,
        broken,
    } = git.names(&[ROW], &FOLDERS)?;
    let rows: Vec<Row<'_>> = listed.lines().filter_map(Row::read).collect();
    // Git marks none where `HEAD` names it in other letters.
    let is_marked = rows.iter().any(|row| row.is_current);
    let open_here = here.into_iter().find_map(form_of).filter(|_| !is_marked);
    let followed = Followed::read(git, &rows, &broken, counting_limit);
    let mut broken_in: HashMap<String, usize> = HashMap::new();
    for name in &broken {
        if name.starts_with("refs/heads/") {
            named.broken_branches += 1;
        } else if name.starts_with("refs/tags/") {
            named.broken_tags += 1;
        } else if let Some(name) = name.strip_prefix("refs/remotes/")
            && let Some((_, remote)) = its_remote(&mut named.remotes, name)
        {
            *broken_in.entry(remote.name.clone()).or_default() += 1;
        }
    }
    for row in rows {
        if let Some(name) = row.full_name.strip_prefix("refs/heads/") {
            let form = compared.form(name);
            let open_in = open_elsewhere.get(&form).copied();
            let mut branch = row.branch(name, open_in, &followed);
            branch.is_current |= open_here.as_ref() == Some(&form);
            named.branches.push(branch);
        } else if let Some(name) = row.full_name.strip_prefix("refs/tags/") {
            named.tags.extend(row.tag(name));
        } else if let Some(name) = row.full_name.strip_prefix("refs/remotes/") {
            if let Some((branch, remote)) = its_remote(&mut named.remotes, name) {
                remote.branches.push(RemoteBranch {
                    name: branch.to_string(),
                    hash: row.hash.to_string(),
                    subject: row.subject.to_string(),
                    committed_at: row.made_at,
                });
            }
        } else if row.full_name == "refs/stash" {
            named.has_stash = true;
        }
    }
    newest_first(&mut named.branches, |branch| branch.committed_at);
    named.branches.sort_by_key(|branch| !branch.is_current);
    newest_first(&mut named.tags, |tag| tag.made_at);
    for remote in &mut named.remotes {
        newest_first(&mut remote.branches, |branch| branch.committed_at);
        remote.left_out = cut_to(
            &mut remote.branches,
            MOST_NAMED,
            broken_in.get(&remote.name).copied().unwrap_or(0),
        );
    }
    Ok(named)
}

fn without_branches(remote: &str) -> RemoteBranches {
    RemoteBranches {
        name: remote.to_string(),
        branches: Vec::new(),
        left_out: Count::of(0),
    }
}

/// `name` is `<remote>/<branch>`, and both may hold a `/`: of `team` and `team/web` the longer that
/// fits is meant. One whose remote is no longer set up has no place, nor has a remote's `HEAD`.
fn its_remote<'a, 'b>(
    remotes: &'a mut [RemoteBranches],
    name: &'b str,
) -> Option<(&'b str, &'a mut RemoteBranches)> {
    let fitting = remotes.iter_mut().filter_map(|remote| {
        let branch = name.strip_prefix(&remote.name)?.strip_prefix('/')?;
        Some((branch, remote))
    });
    let placed = fitting.max_by_key(|(_, remote)| remote.name.len());
    placed.filter(|(branch, _)| *branch != "HEAD")
}

struct Row<'a> {
    full_name: &'a str,
    is_current: bool,
    names_commit: bool,
    hash: &'a str,
    /// Of a tag that is an object, the tag's own time; else the commit's.
    made_at: Option<Moment>,
    /// What a tag that is an object names, where that is a commit.
    tagged: Option<(&'a str, Option<Moment>)>,
    upstream: &'a str,
    subject: &'a str,
}

impl<'a> Row<'a> {
    fn read(row: &'a str) -> Option<Self> {
        let parts: [&str; PARTS] = row.split('\0').collect::<Vec<_>>().try_into().ok()?;
        let [
            full_name,
            head,
            kind,
            hash,
            made_at,
            tagged_kind,
            tagged_hash,
            tagged_at,
            upstream,
            subject,
        ] = parts;
        Some(Self {
            full_name,
            is_current: head == "*",
            names_commit: kind == "commit",
            hash,
            made_at: moment_of(made_at),
            tagged: (tagged_kind == "commit").then(|| (tagged_hash, moment_of(tagged_at))),
            upstream,
            subject,
        })
    }

    fn branch(
        &self,
        name: &str,
        open_in: Option<&ListedWorktree>,
        followed: &Followed<'_>,
    ) -> LocalBranch {
        LocalBranch {
            name: name.to_string(),
            hash: self.hash.to_string(),
            subject: self.subject.to_string(),
            committed_at: self.made_at,
            upstream: followed.upstream_of(self),
            is_current: self.is_current,
            open_in: open_in.map(|worktree| worktree.path.clone()),
            open_in_worktree_id: open_in.and_then(|worktree| worktree.id.clone()),
        }
    }

    fn tag(&self, name: &str) -> Option<CommitTag> {
        let (hash, committed_at) = match self.tagged {
            Some(tagged) => tagged,
            None if self.names_commit => (self.hash, self.made_at),
            None => return None,
        };
        Some(CommitTag {
            name: name.to_string(),
            hash: hash.to_string(),
            made_at: self.made_at.or(committed_at),
        })
    }
}

/// What the branches follow.
struct Followed<'a> {
    listed: HashSet<&'a str>,
    /// By the branch's full name, those that could be counted.
    apart: HashMap<String, Apart>,
}

impl<'a> Followed<'a> {
    fn read(git: &Asked<'_>, rows: &[Row<'a>], broken: &[String], limit: Duration) -> Self {
        let follows = rows.iter().any(|row| !row.upstream.is_empty());
        let counting = Budget::of(limit);
        let apart = follows.then(|| counted(git, broken, limit)).flatten();
        let mut apart = apart.unwrap_or_default();
        let level = Apart {
            ahead: Count::of(0),
            behind: Count::of(0),
        };
        if apart.values().any(|apart| *apart != level) && git.is_shallow().unwrap_or(true) {
            for row in rows.iter().filter(|row| !row.upstream.is_empty()) {
                let left = counting.left().unwrap_or(Duration::ZERO);
                let is_apart = apart
                    .get(row.full_name)
                    .is_some_and(|apart| *apart != level);
                if is_apart && git.is_cut_between(row.full_name, row.upstream, left) {
                    apart.remove(row.full_name);
                }
            }
        }
        Self {
            listed: rows.iter().map(|row| row.full_name).collect(),
            apart,
        }
    }

    fn upstream_of(&self, branch: &Row<'_>) -> Option<Upstream> {
        let full_name = branch.upstream;
        let short = full_name
            .strip_prefix("refs/remotes/")
            .or_else(|| full_name.strip_prefix("refs/heads/"));
        let name = short.unwrap_or(full_name).to_string();
        if name.is_empty() {
            None
        } else if short.is_some() && !self.listed.contains(full_name) {
            Some(Upstream::Gone { name })
        } else {
            let apart = self.apart.get(branch.full_name).copied();
            Some(Upstream::Held { name, apart })
        }
    }
}

fn counted(git: &Asked<'_>, broken: &[String], limit: Duration) -> Option<HashMap<String, Apart>> {
    let track = "--format=%(refname)%00%(upstream:track,nobracket)";
    let left_out = excluding(broken.iter().map(String::as_str));
    let left_out: Vec<&str> = left_out.iter().map(String::as_str).collect();
    let args = [&["for-each-ref", track], &left_out[..], &["refs/heads"]].concat();
    let listed = git.answer(&args, Some(limit));
    let rows = listed.ok()??;
    let rows = rows.lines().filter_map(|row| row.split_once('\0'));
    Some(
        rows.map(|(name, track)| (name.to_string(), apart(track)))
            .collect(),
    )
}

/// `track` is empty, or `ahead 1`, `behind 2` or both with a comma between.
fn apart(track: &str) -> Apart {
    let count = |word: &str| {
        let told = track.split(", ").find_map(|part| part.strip_prefix(word));
        let count = told.and_then(|count| count.trim().parse().ok());
        Count::of(count.unwrap_or(0))
    };
    Apart {
        ahead: count("ahead"),
        behind: count("behind"),
    }
}
