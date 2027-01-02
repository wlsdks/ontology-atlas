//! Where Git itself would write over a branch of the person's, asked before it starts. A fetch stores what
//! comes wherever the repository's settings, links and names lead it, and a merge first notes where the
//! branch stood in `ORIG_HEAD`, whatever that stands for.

use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};

use atlas_contract::coded_error::coded;
use confined_files::{segments_below, where_it_leads};

use crate::repo::get_current_branch;
use crate::runner::run_git_with_input;

#[cfg(test)]
mod tests;

const BRANCHES: &str = "refs/heads/";
const FORMER_HEAD: &str = "ORIG_HEAD";

/// Refuses a fetch that would write over a local branch. `remote` is the one it names; `None` for a bare
/// `git fetch`, which asks the one the branch follows. The detail of the refusal is the setting, the folder
/// or the name that leads it there.
pub fn refuse_fetch_over_branches(top: &Path, remote: Option<&str>) -> Result<(), String> {
    match leads_over_branches(top, remote)? {
        Some(place) => Err(coded("remote-writes-over-branches", place)),
        None => Ok(()),
    }
}

fn leads_over_branches(top: &Path, remote: Option<&str>) -> Result<Option<String>, String> {
    for Lands { setting, on } in landings(top, remote)? {
        if on.is_over_branches() {
            return Ok(Some(setting));
        }
        // Through a pattern Git passes over a name that stands for another.
        if on.is_forced && !on.is_pattern && stands_for(top, &on.name)?.is_some_and(is_a_branch) {
            return Ok(Some(on.name));
        }
    }
    let note = git_path(top, "FETCH_HEAD")?;
    if is_a_link_to_branches(&note) {
        return Ok(Some(as_named(top, &note)));
    }
    let origins = git_path(top, "refs/remotes")?;
    let linked = if is_a_link_to_branches(&origins) {
        Some(origins)
    } else {
        linked_below(&origins)?
    };
    Ok(linked.map(|folder| as_named(top, &folder)))
}

/// What a fetch stores, and the setting that says so.
struct Lands {
    setting: String,
    on: Landing,
}

/// The right side of a refspec, as a whole name.
#[derive(Debug, PartialEq, Eq)]
struct Landing {
    name: String,
    is_forced: bool,
    is_pattern: bool,
}

impl Landing {
    /// `None` where nothing is stored.
    fn of(refspec: &str) -> Option<Self> {
        let (spec, is_forced) = match refspec.strip_prefix('+') {
            Some(spec) => (spec, true),
            None => (refspec, false),
        };
        let (_, name) = spec.split_once(':').filter(|(_, name)| !name.is_empty())?;
        let name = if name.starts_with("refs/") {
            name.to_string()
        } else if ["heads/", "tags/", "remotes/"]
            .iter()
            .any(|kind| name.starts_with(kind))
        {
            // As Git completes a short one.
            format!("refs/{name}")
        } else {
            format!("{BRANCHES}{name}")
        };
        Some(Self {
            is_pattern: name.contains('*'),
            name,
            is_forced,
        })
    }

    /// One branch by its name, without a `+`, only ever moves on. A pattern also prunes the branches that
    /// the remote never had.
    fn is_over_branches(&self) -> bool {
        match self.name.split_once('*') {
            Some((before, _)) => before.starts_with(BRANCHES) || BRANCHES.starts_with(before),
            None => self.is_forced && is_a_branch(&self.name),
        }
    }
}

fn is_a_branch(name: impl AsRef<str>) -> bool {
    name.as_ref().starts_with(BRANCHES)
}

fn landings(top: &Path, remote: Option<&str>) -> Result<Vec<Lands>, String> {
    let asked = match remote {
        Some(remote) => Some(remote.to_string()),
        None if setting(top, &["--type=bool", "--get", "fetch.all"])? == ["true"] => None,
        None => Some(followed_remote(top)?),
    };
    let lines = setting(top, &["--get-regexp", r"^remote\..*\.fetch$"])?;
    let lands = lines.iter().filter_map(|line| {
        let (setting, refspec) = line.split_once('\n')?;
        let remote = setting.strip_prefix("remote.")?.strip_suffix(".fetch")?;
        let is_asked = asked.as_ref().is_none_or(|asked| asked == remote);
        let on = Landing::of(refspec).filter(|_| is_asked)?;
        Some(Lands {
            setting: setting.to_string(),
            on,
        })
    });
    Ok(lands.collect())
}

fn followed_remote(top: &Path) -> Result<String, String> {
    let of_branch = match get_current_branch(top)? {
        Some(branch) => setting(top, &["--get", &format!("branch.{branch}.remote")])?,
        None => Vec::new(),
    };
    Ok(of_branch
        .into_iter()
        .next()
        .unwrap_or_else(|| "origin".to_string()))
}

/// What `git config` prints, each value by itself. None where it is not set.
fn setting(top: &Path, ask: &[&str]) -> Result<Vec<String>, String> {
    let out = asked(top, &[&["config", "--null"], ask].concat())?.unwrap_or_default();
    let values = out.split('\0').filter(|value| !value.is_empty());
    Ok(values.map(String::from).collect())
}

/// The whole name of what `name` stands for; `None` for one that is itself.
pub fn stands_for(top: &Path, name: &str) -> Result<Option<String>, String> {
    let other = asked(top, &["symbolic-ref", "-q", name])?;
    Ok(other.map(|other| other.trim_end().to_string()))
}

/// The answer to a question that Git ends with 1 where there is none: it may warn of a setting beside either.
fn asked(top: &Path, args: &[&str]) -> Result<Option<String>, String> {
    let out = run_git_with_input(top, args, b"")?;
    match out.code {
        Some(0) => Ok(Some(String::from_utf8_lossy(&out.stdout).into_owned())),
        Some(1) => Ok(None),
        _ => Err(coded("git-command-failed", out.stderr_text().trim())),
    }
}

/// Where Git keeps `name` for the worktree at `top`.
fn git_path(top: &Path, name: &str) -> Result<PathBuf, String> {
    let printed = asked(top, &["rev-parse", "--git-path", name])?.unwrap_or_default();
    Ok(top.join(printed.trim_end_matches(['\r', '\n'])))
}

/// The first folder below `folder` that is a link to branches.
fn linked_below(folder: &Path) -> Result<Option<PathBuf>, String> {
    let unread = |error: std::io::Error| coded("git-command-failed", error);
    let entries = match fs::read_dir(folder) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(unread(error)),
    };
    for entry in entries {
        let entry = entry.map_err(unread)?;
        let kind = entry.file_type().map_err(unread)?;
        let path = entry.path();
        if kind.is_symlink() {
            // Git writes a file in the place of a link, and follows a folder.
            if path.is_dir() && is_a_link_to_branches(&path) {
                return Ok(Some(path));
            }
        } else if kind.is_dir()
            && let Some(found) = linked_below(&path)?
        {
            return Ok(Some(found));
        }
    }
    Ok(None)
}

/// Whether `path` is a link into the branches of a repository, this one or another.
fn is_a_link_to_branches(path: &Path) -> bool {
    path.is_symlink()
        && where_it_leads(path).is_some_and(|real| {
            let parts: Vec<&OsStr> = real.iter().collect();
            parts
                .array_windows()
                .any(|[one, other]| *one == "refs" && *other == "heads")
        })
}

/// What a merge, a reset or a stash would write over as it notes where the branch stood.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NotedOver {
    /// Git's file of that note, from the top where it lies below it.
    pub file: String,
    /// The branch it stands for, or the whole name of anything else.
    pub branch: String,
}

pub fn noted_over(top: &Path) -> Result<Option<NotedOver>, String> {
    let Some(other) = stands_for(top, FORMER_HEAD)? else {
        return Ok(None);
    };
    let file = git_path(top, FORMER_HEAD)?;
    Ok(Some(NotedOver {
        file: as_named(top, &file),
        branch: other.strip_prefix(BRANCHES).unwrap_or(&other).to_string(),
    }))
}

/// Refuses a merge that would write over a branch so, with the file and the branch.
pub fn refuse_noted_over(top: &Path) -> Result<(), String> {
    match noted_over(top)? {
        Some(NotedOver { file, branch }) => Err(coded(
            "former-head-is-branch",
            format!("{file} -> {branch}"),
        )),
        None => Ok(()),
    }
}

/// Below the top as Git names a file, else in full.
fn as_named(top: &Path, path: &Path) -> String {
    let below = segments_below(top, path).map(|parts| parts.join("/"));
    below.unwrap_or_else(|| path.to_string_lossy().into_owned())
}
