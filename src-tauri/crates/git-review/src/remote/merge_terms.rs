//! What the person's settings make of a merge into the current branch, as far as it decides which
//! files are written. `git merge-tree` reads the rename settings (`merge.renames`, `diff.renames`,
//! `merge.directoryRenames`, the limits) as the merge does, and a merge driver decides a file's text,
//! not its place. What is left is here.

use std::path::Path;

use crate::repo::get_current_branch;
use crate::runner::{git_version_numbers, run_git};
use atlas_contract::coded_error::coded;

#[derive(Debug)]
pub(super) struct MergeTerms {
    /// What `-X` gives the merge.
    pub(super) options: Vec<String>,
    pub(super) allows_unrelated: bool,
    pub(super) forward: Forward,
    pub(super) leaves: Leaves,
    /// Whether unsaved edits are set aside first and put back after. Atlas turns `merge.autoStash`
    /// off in every pull; the option goes over that.
    pub(super) sets_aside: bool,
    /// The strategy makes a merge also where the branch could move on.
    never_forwards: bool,
    /// The setting with an option not known here. It may be about a fast-forward too.
    unknown: Option<String>,
    /// The setting that gives a merge of two sides to a strategy no look can repeat.
    strategy: Option<String>,
}

/// Where this side has no commit of its own.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Forward {
    /// Git makes a merge all the same.
    Never,
    MovesOn,
    /// The branch moves on, and Git merges nothing where both sides have commits.
    Only,
}

impl Forward {
    /// As `merge.ff` and `pull.ff` say it.
    fn of(setting: Option<&str>) -> Self {
        match setting {
            Some("false") => Self::Never,
            Some("only") => Self::Only,
            _ => Self::MovesOn,
        }
    }
}

/// What a merge of two sides ends in.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Leaves {
    Commit,
    /// The result staged, and no merge under way (`--squash`).
    Staged,
}

/// Options that change no file's place, as `branch.<name>.mergeOptions` may name them.
const PLACELESS: [&str; 28] = [
    "--commit",
    "--compact-summary",
    "--edit",
    "--gpg-sign",
    "--log",
    "--no-commit",
    "--no-edit",
    "--no-gpg-sign",
    "--no-log",
    "--no-overwrite-ignore",
    "--no-progress",
    "--no-rerere-autoupdate",
    "--no-signoff",
    "--no-stat",
    "--no-verify",
    "--no-verify-signatures",
    "--overwrite-ignore",
    "--progress",
    "--quiet",
    "--rerere-autoupdate",
    "--signoff",
    "--stat",
    "--verbose",
    "--verify-signatures",
    "-e",
    "-n",
    "-q",
    "-v",
];
const PLACELESS_WITH_A_VALUE: [&str; 4] = ["--cleanup=", "--gpg-sign=", "--log=", "-S"];

impl MergeTerms {
    /// Of a pull.
    pub(super) fn read(repo_root: &Path) -> Result<Self, String> {
        let mut terms = Self::of_a_merge(repo_root)?;
        // Atlas gives the merge what `pull.ff` says, and that goes over the other two.
        if let Some(forward) = setting(repo_root, "--type=bool-or-str", "pull.ff")? {
            terms.forward = Forward::of(Some(&forward));
        }
        Ok(terms)
    }

    /// Of a `git merge` of its own.
    pub(super) fn of_a_merge(repo_root: &Path) -> Result<Self, String> {
        let set = |kind: &str, key: &str| setting(repo_root, kind, key);
        let merges_forward = set("--type=bool-or-str", "merge.ff")?;
        let mut terms = Self {
            options: Vec::new(),
            allows_unrelated: false,
            forward: Forward::of(merges_forward.as_deref()),
            leaves: Leaves::Commit,
            never_forwards: false,
            sets_aside: false,
            unknown: None,
            strategy: None,
        };
        let mut strategies = Vec::new();
        let mut named_in = None;
        let branch = get_current_branch(repo_root)?.unwrap_or_default();
        let key = format!("branch.{branch}.mergeOptions");
        if let Some(options) = set("--no-type", &key)? {
            let setting = format!("{key} = {options}");
            if !terms.follow(&options, &mut strategies) {
                terms.unknown = Some(setting.clone());
            }
            named_in = Some(setting);
        }
        if strategies.is_empty()
            && let Some(named) = set("--no-type", "pull.twohead")?
        {
            strategies.extend(named.split(' ').map(String::from));
            named_in = Some(format!("pull.twohead = {named}"));
        }
        // With these two Git makes a merge where a fast-forward would do.
        let merges = |it: &String| ["ours", "subtree"].contains(&it.as_str());
        terms.never_forwards = strategies.iter().any(merges);
        let is_the_default = match &strategies[..] {
            [] => true,
            [one] => one == "ort" || (one == "recursive" && recursive_is_ort()?),
            // Git tries each, and puts every tracked file back in between.
            _ => false,
        };
        if !is_the_default {
            terms.strategy = named_in;
        }
        Ok(terms)
    }

    /// Takes in the words of `mergeOptions`, with the strategies they name; false when one is not
    /// known here, or is quoted.
    fn follow(&mut self, options: &str, strategies: &mut Vec<String>) -> bool {
        if options.contains(['\'', '"', '\\']) {
            return false;
        }
        let mut words = options.split_ascii_whitespace();
        while let Some(word) = words.next() {
            let attached = word
                .strip_prefix("--strategy-option=")
                .or_else(|| word.strip_prefix("-X"));
            let strategy = word
                .strip_prefix("--strategy=")
                .or_else(|| word.strip_prefix("-s"));
            match (word, attached) {
                ("-X" | "--strategy-option", _) => {
                    self.options.extend(words.next().map(String::from));
                }
                ("-s" | "--strategy", _) => {
                    strategies.extend(words.next().map(String::from));
                }
                (_, Some(option)) => self.options.push(option.to_string()),
                _ if strategy.is_some() => strategies.extend(strategy.map(String::from)),
                ("--ff", _) => self.forward = Forward::MovesOn,
                ("--ff-only", _) => self.forward = Forward::Only,
                ("--no-ff", _) => self.forward = Forward::Never,
                ("--squash", _) => self.leaves = Leaves::Staged,
                ("--no-squash", _) => self.leaves = Leaves::Commit,
                ("--autostash", _) => self.sets_aside = true,
                ("--no-autostash", _) => self.sets_aside = false,
                ("--allow-unrelated-histories", _) => self.allows_unrelated = true,
                _ if PLACELESS.contains(&word) => {}
                _ if PLACELESS_WITH_A_VALUE.iter().any(|it| word.starts_with(it)) => {}
                _ => return false,
            }
        }
        true
    }

    /// Whether a branch without a commit of its own takes the other side's commit as it is. Nothing is
    /// merged then, so no strategy says anything about it.
    pub(super) fn may_forward(&self) -> bool {
        self.forward != Forward::Never && !self.never_forwards && self.unknown.is_none()
    }

    /// The setting for which no look can repeat a merge of two sides.
    pub(super) fn unforeseen(&self) -> Option<&str> {
        self.unknown.as_deref().or(self.strategy.as_deref())
    }

    /// Refuses a merge of two sides that no look can repeat.
    pub(super) fn known(&self) -> Result<(), String> {
        let setting = self.unforeseen();
        setting.map_or(Ok(()), |setting| Err(not_foreseeable(setting)))
    }

    /// The words of `git merge-tree` that merge `head` into `HEAD` on these terms.
    pub(super) fn trial<'a>(&'a self, head: &'a str) -> Vec<&'a str> {
        let mut merge = vec!["--write-tree", "--no-messages", "-z"];
        for option in &self.options {
            merge.extend(["-X", option]);
        }
        if self.allows_unrelated {
            merge.push("--allow-unrelated-histories");
        }
        merge.extend(["HEAD", head]);
        merge
    }
}

fn setting(repo_root: &Path, kind: &str, key: &str) -> Result<Option<String>, String> {
    let out = run_git(repo_root, &["config", kind, "--get", key])?;
    Ok(out.success.then(|| out.stdout.trim().to_string()))
}

/// Whether the strategy `recursive` is Git's own default one by another name. Before 2.50 it was a
/// merge of its own, which finds moved files by other rules.
fn recursive_is_ort() -> Result<bool, String> {
    Ok(git_version_numbers()? >= (2, 50))
}

/// Nothing is merged, since which files the merge would write cannot be told.
pub(super) fn not_foreseeable(because: &str) -> String {
    coded("pull-not-foreseeable", because)
}
