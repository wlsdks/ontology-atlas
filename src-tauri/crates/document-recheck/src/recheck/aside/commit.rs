//! A commit on the side branch, made of Git's objects in a folder of its own: the working tree, the
//! person's index and `HEAD` are not touched.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use super::{
    ANSWERED, ASIDE_BRANCH, Answer, Aside, AsideBranch, KEPT, KEPT_REWORDED, REFERENCE, REWORDED,
    Stored, as_one_name, is_ancestor, succeeded,
};
use crate::recheck::{
    CommitStop, RecheckDocument, RecheckUndo, Vault, commit_place, short_detail, without_marks,
};
use crate::runner::{run_git, run_git_with_deadline, run_git_write, run_git_write_on_index};
use act_door::Turn;
use hardened_git::GitOutput;

const GIT_ATTRIBUTES: &str = ".gitattributes";

/// What a commit does to a document.
enum Change<'a> {
    /// Stores this text as `git add` would.
    Answers { text: &'a str, rewords: bool },
    /// Takes the answer back.
    TakesBack,
}

struct Changed<'a> {
    /// From the top, as Git has it at `HEAD`.
    path: String,
    mode: String,
    /// The text at `HEAD` the answer is, or was, given on.
    answered_on: String,
    change: Change<'a>,
}

/// An answer that still stands, with the text the branch has of its document.
struct Carried {
    path: String,
    stored: Stored,
    answered_on: String,
    answer: Answer,
}

/// Where the commit stands in the branch, and the files it starts from.
struct Base {
    parents: Vec<String>,
    tree_of: String,
    /// Answers `tree_of` does not hold yet.
    carried: Vec<Carried>,
    /// Whether the commits of `carried` are none of its ancestors, so that it names them itself.
    names_carried: bool,
}

pub(in crate::recheck) struct Making<'a> {
    pub(in crate::recheck) turn: &'a Turn,
    pub(in crate::recheck) vault: &'a Vault,
    /// Of the default branch, checked out or not.
    pub(in crate::recheck) head: &'a str,
    pub(in crate::recheck) aside: &'a Aside,
}

impl Making<'_> {
    /// Commits the text of each document, whose path from the top stands beside it.
    pub(in crate::recheck) fn commit(
        &self,
        message: &str,
        documents: &[(RecheckDocument, String)],
        before_landing: impl FnOnce(),
    ) -> Result<String, CommitStop> {
        let paths: Vec<&str> = documents.iter().map(|(_, path)| path.as_str()).collect();
        let at_head = stored_at(self.top(), self.head, &paths).map_err(refused)?;
        let changed = documents.iter().map(|(document, path)| {
            let (path, stored) = at_head
                .get(&*as_one_name(path))
                .filter(|(path, _)| !path.contains(['\n', '\r']))
                .ok_or_else(|| CommitStop::Refused(format!("{path}: not at HEAD")))?;
            Ok(Changed {
                path: path.clone(),
                mode: stored.mode.clone(),
                answered_on: stored.id.clone(),
                change: Change::Answers {
                    text: &document.after,
                    rewords: without_marks(&document.before) != without_marks(&document.after),
                },
            })
        });
        self.land(
            message,
            &changed.collect::<Result<Vec<_>, _>>()?,
            before_landing,
        )
    }

    /// Takes back what `run_commit` answered and still says there. A document `HEAD` has as the run
    /// left it is past undoing here.
    pub(in crate::recheck) fn undo(
        &self,
        message: &str,
        run_commit: &str,
        paths: Vec<String>,
        before_landing: impl FnOnce(),
    ) -> Result<RecheckUndo, String> {
        let mut result = RecheckUndo::default();
        let named_by_run = |branch: &AsideBranch| -> HashMap<String, (String, String)> {
            let of_run = branch.runs.iter().flat_map(|run| {
                let named = run.named.iter().map(move |named| (&run.commit, named));
                named.filter(|(_, named)| named.answer.commit == run_commit)
            });
            let by_name = of_run.map(|(holder, named)| {
                let name = as_one_name(&named.path).into_owned();
                (name, (holder.clone(), named.answered_on.clone()))
            });
            by_name.collect()
        };
        let branch = self.aside.0.as_ref();
        let Some((branch, named)) = branch
            .map(|branch| (branch, named_by_run(branch)))
            .filter(|(_, named)| !named.is_empty())
        else {
            result.outcome = "gone";
            return Ok(result);
        };
        let repo_paths = paths
            .iter()
            .map(|path| self.vault.repo_path(path))
            .collect::<Result<Vec<_>, _>>()?;
        let asked: Vec<&str> = repo_paths.iter().map(String::as_str).collect();
        // A commit that names the run's answers holds its texts, also where the run itself is gone.
        let holder = named.values().next().map(|(holder, _)| holder.as_str());
        let at_run = stored_at(self.top(), holder.unwrap_or(run_commit), &asked)?;
        let mut changed = Vec::new();
        for (path, repo_path) in paths.into_iter().zip(&repo_paths) {
            let name = as_one_name(repo_path);
            let taken_back = || {
                let (_, answered_on) = named.get(&*name)?;
                let differs = branch.differing.get(&*name)?;
                let (_, left) = at_run.get(&*name)?;
                (differs.at_tip.id == left.id && left.id != *answered_on).then(|| Changed {
                    path: differs.path.clone(),
                    mode: differs.at_head.mode.clone(),
                    answered_on: answered_on.clone(),
                    change: Change::TakesBack,
                })
            };
            if let Some(change) = taken_back() {
                changed.push(change);
                result.undone.push(path);
            } else {
                result.skipped.push(path);
            }
        }
        if changed.is_empty() {
            result.outcome = "nothing";
            return Ok(result);
        }
        match self.land(message, &changed, before_landing) {
            Ok(commit) => {
                result.outcome = "undone";
                result.commit = Some(commit);
                result.aside = Some(ASIDE_BRANCH);
            }
            Err(stop) => {
                result.undone.clear();
                result.stopped_by(stop);
            }
        }
        Ok(result)
    }

    fn top(&self) -> &Path {
        &self.vault.repo_root
    }

    /// The commit, once the branch is at it. One that somebody moved meanwhile stays as it is.
    fn land(
        &self,
        message: &str,
        changed: &[Changed<'_>],
        before_landing: impl FnOnce(),
    ) -> Result<String, CommitStop> {
        let base = self.base(changed).map_err(refused)?;
        let folder = tempfile::Builder::new()
            .prefix("atlas-recheck-")
            .tempdir()
            .map_err(|error| CommitStop::Refused(error.to_string()))?;
        let apart = Apart::of(folder.path(), self).map_err(refused)?;
        let tree = apart.tree(&base, changed).map_err(refused)?;
        let commit = apart
            .commit(
                &tree,
                &base.parents,
                &with_answered(message, changed, &base),
            )
            .map_err(refused)?;
        before_landing();
        self.require_same_place()?;
        let tip = self.aside.0.as_ref().map(|branch| branch.tip.clone());
        let nothing = "0".repeat(self.head.len());
        let moved = run_git_write(
            self.turn,
            self.top(),
            &[
                "update-ref",
                "--no-deref",
                "-m",
                "recheck",
                REFERENCE,
                &commit,
                tip.as_deref().unwrap_or(&nothing),
            ],
        )
        .map_err(refused)?;
        if moved.success {
            Ok(commit)
        } else {
            Err(refused(moved.stderr))
        }
    }

    fn require_same_place(&self) -> Result<(), CommitStop> {
        let place = commit_place(self.top()).map_err(refused)?;
        if let Some(hold) = place.hold {
            return Err(CommitStop::Held(hold));
        }
        if place.default_tip.as_deref() != Some(self.head) {
            return Err(CommitStop::HeadMoved);
        }
        Ok(())
    }

    fn base(&self, changed: &[Changed<'_>]) -> Result<Base, String> {
        let anew = Base {
            parents: vec![self.head.to_string()],
            tree_of: self.head.to_string(),
            carried: Vec::new(),
            names_carried: false,
        };
        let Some(branch) = self
            .aside
            .0
            .as_ref()
            .filter(|branch| !branch.runs.is_empty())
        else {
            return Ok(anew);
        };
        if branch.has_others_below {
            // Whoever merges this branch would bring back what the person took off the default one.
            return Ok(Base {
                carried: carried(branch, changed),
                names_carried: true,
                ..anew
            });
        }
        if is_ancestor(self.top(), self.head, &branch.tip)? {
            return Ok(Base {
                parents: vec![branch.tip.clone()],
                tree_of: branch.tip.clone(),
                ..anew
            });
        }
        if !branch.has_text_head_lacks() {
            return Ok(anew);
        }
        Ok(Base {
            parents: vec![branch.tip.clone(), self.head.to_string()],
            carried: carried(branch, changed),
            ..anew
        })
    }
}

fn carried(branch: &AsideBranch, changed: &[Changed<'_>]) -> Vec<Carried> {
    let mut answers = branch.answers();
    for document in changed {
        answers.remove(&*as_one_name(&document.path));
    }
    let standing = answers.into_iter().filter_map(|(path, answer)| {
        let differs = branch.differing.get(&path)?;
        Some(Carried {
            path: differs.path.clone(),
            stored: Stored {
                mode: differs.at_head.mode.clone(),
                id: differs.at_tip.id.clone(),
            },
            answered_on: differs.at_head.id.clone(),
            answer,
        })
    });
    let mut standing: Vec<_> = standing.collect();
    standing.sort_unstable_by(|a, b| a.path.cmp(&b.path));
    standing
}

fn with_answered(message: &str, changed: &[Changed<'_>], base: &Base) -> String {
    let named = changed.iter().map(|document| {
        let rewords = matches!(document.change, Change::Answers { rewords: true, .. });
        let begins = if rewords { REWORDED } else { ANSWERED };
        format!("{begins}{} {}\n", document.answered_on, document.path)
    });
    let carried = base.carried.iter().filter(|_| base.names_carried);
    let kept = carried.map(|carried| {
        let Answer {
            commit,
            committed_at,
            rewords,
        } = &carried.answer;
        let begins = if *rewords { KEPT_REWORDED } else { KEPT };
        let (answered_on, path) = (&carried.answered_on, &carried.path);
        format!("{begins}{commit} {committed_at} {answered_on} {path}\n")
    });
    let lines: String = named.chain(kept).collect();
    format!("{}\n\n{lines}", message.trim_end())
}

fn refused(error: impl AsRef<str>) -> CommitStop {
    CommitStop::Refused(short_detail(error.as_ref()))
}

/// The files of `paths` at `revision`, by [`as_one_name`], each with its name there.
fn stored_at(
    top: &Path,
    revision: &str,
    paths: &[&str],
) -> Result<HashMap<String, (String, Stored)>, String> {
    let args = [&["ls-tree", "-z", "--full-tree", revision, "--"], paths].concat();
    let out = run_git(top, &args)?;
    if !out.success {
        return Err(short_detail(&out.stderr));
    }
    // `<mode> <type> <id>`, a tab, and the name.
    let entry = |line: &str| {
        let (facts, path) = line.split_once('\t')?;
        let mut facts = facts.split(' ');
        let (mode, _, id) = (facts.next()?, facts.next()?, facts.next()?);
        let stored = Stored {
            mode: mode.to_string(),
            id: id.to_string(),
        };
        Some((as_one_name(path).into_owned(), (path.to_string(), stored)))
    };
    Ok(out.stdout.split('\0').filter_map(entry).collect())
}

/// An index and a working tree of this commit alone.
struct Apart<'a> {
    making: &'a Making<'a>,
    folder: PathBuf,
}

impl<'a> Apart<'a> {
    fn of(folder: &Path, making: &'a Making<'a>) -> Result<Self, String> {
        let folder = confined_files::real_path(folder).map_err(|error| error.to_string())?;
        fs::create_dir(folder.join("tree")).map_err(|error| error.to_string())?;
        Ok(Self { making, folder })
    }

    fn git(&self, args: &[&str], stdin: &str) -> Result<String, String> {
        let out: GitOutput = run_git_write_on_index(
            self.making.turn,
            self.making.top(),
            args,
            &self.folder.join("index"),
            stdin.as_bytes(),
            &[],
        )?;
        if out.success() {
            Ok(out.stdout_text().trim().to_string())
        } else {
            Err(out.stderr_text())
        }
    }

    fn tree(&self, base: &Base, changed: &[Changed<'_>]) -> Result<String, String> {
        self.git(&["read-tree", &base.tree_of], "")?;
        let line = |path: &str, mode: &str, id: &str| format!("{mode} {id}\t{path}\0");
        let mut entries: String = base
            .carried
            .iter()
            .map(|carried| line(&carried.path, &carried.stored.mode, &carried.stored.id))
            .collect();
        let mut added = Vec::new();
        for document in changed {
            match document.change {
                Change::Answers { text, .. } => {
                    self.lay_out(&document.path, text)
                        .map_err(|error| format!("{}: {error}", document.path))?;
                    added.push(document.path.as_str());
                }
                // Over `HEAD`'s own files the answer is gone already.
                Change::TakesBack if base.tree_of == self.making.head => {}
                Change::TakesBack => {
                    entries += &line(&document.path, &document.mode, &document.answered_on);
                }
            }
        }
        if !entries.is_empty() {
            self.git(&["update-index", "-z", "--index-info"], &entries)?;
        }
        if !added.is_empty() {
            let own = succeeded(self.making.top(), &["rev-parse", "--absolute-git-dir"])?;
            // Both, so that Git also knows the repository from inside the folder.
            let repository = format!("--git-dir={}", own.trim_end_matches(['\n', '\r']));
            let tree = format!("--work-tree={}", self.folder.join("tree").display());
            self.git(
                &[&[&*repository, &tree, "add", "--"], added.as_slice()].concat(),
                "",
            )?;
        }
        self.git(&["write-tree"], "")
    }

    /// Writes `text` where Git adds it from, with the rights of the person's file and beside the
    /// attributes that hold for it.
    fn lay_out(&self, path: &str, text: &str) -> std::io::Result<()> {
        let (top, tree) = (self.making.top(), self.folder.join("tree"));
        let file = tree.join(path);
        if let Some(folder) = file.parent() {
            fs::create_dir_all(folder)?;
        }
        fs::write(&file, text)?;
        fs::set_permissions(&file, fs::symlink_metadata(top.join(path))?.permissions())?;
        for folder in Path::new(path).ancestors().skip(1) {
            let attributes = folder.join(GIT_ATTRIBUTES);
            let (own, copy) = (top.join(&attributes), tree.join(&attributes));
            if !copy.exists() && fs::symlink_metadata(&own).is_ok_and(|found| found.is_file()) {
                fs::copy(own, copy)?;
            }
        }
        Ok(())
    }

    /// The commit alone, which nothing names yet. `commit-tree` signs only when told to, so a person
    /// who signs commits has this one signed too.
    fn commit(&self, tree: &str, parents: &[String], message: &str) -> Result<String, String> {
        let top = self.making.top();
        let file = self.folder.join("message");
        fs::write(&file, message).map_err(|error| error.to_string())?;
        let file = file.to_string_lossy();
        let signs = run_git(top, &["config", "--type=bool", "--get", "commit.gpgSign"])?;
        let mut args = vec![
            "-c",
            "user.useConfigOnly=true",
            "-c",
            "i18n.commitEncoding=UTF-8",
            "commit-tree",
        ];
        if signs.stdout.trim() == "true" {
            args.push("-S");
        }
        args.extend(parents.iter().flat_map(|parent| ["-p", parent]));
        args.extend(["-F", &file, tree]);
        let made = run_git_with_deadline(
            self.making.turn,
            top,
            &args,
            self.making.vault.commit_deadline,
        )?;
        if made.success {
            Ok(made.stdout.trim().to_string())
        } else {
            Err(made.stderr)
        }
    }
}
