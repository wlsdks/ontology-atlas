//! What the person's settings make of a merge into the current branch, as far as it decides which
//! files are written. `git merge-tree` reads the rename settings (`merge.renames`, `diff.renames`,
//! `merge.directoryRenames`, the limits) as the merge does, and a merge driver decides a file's text,
//! not its place. What is left is here.

use std::path::Path;

use crate::coded_error::coded;
use crate::git::repo::get_current_branch;
use crate::git::runner::{GitVersion, git_version, run_git};

#[derive(Debug)]
pub(super) struct MergeTerms {
    /// What `-X` gives the merge.
    pub(super) options: Vec<String>,
    pub(super) allows_unrelated: bool,
    may_forward: bool,
    /// Whether unsaved edits are set aside first and put back after. Atlas turns `merge.autoStash`
    /// off in every pull; the option goes over that.
    pub(super) sets_aside: bool,
    /// The setting with an option not known here. It may be about a fast-forward too.
    unknown: Option<String>,
    /// The setting that gives a merge of two sides to a strategy no look can repeat.
    strategy: Option<String>,
}

/// Options that change no file's place, as `branch.<name>.mergeOptions` may name them.
const PLACELESS: [&str; 30] = [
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
    "--no-squash",
    "--no-stat",
    "--no-verify",
    "--no-verify-signatures",
    "--overwrite-ignore",
    "--progress",
    "--quiet",
    "--rerere-autoupdate",
    "--signoff",
    "--squash",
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
    pub(super) fn read(repo_root: &Path) -> Result<Self, String> {
        let set = |kind: &str, key: &str| -> Result<Option<String>, String> {
            let out = run_git(repo_root, &["config", kind, "--get", key])?;
            Ok(out.success.then(|| out.stdout.trim().to_string()))
        };
        // Atlas gives the merge what `pull.ff` says, and that goes over the other two.
        let pulls_forward = set("--type=bool-or-str", "pull.ff")?;
        let merges_forward = set("--type=bool-or-str", "merge.ff")?;
        let mut terms = Self {
            options: Vec::new(),
            allows_unrelated: false,
            may_forward: merges_forward.as_deref() != Some("false"),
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
        if let Some(forward) = pulls_forward {
            terms.may_forward = forward != "false";
        }
        // With these two Git makes a merge where a fast-forward would do.
        let merges = |it: &String| ["ours", "subtree"].contains(&it.as_str());
        terms.may_forward &= !strategies.iter().any(merges);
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
                ("--ff" | "--ff-only", _) => self.may_forward = true,
                ("--no-ff", _) => self.may_forward = false,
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
        self.may_forward && self.unknown.is_none()
    }

    /// Refuses a merge of two sides that no look can repeat.
    pub(super) fn known(&self) -> Result<(), String> {
        let setting = self.unknown.as_deref().or(self.strategy.as_deref());
        setting.map_or(Ok(()), |setting| Err(not_foreseeable(setting)))
    }
}

/// Whether the strategy `recursive` is Git's own default one by another name. Before 2.50 it was a
/// merge of its own, which finds moved files by other rules.
fn recursive_is_ort() -> Result<bool, String> {
    let said = match git_version()? {
        GitVersion::Said(said) => said,
        GitVersion::Unsaid => String::new(),
        GitVersion::NoGit => return Err(coded("git-not-runnable", "")),
    };
    // `git version 2.54.0`, and on some systems more after it.
    let version = said.split_ascii_whitespace().nth(2).unwrap_or_default();
    let mut numbers = version.split('.').map(|part| part.parse().unwrap_or(0));
    let version: (u32, u32) = (numbers.next().unwrap_or(0), numbers.next().unwrap_or(0));
    Ok(version >= (2, 50))
}

/// Nothing is merged, since which files the merge would write cannot be told.
pub(super) fn not_foreseeable(because: &str) -> String {
    coded("pull-not-foreseeable", because)
}
