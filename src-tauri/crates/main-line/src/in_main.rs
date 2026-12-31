//! Whether main has the work of a commit: by its history, or as other commits, as a squash or a rebase on a
//! server leaves them.

use std::collections::HashSet;
use std::ffi::OsString;
use std::path::Path;

use crate::trial::Trial;

/// The commits of main that changed the same files and are held against the work, the newest.
const LANDINGS_LOOKED_AT: usize = 64;

/// One question to Git at the top of a worktree, asked with `--literal-pathspecs`. A caller answers `None` where Git exits with an error.
pub struct Question<'a> {
    pub args: &'a [&'a str],
    pub stdin: Option<&'a [u8]>,
    /// Set for this run on top of the environment it has anyway.
    pub variables: &'a [(&'static str, OsString)],
}

/// One commit of main.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OfMain {
    pub commit: String,
    pub at_seconds: i64,
    tree: String,
    first_parent: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum InMain {
    /// Main's history has the commit. This one brought it.
    Merged(OfMain),
    /// This one of main had all its changes, and main's history has not the commit itself. A later one may
    /// have taken them back, as after a merge.
    AsOtherCommits(OfMain),
    /// Main's history has not the commit, which changes nothing against where the two parted.
    NothingOfItsOwn,
    /// Main's history has not the commit, and none of the newest commits that were looked at has its
    /// changes. An older one may.
    NotSeen,
    NotKnown,
}

/// Whether main, which stands at `tips`, has the work of `commit`. `objects` is where the repository keeps
/// its objects, and `seen` are earlier tips that were looked through for other commits before.
pub fn in_main<E>(
    ask: &impl Fn(&Question<'_>) -> Result<Option<String>, E>,
    objects: &Path,
    tips: &[String],
    seen: &[String],
    commit: &str,
) -> Result<InMain, E> {
    let main = Main { ask, objects, tips };
    match main.merged(commit)? {
        Some(merged) => Ok(InMain::Merged(merged)),
        None => main.as_other_commits(commit, seen, None),
    }
}

/// [`in_main`] of a commit whose caller knows that main's history has it not. `changed` are the files it
/// changed since it parted from main, where the caller read them: Git is asked once less.
pub fn as_other_commits<E>(
    ask: &impl Fn(&Question<'_>) -> Result<Option<String>, E>,
    objects: &Path,
    tip: &str,
    commit: &str,
    changed: Option<&[String]>,
) -> Result<InMain, E> {
    let tips = [tip.to_string()];
    let main = Main {
        ask,
        objects,
        tips: &tips,
    };
    main.as_other_commits(commit, &[], changed)
}

struct Main<'a, A> {
    ask: &'a A,
    objects: &'a Path,
    tips: &'a [String],
}

impl<E, A: Fn(&Question<'_>) -> Result<Option<String>, E>> Main<'_, A> {
    fn printed(&self, args: &[&str], stdin: Option<&str>) -> Result<Option<String>, E> {
        (self.ask)(&Question {
            args,
            stdin: stdin.map(str::as_bytes),
            variables: &[],
        })
    }

    fn log(&self, args: &[&str], stdin: Option<&str>) -> Result<Option<Vec<OfMain>>, E> {
        let mut asks = vec!["log", "--first-parent", "--format=%H %T %ct %P"];
        asks.extend(args);
        let printed = self.printed(&asks, stdin)?;
        Ok(printed.map(|rows| rows.lines().filter_map(of_main).collect()))
    }

    fn merged(&self, commit: &str) -> Result<Option<OfMain>, E> {
        for tip in self.tips {
            let ancestry = ["merge-base", "--is-ancestor", commit, tip];
            if self.printed(&ancestry, None)?.is_none() {
                continue;
            }
            let range = format!("{commit}..{tip}");
            let having = ["rev-list", "--ancestry-path", &range];
            let having = self.printed(&having, None)?.unwrap_or_default();
            let having: HashSet<&str> = having.lines().collect();
            let since = self.log(&[&range, "--"], None)?.unwrap_or_default();
            let oldest = since.into_iter().rfind(|it| having.contains(&*it.commit));
            let is_brought = |it: &OfMain| it.first_parent.as_deref() != Some(commit);
            if let Some(merge) = oldest.filter(is_brought) {
                return Ok(Some(merge));
            }
            // It was made on main, or main was moved up to it.
            let own = self.log(&["--max-count=1", commit, "--"], None)?;
            return Ok(own.and_then(|own| own.into_iter().next()));
        }
        Ok(None)
    }

    /// The oldest commit of main that merging `commit` into would leave as it is.
    fn as_other_commits(
        &self,
        commit: &str,
        seen: &[String],
        changed: Option<&[String]>,
    ) -> Result<InMain, E> {
        let mut found = InMain::NotSeen;
        for tip in self.tips {
            match self.as_other_commits_of(tip, commit, seen, changed)? {
                has_it @ (InMain::Merged(_) | InMain::AsOtherCommits(_)) => return Ok(has_it),
                InMain::NotKnown => found = InMain::NotKnown,
                _ if found == InMain::NotKnown => {}
                looked => found = looked,
            }
        }
        Ok(if self.tips.is_empty() {
            InMain::NotKnown
        } else {
            found
        })
    }

    fn as_other_commits_of(
        &self,
        tip: &str,
        commit: &str,
        seen: &[String],
        changed: Option<&[String]>,
    ) -> Result<InMain, E> {
        let own = match changed {
            Some(changed) => Some(changed.to_vec()),
            None => self.changed(&format!("{tip}...{commit}"))?,
        };
        let Some(own) = own else {
            return Ok(InMain::NotKnown);
        };
        if own.is_empty() {
            return Ok(InMain::NothingOfItsOwn);
        }
        let most = format!("--max-count={LANDINGS_LOOKED_AT}");
        let asked = commits_touching(&own, tip, commit, seen);
        let Some(mut candidates) = self.log(&[&most, "--stdin"], Some(&asked))? else {
            return Ok(InMain::NotKnown);
        };
        if candidates.is_empty() {
            return Ok(InMain::NotSeen);
        }
        candidates.reverse();
        if let Some(trees) = self.trees_with(commit, &candidates)? {
            let tried = candidates.into_iter().zip(trees);
            let unchanged = tried.filter(|(of_main, tree)| tree.as_ref() == Some(&of_main.tree));
            return self.first_after_they_parted(
                tip,
                commit,
                unchanged.map(|(of_main, _)| of_main),
            );
        }
        // A Git before 2.39 tries no merges in a row. It can tell of main as it stands now alone.
        let Some(differ) = self.changed(&format!("{tip}..{commit}"))? else {
            return Ok(InMain::NotKnown);
        };
        let differ: HashSet<String> = differ.into_iter().collect();
        let newest = candidates.pop();
        let has_it = !own.iter().any(|name| differ.contains(name));
        let landing = newest.filter(|_| has_it);
        Ok(landing.map_or(InMain::NotKnown, InMain::AsOtherCommits))
    }

    /// A commit of main from before the two parted may lack what the work takes back, and is no landing.
    fn first_after_they_parted(
        &self,
        tip: &str,
        commit: &str,
        unchanged: impl Iterator<Item = OfMain>,
    ) -> Result<InMain, E> {
        let mut unchanged = unchanged.peekable();
        if unchanged.peek().is_none() {
            return Ok(InMain::NotSeen);
        }
        let Some(parted) = self.printed(&["merge-base", "--all", tip, commit], None)? else {
            return Ok(InMain::NotKnown);
        };
        for of_main in unchanged {
            let without = format!("^{}", of_main.commit);
            let mut args = vec!["rev-list", "--max-count=1", &without];
            args.extend(parted.split_whitespace());
            let Some(missing) = self.printed(&args, None)? else {
                return Ok(InMain::NotKnown);
            };
            if missing.trim().is_empty() {
                return Ok(InMain::AsOtherCommits(of_main));
            }
        }
        Ok(InMain::NotSeen)
    }

    fn changed(&self, range: &str) -> Result<Option<Vec<String>>, E> {
        let args = [
            "diff",
            "--name-only",
            "-z",
            "--no-renames",
            "--no-ext-diff",
            "--ignore-submodules=none",
            range,
            "--",
        ];
        let printed = self.printed(&args, None)?;
        Ok(printed.map(|names| names.split_terminator('\0').map(str::to_string).collect()))
    }

    /// The tree each of `candidates` would have with `commit` merged into it, none for one that a conflict
    /// stops. `None` where Git cannot tell.
    fn trees_with(
        &self,
        commit: &str,
        candidates: &[OfMain],
    ) -> Result<Option<Vec<Option<String>>>, E> {
        let is_sha256 = candidates.iter().any(|of_main| of_main.tree.len() == 64);
        let Ok(trial) = Trial::over(self.objects, is_sha256) else {
            return Ok(None);
        };
        let merges: String = candidates
            .iter()
            .map(|of_main| format!("{} {commit}\n", of_main.commit))
            .collect();
        let args = [
            "merge-tree",
            "--write-tree",
            "--name-only",
            "--no-messages",
            "--stdin",
        ];
        let printed = (self.ask)(&Question {
            args: &args,
            stdin: Some(merges.as_bytes()),
            variables: trial.variables(),
        })?;
        let trees = printed.map(|printed| trees_of(&printed));
        Ok(trees.filter(|trees| trees.len() == candidates.len()))
    }
}

/// Every merge is a status, a tree, the names a conflict stopped at and an empty word, each ended by a zero.
fn trees_of(printed: &str) -> Vec<Option<String>> {
    let mut words = printed.split_terminator('\0');
    let mut trees = Vec::new();
    while let (Some(status), Some(tree)) = (words.next(), words.next()) {
        trees.push((status == "1").then(|| tree.to_string()));
        words
            .by_ref()
            .take_while(|word| !word.is_empty())
            .for_each(drop);
    }
    trees
}

/// What `git log --stdin` reads: main without `commit` and what was seen, and the files. A line cannot hold a
/// name with a line break or with a carriage return at its end, so with one of those main is looked through
/// whole.
fn commits_touching(names: &[String], tip: &str, commit: &str, seen: &[String]) -> String {
    let mut lines = format!("{tip}\n^{commit}\n");
    for tip in seen {
        lines.extend(["^", tip, "\n"]);
    }
    lines.push_str("--\n");
    let fits_a_line = |name: &String| !name.contains('\n') && !name.ends_with('\r');
    if names.iter().all(fits_a_line) {
        for name in names {
            lines.extend([name, "\n"]);
        }
    }
    lines
}

fn of_main(row: &str) -> Option<OfMain> {
    let mut fields = row.split(' ');
    Some(OfMain {
        commit: fields.next()?.to_string(),
        tree: fields.next()?.to_string(),
        at_seconds: fields.next()?.parse().ok()?,
        first_parent: fields
            .next()
            .filter(|it| !it.is_empty())
            .map(str::to_string),
    })
}

#[cfg(test)]
#[expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a test makes its repository with the plain Git"
)]
mod tests;
