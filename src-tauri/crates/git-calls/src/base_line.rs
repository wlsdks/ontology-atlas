//! The line merged work lands on. `read` runs one Git read in the repository and answers its
//! output when Git exits 0.

use std::collections::HashMap;
use std::convert::Infallible;

use main_line::{HEADS, MainLine, ORIGIN};
pub use main_line::{USUAL_NAMES, named_by_origin};

/// Long-lived branches work is merged into, after the one `origin/HEAD` names: `main` or
/// `master`, or `develop` and its spellings where releases merge to `main` only now and then.
const INTEGRATION_CANDIDATES: &[&str] =
    &["main", "master", "develop", "development", "dev", "trunk"];

/// Whether work is merged into a branch of this name by custom, whatever `origin/HEAD` says.
pub fn is_integration_name(branch: &str) -> bool {
    INTEGRATION_CANDIDATES.contains(&branch)
}

/// A branch, the reference it is measured at (`base_reference`), and its newest commit here and on origin.
pub struct BaseLine {
    pub branch: String,
    pub reference: String,
    pub here: Option<String>,
    pub on_origin: Option<String>,
}

impl BaseLine {
    /// The newest commit at `reference`.
    pub fn tip(&self) -> Option<&str> {
        if self.reference.starts_with(HEADS) {
            self.here.as_deref()
        } else {
            self.on_origin.as_deref()
        }
    }

    fn of(read: &impl Fn(&[&str]) -> Option<String>, line: MainLine) -> Option<Self> {
        let reference = choose_reference(read, line.name_here(), line.name_on_origin())?;
        Some(Self {
            branch: line.branch,
            reference,
            here: line.here,
            on_origin: line.on_origin,
        })
    }
}

/// The base branch: the one `origin/HEAD` names, else `main`, else `master`, the first that exists.
pub fn base_line(read: &impl Fn(&[&str]) -> Option<String>) -> Option<BaseLine> {
    let line = MainLine::first_there(remote_default(read), |name| tip_of(read, name))?;
    BaseLine::of(read, line)
}

fn tip_of(read: &impl Fn(&[&str]) -> Option<String>, reference: &str) -> Option<String> {
    let tip = read(&["rev-parse", "--verify", "--quiet", reference])?;
    let tip = tip.trim();
    (!tip.is_empty()).then(|| tip.to_string())
}

/// The line the checked-out work merges into. A checkout on an integration branch reads that
/// branch; any other checkout reads the integration branch holding the most of its history,
/// the one with the fewest of HEAD's commits outside it, `origin/HEAD`'s first on a tie.
/// `Err` when a read failed, so a caller never mistakes a failed read for "no branch".
/// One `show-ref` finds every candidate, then one count per candidate when there are several. The
/// tips of all it found come with it, by their references.
fn merged_line(
    read: &impl Fn(&[&str]) -> Option<String>,
) -> Result<(Option<BaseLine>, HashMap<String, String>), ()> {
    let mut names: Vec<String> = remote_default(read).into_iter().collect();
    for name in INTEGRATION_CANDIDATES {
        if !names.iter().any(|known| known == name) {
            names.push(name.to_string());
        }
    }
    let patterns: Vec<String> = names
        .iter()
        .flat_map(|name| [format!("{HEADS}{name}"), format!("{ORIGIN}{name}")])
        .collect();
    // `--head` always prints HEAD, so Git exits 0 and an empty answer means a failed read;
    // `show-ref` matches whole trailing components, so `dev/...` branches never list.
    let mut args = vec!["show-ref", "--head"];
    args.extend(patterns.iter().map(String::as_str));
    let listing = read(&args).ok_or(())?;
    let tips: HashMap<String, String> = listing
        .lines()
        .filter_map(|line| line.split_once(' '))
        .map(|(tip, name)| (name.trim().to_string(), tip.to_string()))
        .collect();
    let there = names
        .into_iter()
        .filter_map(|branch| MainLine::of_branch(branch, |name| tips.get(name).cloned()));
    let mut lines: Vec<BaseLine> = there.filter_map(|line| BaseLine::of(read, line)).collect();
    let checked_out = read(&["symbolic-ref", "--quiet", "HEAD"])
        .and_then(|name| name.trim().strip_prefix("refs/heads/").map(str::to_string));
    if let Some(index) =
        checked_out.and_then(|branch| lines.iter().position(|line| line.branch == branch))
    {
        return Ok((lines.into_iter().nth(index), tips));
    }
    if lines.len() <= 1 {
        return Ok((lines.pop(), tips));
    }
    let mut best: Option<(u64, BaseLine)> = None;
    for line in lines {
        let outside = read(&["rev-list", "--count", &format!("{}..HEAD", line.reference)])
            .and_then(|count| count.trim().parse::<u64>().ok())
            .ok_or(())?;
        if best.as_ref().is_none_or(|(fewest, _)| outside < *fewest) {
            best = Some((outside, line));
        }
    }
    Ok((best.map(|(_, line)| line), tips))
}

/// The commit history is read from and the branch it is on: the tip of `merged_line`, so a
/// feature branch never reports its own unmerged commits as merged; HEAD, with no branch, when
/// the repository has no integration branch. `None` when that commit cannot be resolved.
pub fn merged_line_tip(
    read: &impl Fn(&[&str]) -> Option<String>,
) -> Option<(String, Option<String>)> {
    let (line, mut tips) = merged_line(read).ok()?;
    if let Some(BaseLine {
        branch, reference, ..
    }) = line
    {
        return Some((tips.remove(&reference)?, Some(branch)));
    }
    let head = read(&["rev-parse", "--verify", "HEAD"])?.trim().to_string();
    (!head.is_empty()).then_some((head, None))
}

/// The reference the base branch is measured at (`choose_reference`).
pub fn base_reference(read: &impl Fn(&[&str]) -> Option<String>, branch: &str) -> Option<String> {
    let line = MainLine::of_branch(branch.to_string(), |name| tip_of(read, name))?;
    choose_reference(read, line.name_here(), line.name_on_origin())
}

/// Pull requests merge on the remote and the local branch is often left behind, so the fetched
/// `origin/<branch>` wins unless the local branch is strictly ahead of it. A local branch that
/// has gone its own way reads the remote only when it tracks it: a branch following another
/// remote (a fork's upstream) keeps its own line.
fn choose_reference(
    read: &impl Fn(&[&str]) -> Option<String>,
    local: Option<String>,
    remote: Option<String>,
) -> Option<String> {
    match (local, remote) {
        (Some(local), Some(remote)) => {
            let is_ancestor =
                |a: &str, b: &str| read(&["merge-base", "--is-ancestor", a, b]).is_some();
            if is_ancestor(&local, &remote) {
                return Some(remote);
            }
            if is_ancestor(&remote, &local) {
                return Some(local);
            }
            let branch = local.strip_prefix("refs/heads/").unwrap_or(&local);
            let upstream = format!("{branch}@{{upstream}}");
            let tracks_remote = read(&["rev-parse", "--symbolic-full-name", &upstream])
                .is_some_and(|name| name.trim() == remote);
            Some(if tracks_remote { remote } else { local })
        }
        (local, remote) => local.or(remote),
    }
}

fn remote_default(read: &impl Fn(&[&str]) -> Option<String>) -> Option<String> {
    let Ok(named) = named_by_origin(|args| Ok::<_, Infallible>(read(args)));
    named
}

#[cfg(test)]
mod tests;
