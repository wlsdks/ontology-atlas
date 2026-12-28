//! A stash brought back. It leaves the list only once all it holds is in the folder, staged as it was.
//! Git begins to write before it knows that it can finish, so what would stop it is looked for first.

use std::path::{Path, PathBuf};

use act_door::{Became, Claim, Cleared, OfferOf, Performs, Record, Turn};
use atlas_contract::{Budget, Halt, wire};
use git_calls::repo::valid_hash;
use git_calls::runner::{file_names, run_git, run_git_with_input};
use git_review::arriving::{ArrivesBy, Arriving, staged, standing_at};
use shown_changes::held_files::readable;

use super::making::ATTRIBUTES;
use super::set_aside::Alone;
use super::{OneStash, Stash, TakenOff, drop_exactly, listed, why_not};
use crate::BranchActs;
use crate::act_failure::BranchActFailure;
use crate::git_answers::is_made;
use crate::here::{
    Here, require_fetched, require_nothing_unfinished, require_unfiltered, taken_by_a_stash,
};
use crate::operations::{StashReturn, StashReturnInput};
use crate::refusal::{BranchRefusal, Halted, Seen, offered, seen, unless_empty};
use crate::switching::claims_of;

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum StashReturned {
    /// Every file is back.
    Returned {
        /// Why the stash is still on the list; `null` once it is off, with all of it staged as it was.
        kept: Option<StashKept>,
        /// Files that may have other bytes than were put aside, as other line ends: the rules for them
        /// are others here. `null` where nobody can tell, as with a Git before 2.40.
        rewritten: Option<Vec<String>>,
    },
    Refused {
        why: BranchRefusal,
    },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum StashKept {
    /// What was staged could not be staged again, and only the stash holds it.
    StagingNotRestored,
    NotDropped,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Returnable {
    top: PathBuf,
    here: Here,
    stash: Stash,
    has_staged: bool,
}

impl OneStash {
    pub(crate) fn returnable(&self) -> Result<Returnable, Halted> {
        self.returnable_at(self.top()?)
    }

    fn returnable_at(&self, top: PathBuf) -> Result<Returnable, Halted> {
        let here = Here::read(&top)?;
        require_nothing_unfinished(&top)?;
        let is_listed = listed(&top)?.contains(&self.hash);
        let stash = Stash::read(&top, &self.hash)?;
        let stash = stash.filter(|_| is_listed).ok_or_else(|| self.gone())?;
        let head = here.head.as_deref().ok_or(BranchRefusal::NoCommit)?;
        let mut trees = vec!["HEAD", stash.hash.as_str(), stash.index.as_str()];
        trees.extend(stash.new.as_deref());
        require_unfiltered(&top, &trees, &[])?;

        let between = [stash.base.as_str(), stash.index.as_str()];
        let diff = [
            "diff",
            "--name-only",
            "-z",
            "--no-renames",
            between[0],
            between[1],
            "--",
        ];
        let has_staged = !file_names(&top, &diff)?.is_empty();
        if has_staged {
            unless_empty(staged(&top)?, |files| BranchRefusal::StagedHere { files })?;
        }
        let arriving = match merged(&top, &stash, head)? {
            Merged::Clash(files) => return Err(BranchRefusal::Clash { files }.into()),
            Merged::Tree(tree) => Arriving::between(&top, "HEAD", &tree, ArrivesBy::Stash)?,
            // The files the stash changed, whichever text they end with.
            Merged::CannotTell => {
                Arriving::between(&top, &stash.base, &stash.hash, ArrivesBy::Stash)?
            }
        };
        require_fetched(&top, &arriving)?;
        require_room(&top, &stash, &arriving)?;
        let marked = arriving.passed_over(&top)?;
        unless_empty(marked, |files| BranchRefusal::Marked { files })?;
        Ok(Returnable {
            top,
            here,
            stash,
            has_staged,
        })
    }
}

/// Refuses for whatever stands where the stash would write.
fn require_room(top: &Path, stash: &Stash, arriving: &Arriving) -> Result<(), Halted> {
    let new = match &stash.new {
        None => Vec::new(),
        Some(new) => {
            require_here(top, new)?;
            file_names(
                top,
                &["ls-tree", "-r", "--name-only", "-z", "--full-tree", new],
            )?
        }
    };
    let there = standing_at(top, &new)?;
    let mut standing = arriving.standing(top)?;
    standing.extend(there.loose.iter().map(|name| readable(name)));
    standing.sort_unstable();
    standing.dedup();
    let changed = arriving.over_changes(top)?;
    if !standing.is_empty() || !changed.is_empty() {
        let (new, ignored) = taken_by_a_stash(top, standing)?;
        return Err(BranchRefusal::InWay {
            changed,
            new,
            ignored,
        }
        .into());
    }
    let held = there.held.iter().map(|name| readable(name)).collect();
    unless_empty(held, |files| BranchRefusal::Clash { files })
}

/// Refuses where a new file's text is not on this computer.
fn require_here(top: &Path, commit: &str) -> Result<(), Halted> {
    let entries = file_names(top, &["ls-tree", "-r", "-z", "--full-tree", commit])?;
    let parted = entries.iter().filter_map(|entry| {
        // `<mode> <kind> <id>`, a tab, and the name, which may hold a tab itself.
        let mut parts = entry.splitn(2, |byte| *byte == b'\t');
        let id = parts.next()?.rsplit(|byte| *byte == b' ').next()?;
        Some((id, parts.next()?))
    });
    let parted: Vec<_> = parted.collect();
    let ids = parted.iter().map(|(id, _)| *id).collect::<Vec<_>>();
    let ids = [ids.join(&b'\n'), b"\n".to_vec()].concat();
    let asked = run_git_with_input(top, &["cat-file", "--batch-check"], &ids)?;
    let answers = asked.stdout.split(|byte| *byte == b'\n');
    let missing = parted
        .iter()
        .zip(answers)
        .filter(|(_, answer)| answer.ends_with(b" missing"));
    let files = missing.map(|((_, name), _)| readable(name)).collect();
    unless_empty(files, |files| BranchRefusal::NotFetched { files })
}

enum Merged {
    /// What the tracked files are once the stash is back.
    Tree(String),
    Clash(Vec<String>),
    /// A Git before 2.40 does not merge from a named base.
    CannotTell,
}

/// The committed files here with what the stash changed in them, made nowhere in the folder.
fn merged(top: &Path, stash: &Stash, head: &str) -> Result<Merged, String> {
    if stash.base == head {
        return Ok(Merged::Tree(stash.hash.clone()));
    }
    let base = format!("--merge-base={}", stash.base);
    let out = run_git(
        top,
        &[
            "merge-tree",
            "--write-tree",
            "--name-only",
            "--no-messages",
            "-z",
            &base,
            head,
            &stash.hash,
        ],
    )?;
    let mut parts = out.stdout.split('\0').filter(|part| !part.is_empty());
    let Some(tree) = parts.next().map(str::trim).filter(|tree| valid_hash(tree)) else {
        return Ok(Merged::CannotTell);
    };
    if out.success {
        return Ok(Merged::Tree(tree.to_string()));
    }
    // Where a file meets a folder, Git calls the file `<name>~<commit>`.
    let own_name = |name: &str| match name.rsplit_once('~') {
        Some((name, commit)) if [head, &stash.hash].contains(&commit) => name.to_string(),
        _ => name.to_string(),
    };
    let mut files: Vec<String> = parts.map(own_name).collect();
    files.dedup();
    Ok(Merged::Clash(files))
}

/// What Git goes by as it writes a stored text into a file.
const RULES: [&str; 5] = ["text", "eol", "working-tree-encoding", "ident", "filter"];

/// The files of the stash that Git writes by other rules here than where it was made.
fn rewritten(top: &Path, stash: &Stash) -> Result<Vec<String>, String> {
    let (base, hash) = (stash.base.as_str(), stash.hash.as_str());
    let mut names = file_names(
        top,
        &[
            "diff",
            "--name-only",
            "-z",
            "--no-renames",
            base,
            hash,
            "--",
        ],
    )?;
    if let Some(new) = &stash.new {
        let all = ["ls-tree", "-r", "--name-only", "-z", "--full-tree", new];
        let new = file_names(top, &all)?;
        if new.iter().any(|name| name.ends_with(ATTRIBUTES)) {
            return Err("the rules came along".into());
        }
        names.extend(new);
    }
    if names.is_empty() {
        return Ok(Vec::new());
    }
    let auto = run_git(top, &["config", "--get", "core.autocrlf"])?;
    let is_auto = auto.stdout.trim() == "true";
    let asked = [names.join(&0), vec![0]].concat();
    let rules = |source: &[&str]| {
        let args = [&["check-attr", "-z", "--stdin"], source, &RULES].concat();
        let said = run_git_with_input(top, &args, &asked)?;
        if !said.success() {
            return Err(said.stderr_text());
        }
        let fields: Vec<Vec<u8>> = said
            .stdout
            .split(|it| *it == 0)
            .map(<[u8]>::to_vec)
            .collect();
        // The name, the rule and what it says, for each rule of each name.
        let (said, _) = fields.as_chunks::<3>();
        let values: Vec<_> = said.iter().map(|[_, _, value]| readable(value)).collect();
        let (files, _) = values.as_chunks::<{ RULES.len() }>();
        Ok(files
            .iter()
            .map(|it| as_written(it, is_auto))
            .collect::<Vec<_>>())
    };
    let there = rules(&[&format!("--source={hash}")])?;
    let here = rules(&[])?;
    let both = names.iter().zip(there.iter().zip(&here));
    let others = both.filter(|(_, (there, here))| there != here);
    Ok(others.map(|(name, _)| readable(name)).collect())
}

/// What the rules come to: whether lines end as Windows ends them, and the other three.
fn as_written(
    [text, eol, rest @ ..]: &[String; RULES.len()],
    is_auto: bool,
) -> (bool, [String; 3]) {
    let is_text = text != "unset";
    let is_native = eol == "unspecified" && (is_auto || (cfg!(windows) && text != "unspecified"));
    (is_text && (eol == "crlf" || is_native), rest.clone())
}

/// `None` when Git brought nothing back, or stopped on the way.
fn bring_back(turn: &Turn, one: &OneStash, returnable: &Returnable) -> Option<StashReturned> {
    let Returnable { top, stash, .. } = returnable;
    let hash = stash.hash.as_str();
    let apply = |index: &[&str]| {
        let args = [&["stash", "apply", "--quiet"], index, &[hash]].concat();
        is_made(turn, top, &args)
    };
    let returned = |kept| {
        let rewritten = rewritten(top, stash).ok();
        Some(StashReturned::Returned { kept, rewritten })
    };
    if apply(&["--index"])? {
        return returned(match drop_exactly(turn, top, hash) {
            TakenOff::Dropped | TakenOff::Absent => None,
            TakenOff::NotDropped | TakenOff::Unknown => Some(StashKept::NotDropped),
        });
    }
    // Git answers so before it writes anything when only the staging does not fit.
    if returnable.has_staged && one.is_untouched(returnable) && apply(&[])? {
        return returned(Some(StashKept::StagingNotRestored));
    }
    None
}

impl OneStash {
    pub(crate) fn give_back(
        &self,
        turn: &Turn,
        returnable: &Returnable,
    ) -> Became<StashReturned, BranchActFailure> {
        let _alone = match Alone::for_press(&returnable.top) {
            Ok(alone) => alone,
            Err(failure) => return Became::NotDone(failure),
        };
        if let Some(returned) = bring_back(turn, self, returnable) {
            return Became::Done(returned);
        }
        // Part of it may be written by now, and then no answer may say that nothing is changed.
        if self.is_untouched(returnable) {
            why_not(
                |why| StashReturned::Refused { why },
                || Ok(()),
                &returnable.top,
            )
        } else {
            Became::Unknown
        }
    }

    /// Whether everything is as the look found it, so that Git has changed nothing.
    fn is_untouched(&self, returnable: &Returnable) -> bool {
        self.returnable_at(returnable.top.clone())
            .is_ok_and(|now| now == *returnable)
    }
}

impl Performs<StashReturn> for BranchActs {
    type Target = OneStash;
    type Seen = Seen<Returnable>;

    fn offer(&self, input: StashReturnInput, _: &Budget) -> OfferOf<StashReturn, Self> {
        let stash = OneStash::of(input.vault_path, input.stash.as_str());
        let looked = seen(stash.returnable()).map_err(Halt::Refused)?;
        Ok(offered(stash, looked))
    }

    fn look(&self, stash: &OneStash) -> Result<Self::Seen, BranchActFailure> {
        seen(stash.returnable())
    }

    fn recorded(stash: &OneStash, returnable: &Self::Seen) -> Record {
        stash.record(returnable.as_ref().ok().map(|read| read.top.as_path()))
    }

    fn perform(
        &self,
        cleared: Cleared<'_, OneStash, Self::Seen>,
    ) -> Became<StashReturned, BranchActFailure> {
        match cleared.seen() {
            Ok(returnable) => cleared.target().give_back(cleared.turn(), returnable),
            Err(why) => Became::Done(StashReturned::Refused { why: why.clone() }),
        }
    }

    fn word(did: &StashReturned) -> &'static str {
        match did {
            StashReturned::Returned { kept: None, .. } => "done",
            StashReturned::Returned { .. } => "returned-and-kept",
            StashReturned::Refused { .. } => "refused",
        }
    }

    fn claims(targets: &[(OneStash, Self::Seen)]) -> Vec<Claim> {
        let read = targets.first().and_then(|(_, read)| read.as_ref().ok());
        claims_of(read.map(|read| read.top.as_path()))
    }
}
