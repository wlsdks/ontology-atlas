//! What the person's settings make of a merge into the current branch, as far as it decides which
//! files are written. `git merge-tree` reads the rename settings (`merge.renames`, `diff.renames`,
//! `merge.directoryRenames`, the limits) as the merge does, and a merge driver decides a file's text,
//! not its place. What is left is here.

use std::path::Path;

use crate::coded_error::coded;
use crate::git::repo::get_current_branch;
use crate::git::runner::run_git;

#[derive(Debug)]
pub(super) struct MergeTerms {
    /// What `-X` gives the merge.
    pub(super) options: Vec<String>,
    pub(super) allows_unrelated: bool,
    /// Whether a branch without a commit of its own takes the other side's commit as it is.
    pub(super) may_forward: bool,
    /// Whether unsaved edits are set aside first and put back after. Atlas turns `merge.autoStash`
    /// off in every pull; the option goes over that.
    pub(super) sets_aside: bool,
    /// The setting that leaves the merge to a rule this cannot tell beforehand.
    unknown: Option<String>,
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
    "--no-progress",
    "--no-rerere-autoupdate",
    "--no-signoff",
    "--no-squash",
    "--no-stat",
    "--no-verify",
    "--no-verify-signatures",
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
        };
        let strategy = set("--no-type", "pull.twohead")?;
        if let Some(strategy) = strategy.filter(|strategy| strategy != "ort") {
            terms.unknown = Some(format!("pull.twohead = {strategy}"));
        }
        let branch = get_current_branch(repo_root).unwrap_or_default();
        let key = format!("branch.{branch}.mergeOptions");
        if let Some(options) = set("--no-type", &key)?
            && !terms.follow(&options)
        {
            terms.unknown = Some(format!("{key} = {options}"));
        }
        if let Some(forward) = pulls_forward {
            terms.may_forward = forward != "false";
        }
        Ok(terms)
    }

    /// Takes in the words of `mergeOptions`; false when one is not known here, or is quoted.
    fn follow(&mut self, options: &str) -> bool {
        if options.contains(['\'', '"', '\\']) {
            return false;
        }
        let mut words = options.split_ascii_whitespace();
        while let Some(word) = words.next() {
            let attached = word
                .strip_prefix("--strategy-option=")
                .or_else(|| word.strip_prefix("-X"));
            match (word, attached) {
                ("-X" | "--strategy-option", _) => {
                    self.options.extend(words.next().map(String::from));
                }
                (_, Some(option)) => self.options.push(option.to_string()),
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

    /// Refuses what no look can repeat.
    pub(super) fn known(&self) -> Result<(), String> {
        self.unknown
            .as_deref()
            .map_or(Ok(()), |setting| Err(not_foreseeable(setting)))
    }
}

/// Nothing is merged, since which files the merge would write cannot be told.
pub(super) fn not_foreseeable(because: &str) -> String {
    coded("pull-not-foreseeable", because)
}
