//! The files a merge would write over that Git holds no copy of. Git's merge refuses to replace an
//! untracked file, but takes an ignored one, or a folder of them, away without a word: ignored means
//! expendable to Git, and to a person it is where the keys are.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use hardened_git::GitOutput;

use crate::classify::{classified_error_string, classify_git_error, git_error_text};
use crate::remote::already_there::{Met, already_there};
use crate::remote::merge_terms::{MergeTerms, not_foreseeable};
use crate::runner::{NetworkQuestion, ask_with_network, run_git, run_git_with_input};
use atlas_contract::coded_error::coded;
use shown_changes::held_files::{HeldFiles, bytes_of, readable};
use shown_changes::second_names::SecondNames;
use shown_changes::unseen_edits::unseen_texts;

pub mod arriving;
pub mod merging;

/// What stands on disk where merging `heads` into `HEAD` would write a file, and is ignored or
/// untracked: each file, or the folder (ending in `/`) in which Git holds nothing. An edit Git was
/// told not to show is named too, where the merge would undo it. In order of name. Left out is an
/// ignored file that is what the merge writes ([`already_there`]), and one the sparse patterns keep
/// off the disk.
///
/// Without one, the files Git would take away only if it gives the merge up have a second name, and get
/// back what they had by [`SecondNames::put_back`]. A file that can have none is in the way.
///
/// Refuses when the merge cannot be told beforehand ([`not_foreseeable`]).
pub(super) fn look<'a>(repo_root: &'a Path, heads: &[String]) -> Result<Look<'a>, String> {
    let Some(incoming) = Incoming::of(repo_root, heads)? else {
        return second_names(repo_root, Vec::new(), false, true);
    };
    let Incoming {
        coming,
        forwards,
        terms,
    } = incoming;

    let held = HeldFiles::of(repo_root);
    let mut found = BTreeSet::new();
    let mut met = Vec::new();
    for (name, change) in &coming {
        match change.kind {
            Kind::Gone => {}
            // Its own place holds the file Git knows; a link may stand for one of its folders.
            Kind::Edited => {
                look_above(&held, name, &mut found)?;
            }
            Kind::New => {
                let stands = look_at(&held, name, change.mode == REPOSITORY, &mut found)?;
                met.extend(stands.map(|stands| Met {
                    name,
                    is_link: stands.is_symlink(),
                    id: &change.id,
                    writes_a_link: change.mode == LINK,
                }));
            }
        }
    }
    let same = already_there(repo_root, &held, &met);
    let met = met.iter().filter(|it| !same.contains(it.name));
    found.extend(met.map(|it| held.on_disk(it.name)));
    let mut may_go = BTreeSet::new();
    if !forwards || terms.sets_aside {
        let taken = taken_by_a_reset(repo_root, &held, &coming, forwards, &terms)?;
        found.extend(taken.surely);
        may_go = taken.perhaps;
        // Git would find it only after it began, and its way back can cost a text.
        if found.is_empty() && taken.is_refused {
            let changed = changed_files(repo_root, heads)?;
            if !changed.is_empty() {
                return Ok(Look::Changed(changed));
            }
        }
    }
    if found.is_empty() && !terms.sets_aside {
        let on_disk = changes(repo_root, &ON_DISK)?;
        // Git itself would write it again without a word.
        if on_disk.iter().any(|it| is_deleted_and_comes(&coming, it)) {
            return Ok(Look::Changed(changed_files(repo_root, heads)?));
        }
    }
    if found.is_empty() {
        let may_go = may_go.into_iter().collect();
        return second_names(repo_root, may_go, terms.sets_aside, forwards);
    }
    Ok(Look::InWay(
        found.iter().map(|name| readable(name)).collect(),
    ))
}

/// What a look before a merge found.
pub(super) enum Look<'a> {
    /// Git may begin.
    Clear {
        second_names: SecondNames<'a>,
        /// The branch only moves on, or not at all: Git makes no merge of two sides.
        forwards: bool,
    },
    InWay(Vec<String>),
    /// The person changed these, and the merge would write over them.
    Changed(Vec<String>),
}

fn second_names(
    repo_root: &Path,
    names: Vec<Vec<u8>>,
    sets_aside: bool,
    forwards: bool,
) -> Result<Look<'_>, String> {
    Ok(match SecondNames::of(repo_root, names, sets_aside)? {
        Ok(second_names) => Look::Clear {
            second_names,
            forwards,
        },
        Err(without) => Look::InWay(without.iter().map(|name| readable(name)).collect()),
    })
}

/// The files with changes of the person's own over which Git refuses to merge `heads` into `HEAD`, and
/// those the person deleted that it would write again. In order of name.
pub(super) fn changed_files(repo_root: &Path, heads: &[String]) -> Result<Vec<String>, String> {
    let Some(incoming) = Incoming::of(repo_root, heads)? else {
        return Ok(Vec::new());
    };
    let coming = &incoming.coming;
    let staged = changes(repo_root, &["--cached", "HEAD"])?;
    let on_disk = changes(repo_root, &ON_DISK)?;
    let is_there_already = |name: &Vec<u8>| {
        let (Some(comes), Some(has)) = (coming.get(name), staged.get(name)) else {
            return false;
        };
        incoming.forwards && (&comes.id, &comes.mode) == (&has.id, &has.mode)
    };
    // A merge of two sides starts from an index that is the last commit's.
    let stops_staged = |name: &&Vec<u8>| !incoming.forwards || coming.contains_key(*name);
    let edited = on_disk.iter().filter(|it| {
        (it.1.kind != Kind::Gone && coming.contains_key(it.0)) || is_deleted_and_comes(coming, *it)
    });
    let edited = edited.map(|(name, _)| name);
    let found: BTreeSet<_> = staged.keys().filter(stops_staged).chain(edited).collect();
    let found = found.into_iter().filter(|name| !is_there_already(name));
    Ok(found.map(|name| readable(name)).collect())
}

/// What differs on disk from the last commit.
const ON_DISK: [&str; 2] = ["--ignore-submodules=all", "HEAD"];

/// Whether the person deleted the file and the merge would write it again. One that both sides deleted
/// is where the person wants it.
fn is_deleted_and_comes(coming: &Changes, (name, here): (&Vec<u8>, &Change)) -> bool {
    here.kind == Kind::Gone && coming.get(name).is_some_and(|it| it.kind != Kind::Gone)
}

/// What merging into `HEAD` brings.
struct Incoming {
    coming: Changes,
    /// `HEAD` has no commit of its own, so its branch only moves on.
    forwards: bool,
    terms: MergeTerms,
}

impl Incoming {
    /// `None` when every commit of `heads` is in `HEAD`.
    fn of(repo_root: &Path, heads: &[String]) -> Result<Option<Self>, String> {
        let mut brings = Vec::new();
        let mut has_own_commits = false;
        for head in heads {
            let (own, theirs) = commits_apart(repo_root, head)?;
            if theirs > 0 {
                brings.push(head);
                has_own_commits |= own > 0;
            }
        }
        let incoming = match brings[..] {
            [] => return Ok(None),
            [head] => head,
            // Another strategy merges several at once.
            _ => return Err(not_foreseeable("branch.<name>.merge")),
        };
        let terms = MergeTerms::read(repo_root)?;
        let forwards = !has_own_commits && terms.may_forward();
        let mut coming = if forwards {
            changes(repo_root, &["HEAD", incoming])?
        } else {
            merged(repo_root, incoming, &terms)?
        };
        keep_what_is_laid_out(repo_root, &mut coming)?;
        Ok(Some(Self {
            coming,
            forwards,
            terms,
        }))
    }
}

/// How many commits `HEAD` has that `head` does not, and the other way round.
fn commits_apart(repo_root: &Path, head: &str) -> Result<(u64, u64), String> {
    let range = format!("HEAD...{head}");
    let out = run_git(repo_root, &["rev-list", "--left-right", "--count", &range])?;
    let counts = out.stdout.trim().split_once('\t');
    counts
        .and_then(|(own, theirs)| Some((own.parse().ok()?, theirs.parse().ok()?)))
        .ok_or_else(|| coded("git-command-failed", "git rev-list"))
}

/// What a change does to the file of its name.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Gone,
    Edited,
    /// New, or a file of another kind, which Git writes as a new one.
    New,
}

struct Change {
    kind: Kind,
    /// As Git writes it, of what is there after.
    mode: String,
    /// The id of its content after.
    id: String,
    /// Both sides changed it, and it is laid out for the person to settle.
    is_conflict: bool,
}

const LINK: &str = "120000";
/// Another repository's commit: of that Git makes a folder, or leaves the one that is there.
const REPOSITORY: &str = "160000";

/// Files by name, and what changes in each.
type Changes = BTreeMap<Vec<u8>, Change>;

/// What `git diff` finds between two commits, or a commit and the disk. `--no-renames` lists where a
/// rename lands as a new name.
fn changes(repo_root: &Path, between: &[&str]) -> Result<Changes, String> {
    let args = [&RAW[..], between, &["--"]].concat();
    changes_in(ask_with_network(repo_root, NetworkQuestion::Diff, &args)?)
}

const RAW: [&str; 5] = [
    "--raw",
    "--no-abbrev",
    "-z",
    "--no-renames",
    "--ignore-submodules=none",
];

/// The changes that a `git diff` of [`RAW`] printed.
fn changes_in(out: GitOutput) -> Result<Changes, String> {
    if !out.success() {
        return Err(refusal(out));
    }
    let fields = out.stdout.split(|byte| *byte == 0);
    let fields: Vec<_> = fields.filter(|field| !field.is_empty()).collect();
    // `:<old mode> <new mode> <old id> <new id> <status>`, then the name.
    let (entries, _) = fields.as_chunks::<2>();
    let entries = entries.iter().map(|[facts, name]| {
        let kind = match facts.last() {
            Some(b'D') => Kind::Gone,
            Some(b'M') => Kind::Edited,
            _ => Kind::New,
        };
        let facts = readable(facts);
        let mut facts = facts.split(' ').skip(1).map(String::from);
        let mode = facts.next().unwrap_or_default();
        let change = Change {
            kind,
            mode,
            id: facts.nth(1).unwrap_or_default(),
            is_conflict: false,
        };
        (name.to_vec(), change)
    });
    Ok(entries.collect())
}

/// What the merge of `head` leaves in `HEAD`, asked of the merge's own result: a file a rename on
/// either side moves is found where the merge puts it. `hardened-git` starts no merge driver for it,
/// so a file the person's own would merge counts as written and in conflict.
fn merged(repo_root: &Path, head: &str, terms: &MergeTerms) -> Result<Changes, String> {
    terms.known()?;
    let out = ask_with_network(repo_root, NetworkQuestion::MergeTree, &terms.trial(head))?;
    match out.code {
        // 1 is a merge with conflicts, which has a tree too.
        Some(0 | 1) => {
            let (tree, conflicts) = tree_and_conflicts(&out.stdout);
            let mut coming = changes(repo_root, &["HEAD", &tree])?;
            for name in conflicts {
                if let Some(change) = coming.get_mut(name) {
                    change.is_conflict = true;
                }
            }
            Ok(coming)
        }
        // An option this Git does not know: it is older than 2.38, or than `-X` here.
        Some(129) => merged_by_name(repo_root, head, terms),
        _ => Err(refusal(out)),
    }
}

/// What `git merge-tree` printed: the tree, then for each conflict `<mode> <id> <stage>`, a tab, and
/// the name.
fn tree_and_conflicts(printed: &[u8]) -> (String, impl Iterator<Item = &[u8]>) {
    let mut printed = printed.split(|byte| *byte == 0);
    let tree = readable(printed.next().unwrap_or_default());
    let name = |row| <[u8]>::splitn(row, 2, |byte| *byte == b'\t').nth(1);
    (tree, printed.filter_map(name))
}

/// [`merged`] for a Git that cannot merge into a tree: what differs in `head`, when `head` changed it
/// since the two parted. That is where the merge writes as long as nobody renamed a file; with a
/// rename only the merge itself knows.
fn merged_by_name(repo_root: &Path, head: &str, terms: &MergeTerms) -> Result<Changes, String> {
    const OLD_GIT: &str = "git < 2.38";
    if !terms.options.is_empty() || terms.allows_unrelated {
        return Err(not_foreseeable(OLD_GIT));
    }
    let theirs = format!("HEAD...{head}");
    for side in [&theirs, &format!("{head}...HEAD")] {
        let renames = ["--name-only", "--diff-filter=R", "-M", "-l7000", side, "--"];
        let out = ask_with_network(repo_root, NetworkQuestion::Diff, &renames)?;
        if !out.success() {
            return Err(refusal(out));
        }
        if !out.stdout.is_empty() {
            return Err(not_foreseeable(OLD_GIT));
        }
    }
    let changed = changes(repo_root, &[&theirs])?;
    let mut coming = changes(repo_root, &["HEAD", head])?;
    coming.retain(|name, _| changed.contains_key(name));
    Ok(coming)
}

/// Leaves out what a sparse checkout keeps off the disk: the merge changes that in the index alone,
/// unless it is a conflict. A Git before 2.41 does not tell the patterns, and all of it stays in.
fn keep_what_is_laid_out(repo_root: &Path, coming: &mut Changes) -> Result<(), String> {
    keep_laid_out_or(repo_root, coming, |_| false)
}

/// [`keep_what_is_laid_out`] that leaves what `is_kept` in as well.
fn keep_laid_out_or(
    repo_root: &Path,
    coming: &mut Changes,
    is_kept: impl Fn(&[u8]) -> bool,
) -> Result<(), String> {
    let sparse = ["config", "--type=bool", "--get", "core.sparseCheckout"];
    if run_git(repo_root, &sparse)?.stdout.trim() != "true" {
        return Ok(());
    }
    let names = coming.keys().flat_map(|name| [name, &b"\0"[..]].concat());
    let names: Vec<u8> = names.collect();
    let rules = ["sparse-checkout", "check-rules", "-z"];
    if let Ok(out) = run_git_with_input(repo_root, &rules, &names)
        && out.success()
    {
        let laid_out: BTreeSet<_> = out.stdout.split(|byte| *byte == 0).collect();
        coming.retain(|name, change| {
            change.is_conflict || laid_out.contains(&name[..]) || is_kept(name)
        });
    }
    Ok(())
}

/// Why `git` gave no answer, as a pull would have said it.
fn refusal(run: GitOutput) -> String {
    classified_error_string(&classify_git_error(&git_error_text(&run.into()), "pull"))
}

/// What `git` would lose by putting every tracked file back as the last commit has it.
#[derive(Default)]
struct Taken {
    /// Known beforehand.
    surely: BTreeSet<Vec<u8>>,
    /// If it gives the merge up for what nobody can tell, such as a folder or a full disk that takes no
    /// file.
    perhaps: BTreeSet<Vec<u8>>,
    /// Git merges nothing over what the person changed or staged.
    is_refused: bool,
}

/// Git puts every tracked file back before a merge that sets edits aside, and when it gives a merge of
/// two sides up. The edits it can see come back after, or are held ([`crate::seen_edits`]); what stands in
/// a tracked file's place, and an edit it was told not to show, do not.
fn taken_by_a_reset(
    repo_root: &Path,
    held: &HeldFiles<'_>,
    coming: &Changes,
    forwards: bool,
    terms: &MergeTerms,
) -> Result<Taken, String> {
    let on_disk = changes(repo_root, &["--ignore-submodules=all", "HEAD"])?;
    let is_staged = !changes(repo_root, &["--cached", "HEAD"])?.is_empty();
    // One that is gone has no text to lose, and to move it away is what the person was told.
    let mut unseen: BTreeSet<_> = unseen_texts(repo_root)?.into_iter().collect();
    let arrives = |name: &Vec<u8>| coming.contains_key(name.strip_suffix(b"/").unwrap_or(name));
    let collides = |(name, change): (&Vec<u8>, &Change)| {
        // A file that is only missing is written again.
        change.kind != Kind::Gone && coming.contains_key(name)
    };
    let sets_aside = terms.sets_aside && (is_staged || !on_disk.is_empty());
    let is_refused = !forwards && !terms.sets_aside && (is_staged || on_disk.iter().any(collides));
    let gives_up = is_refused || (!forwards && unseen.iter().any(arrives));
    let mut in_place = BTreeSet::new();
    if sets_aside || !forwards {
        for (name, _) in on_disk.iter().filter(|(_, it)| it.kind != Kind::Edited) {
            if look_at(held, name, false, &mut in_place)?.is_some() {
                in_place.insert(held.on_disk(name));
            }
        }
    }
    let mut taken = Taken {
        is_refused,
        ..Taken::default()
    };
    if sets_aside || gives_up {
        taken.surely.append(&mut in_place);
    }
    if gives_up {
        for name in std::mem::take(&mut unseen) {
            let holds_none = name.ends_with(b"/")
                && !holds_a_file(&held.path(&name)).map_err(|error| unread(&name, &error))?;
            if !holds_none {
                taken.surely.insert(name);
            }
        }
    }
    if !forwards {
        taken.perhaps = in_place.into_iter().chain(unseen).collect();
    }
    Ok(taken)
}

/// Adds to `found` the file or link that stands for one of the folders of `name`, which the merge
/// would take away to write there. True when the folders are there or are not needed yet.
fn look_above(
    held: &HeldFiles<'_>,
    name: &[u8],
    found: &mut BTreeSet<Vec<u8>>,
) -> Result<bool, String> {
    let ends = name.iter().enumerate().filter(|(_, byte)| **byte == b'/');
    for folder in ends.filter_map(|(end, _)| name.get(..end)) {
        match stands_at(held, folder)? {
            None => return Ok(true),
            Some(stands) if stands.is_dir() => {}
            Some(_) => {
                if !held.holds(folder)? {
                    found.insert(held.on_disk(folder));
                }
                return Ok(false);
            }
        }
    }
    Ok(true)
}

/// What the merge would take away to write the new file `name`. Adds to `found` what stands for one of
/// its folders, or what Git does not hold in a folder there; returns the file there when Git does not
/// hold it.
fn look_at(
    held: &HeldFiles<'_>,
    name: &[u8],
    is_repository: bool,
    found: &mut BTreeSet<Vec<u8>>,
) -> Result<Option<fs::Metadata>, String> {
    if !look_above(held, name, found)? {
        return Ok(None);
    }
    let Some(stands) = stands_at(held, name)? else {
        return Ok(None);
    };
    if !stands.is_dir() {
        return Ok((!held.holds(name)?).then_some(stands));
    }
    if !is_repository {
        not_held_in(held, held.on_disk(name), found)?;
    }
    Ok(None)
}

/// What `name` finds on disk; a link is itself, not what it points at.
fn stands_at(held: &HeldFiles<'_>, name: &[u8]) -> Result<Option<fs::Metadata>, String> {
    match fs::symlink_metadata(held.path(name)) {
        Ok(stands) => Ok(Some(stands)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(unread(name, &error)),
    }
}

/// Adds the files in `folder` that Git does not hold, or `folder/` when it holds none there.
fn not_held_in(
    held: &HeldFiles<'_>,
    folder: Vec<u8>,
    found: &mut BTreeSet<Vec<u8>>,
) -> Result<(), String> {
    let mut folders = vec![folder];
    while let Some(folder) = folders.pop() {
        if !held.holds_below(&folder)? {
            if holds_a_file(&held.path(&folder)).map_err(|error| unread(&folder, &error))? {
                found.insert([folder.as_slice(), b"/"].concat());
            }
            continue;
        }
        let entries = fs::read_dir(held.path(&folder)).map_err(|error| unread(&folder, &error))?;
        for entry in entries {
            let entry = entry.map_err(|error| unread(&folder, &error))?;
            let kind = entry.file_type().map_err(|error| unread(&folder, &error))?;
            let name = [folder.as_slice(), &bytes_of(&entry.file_name())].join(&b'/');
            if kind.is_dir() {
                folders.push(name);
            } else if !held.holds(&name)? {
                found.insert(name);
            }
        }
    }
    Ok(())
}

/// Whether anything but folders lies in `folder`, at any depth.
fn holds_a_file(folder: &Path) -> std::io::Result<bool> {
    let mut folders = vec![folder.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder)? {
            let entry = entry?;
            if !entry.file_type()?.is_dir() {
                return Ok(true);
            }
            folders.push(entry.path());
        }
    }
    Ok(false)
}

/// What stands there cannot be told, so nothing is pulled over it.
fn unread(name: &[u8], error: &std::io::Error) -> String {
    coded("git-command-failed", format!("{}: {error}", readable(name)))
}
