//! What `git merge` of one commit into `HEAD` would do under the person's settings, asked of this
//! computer alone. It writes no file, no ref and no index, and starts no merge program of anybody's.

use std::collections::BTreeSet;
use std::path::Path;

use super::arriving::{ArrivesBy, Arriving, local_changes};
use super::{MergeTerms, readable, refusal, run_git, run_git_with_input, tree_and_conflicts};
use crate::remote::merge_terms::{Forward, Leaves};
use crate::runner::{LocalRun, file_names, run_local};

/// What the merge comes to.
pub enum Merging {
    /// `HEAD` has every commit of it.
    AlreadyIn,
    /// `HEAD` has no commit of its own, so its branch only moves on.
    Forward(Arriving),
    Merge(TwoSides),
    NotForeseen(NotForeseen),
}

pub struct TwoSides {
    /// The merged tree, with Git's marks in the files of `conflicts`.
    pub tree: String,
    pub arriving: Arriving,
    /// In order of name.
    pub conflicts: Vec<String>,
    /// Files both sides changed that a merge program of the person's own decides. One that is changed
    /// alike on both sides is among them.
    pub undecided: Vec<String>,
    /// The same, of a program only the repository's own settings name.
    pub merged_by_repository: Vec<String>,
}

/// Why nobody can say it beforehand.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NotForeseen {
    /// A setting, as Git writes it.
    Setting(String),
    GitTooOld,
    /// Git merges nothing where both sides have commits.
    OnlyForwards,
    /// The two have no commit in common.
    Unrelated,
    /// The text of these files is not on this computer.
    NotFetched(Vec<String>),
}

/// Merges `commit` into `HEAD` without the folder.
pub fn merging(repo_root: &Path, commit: &str) -> Result<Merging, String> {
    let unforeseen = |why| Ok(Merging::NotForeseen(why));
    if is_ancestor(repo_root, commit, "HEAD")? {
        return Ok(Merging::AlreadyIn);
    }
    let terms = MergeTerms::of_a_merge(repo_root)?;
    if terms.leaves == Leaves::Staged {
        return unforeseen(NotForeseen::Setting("--squash".into()));
    }
    if terms.may_forward() && is_ancestor(repo_root, "HEAD", commit)? {
        let arriving = Arriving::between(repo_root, "HEAD", commit, ArrivesBy::Switch)?;
        return Ok(Merging::Forward(arriving));
    }
    if let Some(setting) = terms.unforeseen() {
        return unforeseen(NotForeseen::Setting(setting.into()));
    }
    if terms.forward == Forward::Only {
        return unforeseen(NotForeseen::OnlyForwards);
    }
    let shared = run_git(repo_root, &["merge-base", "HEAD", commit])?;
    if !shared.success && !terms.allows_unrelated {
        return unforeseen(NotForeseen::Unrelated);
    }
    let trial = [&["merge-tree"], &terms.trial(commit)[..]].concat();
    let out = run_local(repo_root, LocalRun::Read, &trial)?;
    match out.code {
        // 1 is a merge with conflicts, which has a tree too.
        Some(0 | 1) => {}
        Some(129) => return unforeseen(NotForeseen::GitTooOld),
        _ => {
            let missing = match shared.stdout.trim() {
                "" => Vec::new(),
                shared => not_here(repo_root, shared, commit)?,
            };
            if missing.is_empty() {
                return Err(refusal(out));
            }
            return unforeseen(NotForeseen::NotFetched(missing));
        }
    }
    let (tree, conflicts) = tree_and_conflicts(&out.stdout);
    let conflicts: BTreeSet<&[u8]> = conflicts.collect();
    let mut coming = local_changes(repo_root, &["HEAD", &tree])?;
    for (name, change) in &mut coming {
        change.is_conflict = conflicts.contains(&name[..]);
    }
    let by_program = by_a_program(repo_root, commit)?;
    let is_decided = |name: &String| {
        !by_program.persons.contains(name) && !by_program.repositorys.contains(name)
    };
    let conflicts = conflicts.into_iter().map(readable).filter(is_decided);
    Ok(Merging::Merge(TwoSides {
        conflicts: conflicts.collect(),
        arriving: Arriving::of(repo_root, coming, ArrivesBy::Merge)?,
        undecided: by_program.persons,
        merged_by_repository: by_program.repositorys,
        tree,
    }))
}

fn is_ancestor(repo_root: &Path, older: &str, newer: &str) -> Result<bool, String> {
    let args = ["merge-base", "--is-ancestor", older, newer];
    let out = run_local(repo_root, LocalRun::Read, &args)?;
    match out.code {
        Some(0) => Ok(true),
        Some(1) => Ok(false),
        _ => Err(refusal(out)),
    }
}

/// The files a merge reads, of `HEAD`, `commit` and what they `shared`, that are not on this computer.
fn not_here(repo_root: &Path, shared: &str, commit: &str) -> Result<Vec<String>, String> {
    let mut missing = BTreeSet::new();
    for side in ["HEAD", commit] {
        for (from, to) in [(shared, side), (side, shared)] {
            let read = Arriving::between(repo_root, from, to, ArrivesBy::Merge)?;
            missing.extend(read.not_here(repo_root)?);
        }
    }
    Ok(missing.into_iter().collect())
}

#[derive(Default)]
struct ByProgram {
    persons: Vec<String>,
    repositorys: Vec<String>,
}

/// The files both sides changed whose `merge` attribute names a program.
fn by_a_program(repo_root: &Path, commit: &str) -> Result<ByProgram, String> {
    let changed = |sides: &str| {
        let args = ["diff", "--name-only", "-z", "--no-renames", sides, "--"];
        // The two share no commit where Git refuses, and then every file of both may meet.
        let found = file_names(repo_root, &args);
        found.map(|names| names.into_iter().collect::<BTreeSet<_>>())
    };
    let ours = changed(&format!("{commit}...HEAD"));
    let theirs = changed(&format!("HEAD...{commit}"));
    let both: Vec<Vec<u8>> = match (ours, theirs) {
        (Ok(ours), Ok(theirs)) => ours.intersection(&theirs).cloned().collect(),
        _ => file_names(repo_root, &["ls-tree", "-r", "-z", "--name-only", "HEAD"])?,
    };
    if both.is_empty() {
        return Ok(ByProgram::default());
    }
    let names = both.join(&0);
    let args = ["check-attr", "-z", "--stdin", "merge"];
    let out = run_git_with_input(repo_root, &args, &names)?;
    if !out.success() {
        return Err(refusal(out));
    }
    let fallback = run_git(repo_root, &["config", "--get", "merge.default"])?;
    let fallback = fallback.success.then(|| fallback.stdout.trim().to_string());
    let mut found = ByProgram::default();
    let mut known = std::collections::BTreeMap::new();
    let fields: Vec<&[u8]> = out.stdout.split(|byte| *byte == 0).collect();
    // The name, `merge`, and what it is set to.
    for [name, _, set] in fields.as_chunks::<3>().0 {
        let driver = match (readable(set), &fallback) {
            (set, Some(fallback)) if set == "unspecified" => fallback.clone(),
            (set, _) => set,
        };
        if ["set", "unset", "unspecified", "text", "binary", "union"].contains(&driver.as_str()) {
            continue;
        }
        let whose = if let Some(whose) = known.get(&driver) {
            *whose
        } else {
            let whose = whose_driver(repo_root, &driver)?;
            known.insert(driver, whose);
            whose
        };
        match whose {
            Whose::Nobodys => {}
            Whose::Persons => found.persons.push(readable(name)),
            Whose::Repositorys => found.repositorys.push(readable(name)),
        }
    }
    Ok(found)
}

#[derive(Clone, Copy)]
enum Whose {
    /// Git then merges the text, as it does here.
    Nobodys,
    Persons,
    Repositorys,
}

/// Every run here is given another value for a driver that only the repository names, so its last one
/// stands on the command line. One that does nothing but agree is left as it is.
fn whose_driver(repo_root: &Path, driver: &str) -> Result<Whose, String> {
    let key = format!("merge.{driver}.driver");
    let set = run_git(repo_root, &["config", "--show-scope", "--get-all", &key])?;
    let scopes: Vec<&str> = set
        .stdout
        .lines()
        .filter_map(|line| Some(line.split_once('\t')?.0))
        .collect();
    let has = |scope: &&str| scopes.contains(scope);
    Ok(if ["global", "system"].iter().any(has) {
        Whose::Persons
    } else if scopes.is_empty() {
        Whose::Nobodys
    } else {
        Whose::Repositorys
    })
}
