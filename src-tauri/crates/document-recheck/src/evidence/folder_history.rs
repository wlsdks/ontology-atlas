//! What the history and the working tree say of one folder's notes and of the code they cite, in
//! one read of the repository around it and of each connected code folder: the dates `kept_dates` holds, walked only for paths not dated yet, and the notes that
//! changed since their last commit. The answers made of it are `folder-answers`'s.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use confined_files::{FileStamp, now_nanoseconds};
use folder_answers::evidence::{CodeFacts, CodeSource, GitFacts};
use hardened_git::{CommitId, GitReadError, RepoPath, Repository};
use source_scan::{
    DATING_WINDOW_COMMITS, EvidenceRequest, MAX_EVIDENCE_PAIRS, PathDate, WantedPath,
    read_path_dates,
};
use vault_validation::{CodeBaselines, EvidencePair, PathChange, is_same_code};

use super::super::code_sources::CodeSources;
use super::super::kept_dates::{DatesUnder, KeptDates, Walk};
use super::super::recheck::aside::{answers_here, as_one_name};
use super::super::repo::{repository_around, text_of, vault_pathspec};
use super::super::runner::hardened_repository;
use super::answered_aside::Answered;
use super::checked_code::{Asked, Dated};
use super::text::read_text_pairs;
use super::{EvidencePlaces, MAX_ASKED_PATHS, PathLastChange, WorkingFiles, is_document};
use atlas_contract::coded_error::coded;
use granted_vault::GrantedVault;
use shown_changes::changes::get_folder_changes;

#[cfg(test)]
mod kept_reads_tests;
#[cfg(test)]
mod tests;

/// How often history may move under one read, as in a rebase, before the read is given up.
const MAX_ATTEMPTS: usize = 4;

/// One folder's history as it stood while it was read.
pub struct FolderHistory {
    pub facts: GitFacts,
    /// By source, as `facts.code`; `None` for a connected folder that cannot be read.
    code: Vec<Option<CodeHistory>>,
}

/// The history of the repository one source's code is in.
struct CodeHistory {
    repo_root: PathBuf,
    /// Where the folder's notes stand in it; `None` in a repository they only cite.
    notes_below: Option<RepoPath>,
    /// What `kept_dates` knows it by; `None` when nothing read under it may be kept.
    history: Option<u64>,
}

fn walk_dates(
    repository: &Repository,
    from: &CommitId,
    wanted: &[WantedPath],
) -> Result<Vec<PathDate>, GitReadError> {
    read_path_dates(repository, Some(from), wanted, DATING_WINDOW_COMMITS)
}

/// What the connected folder `source` says of `paths`, and from which of its commits the documents
/// of `facts` are compared. `None` when its history moved under every attempt.
fn connected_history(
    kept: &KeptDates,
    source: CodeSource,
    paths: &[String],
    facts: &GitFacts,
) -> Result<Option<(CodeFacts, Option<CodeHistory>)>, String> {
    let mut code = CodeFacts {
        source,
        cited: HashMap::new(),
        baselines: Some(CodeBaselines::default()),
        is_cut_short: false,
    };
    if !code.source.reached || paths.is_empty() {
        return Ok(Some((code, None)));
    }
    let places = EvidencePlaces {
        repo_root: PathBuf::from(&code.source.root),
        vault: None,
    };
    let mut wanted: Vec<WantedPath> = paths
        .iter()
        .filter_map(|raw| EvidencePlaces::code(raw))
        .take(MAX_ASKED_PATHS)
        .collect();
    wanted.sort_unstable_by(|a, b| a.resolved.as_str().cmp(b.resolved.as_str()));
    let repository = hardened_repository(&places.repo_root);
    let mut under = None;
    for _ in 0..MAX_ATTEMPTS {
        under = kept
            .dates_under(&repository, &wanted, &walk_dates)
            .map_err(|error| coded("git-not-runnable", error))?;
        if under.is_some() {
            break;
        }
    }
    let Some(under) = under else {
        return Ok(None);
    };
    for (path, dated) in wanted.iter().zip(&under.dates) {
        let change = places.last_change(path, dated.as_deref());
        code.cited.insert(path.key.clone(), change.into());
    }
    follow_moved(kept, under.history, &repository, &places, &mut code.cited);
    code.is_cut_short = is_cut_short(&repository);
    if let Ok(Some(head)) = repository.head() {
        // Without a baseline a moved file stays moved.
        code.baselines = CodeBaselines::read(&repository, &head, facts.documents.values())
            .ok()
            .or(code.baselines);
    }
    let history = CodeHistory {
        repo_root: places.repo_root,
        notes_below: None,
        history: under.history,
    };
    Ok(Some((code, Some(history))))
}

/// Whether the history begins after the repository's first commit. One small file is read.
fn is_cut_short(repository: &Repository) -> bool {
    repository
        .shallow_commits()
        .is_ok_and(|commits| !commits.is_empty())
}

fn folder_history_by(
    kept: &KeptDates,
    root: &Path,
    documents: &[String],
    (around, cited): (CodeSource, &[String]),
    walk: Walk<'_>,
) -> Result<Option<FolderHistory>, String> {
    let root = text_of(root)?;
    let places = EvidencePlaces::of(root)?;
    let documents = documents.iter().filter_map(|raw| places.document(raw));
    let cited = cited.iter().filter_map(|raw| EvidencePlaces::code(raw));
    let mut wanted: Vec<WantedPath> = documents.chain(cited).take(MAX_ASKED_PATHS).collect();
    // Pages of 512 are cut in this order, so that neighbours, which share folders, are walked together.
    wanted.sort_unstable_by(|a, b| {
        (!is_document(a), a.resolved.as_str()).cmp(&(!is_document(b), b.resolved.as_str()))
    });
    let repository = hardened_repository(&places.repo_root);
    for _ in 0..MAX_ATTEMPTS {
        // Status first: a commit in between leaves a note dated by its file, never by the commit
        // before.
        let uncommitted = uncommitted_documents(&places, root);
        let under = kept
            .dates_under(&repository, &wanted, walk)
            .map_err(|error| coded("git-not-runnable", error))?;
        if let Some(under) = under {
            let mut read = places.history(&wanted, &under, uncommitted, around);
            for code in &mut read.facts.code {
                follow_moved(kept, under.history, &repository, &places, &mut code.cited);
                code.is_cut_short = is_cut_short(&repository);
            }
            return Ok(Some(read));
        }
    }
    Ok(None)
}

/// Tells of each cited file that commits moved what is true of it where it stands now. One that is
/// not there either, and every one when Git cannot say, stays gone.
fn follow_moved(
    kept: &KeptDates,
    history: Option<u64>,
    repository: &Repository,
    places: &EvidencePlaces,
    cited: &mut HashMap<String, PathChange>,
) {
    let gone: Vec<(String, RepoPath)> = cited
        .iter()
        .filter(|(_, change)| !change.exists && change.last_commit.is_some())
        .filter_map(|(path, _)| Some((path.clone(), RepoPath::new(path)?)))
        .collect();
    let Some(history) = history.filter(|_| !gone.is_empty()) else {
        return;
    };
    let asked: Vec<_> = gone.iter().map(|(_, asked)| asked.clone()).collect();
    let moves = match kept.moves(history, repository, &asked) {
        Ok(moves) => moves,
        Err(error) => {
            log::info!("moved files are not followed: {error}");
            return;
        }
    };
    for (path, left) in gone {
        let Some(found) = moves.get(&left) else {
            continue;
        };
        let now = found.later_names.last();
        let Some(now) = now.and_then(|now| EvidencePlaces::code(now.as_str())) else {
            continue;
        };
        let change: PathChange = places.last_change(&now, Some(&found.dated)).into();
        if change.exists {
            let later_names = found.later_names.iter();
            let later_names = later_names.map(|name| name.as_str().to_string()).collect();
            let followed = PathChange {
                later_names,
                ..change
            };
            cited.insert(path, followed);
        }
    }
}

/// The paths under the folder that differ from the last commit, or may: one Git could not compare
/// has no date a commit can vouch for. `None` when Git could not say.
pub(super) fn uncommitted_documents(
    places: &EvidencePlaces,
    root: &str,
) -> Option<HashSet<String>> {
    let vault_dir = GrantedVault::named_or_code(root).ok()?;
    let pathspec = vault_pathspec(&places.repo_root, &vault_dir);
    let read = get_folder_changes(&places.repo_root, &pathspec).ok()?;
    let vault = places.vault.as_ref()?;
    let below = |path: &str| -> Option<String> {
        if *vault == RepoPath::root() {
            return Some(path.to_string());
        }
        let rest = path.strip_prefix(vault.as_str())?.strip_prefix('/')?;
        Some(rest.to_string())
    };
    let changed = read.rows.iter().map(|row| &row.path);
    let differing = changed.chain(&read.uncompared);
    Some(differing.filter_map(|path| below(path)).collect())
}

/// A cited path as Git's names are compared with it.
fn one_name(cited: &str) -> Option<String> {
    let path = RepoPath::new(cited)?;
    Some(as_one_name(path.as_str()).into_owned())
}

impl EvidencePlaces {
    fn history(
        &self,
        wanted: &[WantedPath],
        under: &DatesUnder,
        uncommitted: Option<HashSet<String>>,
        around: CodeSource,
    ) -> FolderHistory {
        let mut cited = HashMap::new();
        let mut facts = GitFacts {
            uncommitted,
            ..GitFacts::default()
        };
        for (path, dated) in wanted.iter().zip(&under.dates) {
            if is_document(path) {
                // The held folder has just read it, so the disk is not asked again.
                let change = PathChange {
                    exists: true,
                    is_dir: false,
                    last_changed_at: dated.as_ref().map(|commit| commit.committed_at.clone()),
                    last_commit: dated
                        .as_ref()
                        .map(|commit| commit.commit.as_str().to_string()),
                    later_names: Vec::new(),
                    differs_from_check: None,
                };
                facts.documents.insert(path.key.clone(), change);
            } else {
                let change = self.last_change(path, dated.as_deref());
                cited.insert(path.key.clone(), change.into());
            }
        }
        facts.code.push(CodeFacts {
            source: around,
            cited,
            baselines: None,
            is_cut_short: false,
        });
        FolderHistory {
            facts,
            code: vec![Some(CodeHistory {
                repo_root: self.repo_root.clone(),
                notes_below: self.vault.clone(),
                history: under.history,
            })],
        }
    }
}

impl From<PathLastChange> for PathChange {
    fn from(change: PathLastChange) -> Self {
        Self {
            exists: change.exists,
            is_dir: change.is_dir,
            last_changed_at: change.last_changed_at,
            last_commit: change.last_commit,
            later_names: Vec::new(),
            differs_from_check: None,
        }
    }
}

impl FolderHistory {
    /// Whether anything was read from the repository at `root`.
    pub(crate) fn is_of(&self, root: &Path) -> bool {
        let read = self.code.iter().flatten();
        read.into_iter().any(|code| code.repo_root == root)
    }

    /// Where the folder's notes stand in the repository at `root`.
    pub(crate) fn notes_below(&self, root: &Path) -> Option<&RepoPath> {
        let read = self.code.iter().flatten();
        let mut here = read.filter(|code| code.repo_root == root);
        here.find_map(|code| code.notes_below.as_ref())
    }

    /// By repository, the paths asked as code.
    pub(crate) fn cited(&self) -> impl Iterator<Item = (PathBuf, HashSet<RepoPath>)> {
        let sources = self.facts.code.iter().zip(&self.code);
        sources.filter_map(|(facts, history)| {
            let asked = facts.cited.keys();
            let asked = asked.filter_map(|raw| Some(EvidencePlaces::code(raw)?.resolved));
            Some((history.as_ref()?.repo_root.clone(), asked.collect()))
        })
    }

    /// Dates `documents`, paths under the granted folder `root`, and `cited`: per source, the paths
    /// cited in it. The first source is the repository around `root`. `None` when history moved under
    /// every attempt. Fails for a folder in no repository and a computer without Git. The code around
    /// a document is judged against its last check, where that is known.
    pub fn read(
        kept: &KeptDates,
        root: &Path,
        documents: &[String],
        cited: Vec<(CodeSource, Vec<String>)>,
    ) -> Result<Option<Self>, String> {
        let mut cited = cited.into_iter();
        let Some((around, paths)) = cited.next() else {
            return Err(coded("vault-path-unresolvable", ""));
        };
        let Some(mut read) =
            folder_history_by(kept, root, documents, (around, &paths), &walk_dates)?
        else {
            return Ok(None);
        };
        read.compare_with_checks(kept, root)?;
        for (source, paths) in cited {
            let Some((code, history)) = connected_history(kept, source, &paths, &read.facts)?
            else {
                return Ok(None);
            };
            read.facts.code.push(code);
            read.code.push(history);
        }
        Ok(Some(read))
    }

    /// When the notes themselves last changed, whatever code they cite and whatever was answered aside.
    pub fn of_notes(
        kept: &KeptDates,
        root: &Path,
        documents: &[String],
    ) -> Result<Option<Self>, String> {
        let around = CodeSources::around(&repository_around(root)?);
        folder_history_by(kept, root, documents, (around, &[]), &walk_dates)
    }

    /// Dates each document answered aside by its answer, and has the code of each document whose last
    /// check is known as a commit compared with that commit.
    fn compare_with_checks(&mut self, kept: &KeptDates, root: &Path) -> Result<(), String> {
        let (Some(Some(around)), Some(code)) = (self.code.first(), self.facts.code.first()) else {
            return Ok(());
        };
        let (top, history) = (&around.repo_root, around.history);
        let vault = GrantedVault::named_or_code(text_of(root)?)?;
        let places = EvidencePlaces::around(top.clone(), &vault);
        let (Some(folder), Some(history), Some(uncommitted)) = (
            places.vault.clone(),
            history,
            self.facts.uncommitted.as_ref(),
        ) else {
            return Ok(());
        };
        let answered = Answered::of(top, &vault, answers_here(top), Some(uncommitted));
        let documents = self.facts.documents.iter();
        let dated = documents.filter_map(|(name, change)| {
            let path = places.document(name)?.resolved;
            let dated_by = CommitId::new(change.last_commit.as_deref()?)?;
            let is_as_committed = !uncommitted.contains(folder.below(&path)?);
            let path = as_one_name(path.as_str()).into_owned();
            is_as_committed.then_some((name, Dated { path, dated_by }))
        });
        let dated: HashMap<&String, Dated> = dated.collect();
        let cited = code.cited.iter().flat_map(|(path, change)| {
            let now = change.later_names.iter();
            std::iter::once(path).chain(now)
        });
        let cited: HashSet<String> = cited.filter_map(|path| one_name(path)).collect();
        let compared = kept.with_checks(history, |head, checks| {
            let asked = Asked {
                top,
                head,
                vault: &folder,
            };
            checks.read_marks(asked, dated.values())?;
            let checked = self.facts.documents.keys().filter_map(|name| {
                let answer = answered.of_path(name);
                let commit = match answer {
                    Some(answer) => CommitId::new(&answer.commit)?,
                    None => checks.checked_at(&dated.get(name)?.path)?.clone(),
                };
                Some((name.clone(), commit, answer.cloned()))
            });
            let checked: Vec<_> = checked.collect();
            let commits = checked.iter().map(|(_, commit, _)| commit.clone());
            checks.read_since(asked, &commits.collect(), cited)?;
            let compared = checked.into_iter().map(|(name, commit, answer)| {
                let since = checks.since(&commit).map(Arc::clone);
                (name, commit, answer, since)
            });
            Ok::<Vec<_>, String>(compared.collect())
        });
        let compared = match compared {
            None => return Ok(()),
            Some(compared) => compared.inspect_err(|error| {
                log::warn!("the code since the last checks could not be read: {error}");
            }),
        };
        for (name, commit, answer, since) in compared.unwrap_or_default() {
            let Some(change) = self.facts.documents.get_mut(&name) else {
                continue;
            };
            if let Some(answer) = &answer {
                change.last_changed_at = Some(answer.committed_at.clone());
            }
            if answer.is_some() || since.is_some() {
                change.last_commit = Some(commit.as_str().to_string());
                change.differs_from_check = since;
            }
        }
        Ok(())
    }

    /// Per source, the `moved` pairs whose file differs only in comments, imports or layout from
    /// the commit its note is compared from.
    pub fn unchanged(
        &self,
        kept: &KeptDates,
        moved: Vec<Vec<EvidencePair>>,
    ) -> Vec<HashSet<EvidencePair>> {
        moved
            .into_iter()
            .zip(self.facts.code.iter().zip(&self.code))
            .map(|(moved, (facts, history))| {
                let history = history.as_ref();
                history.map_or_else(HashSet::new, |history| {
                    history.unchanged(kept, facts, moved)
                })
            })
            .collect()
    }
}

impl CodeHistory {
    /// A pair read before is read again only when its file changed or history moved; one that
    /// cannot be read stays moved.
    fn unchanged(
        &self,
        kept: &KeptDates,
        facts: &CodeFacts,
        moved: Vec<EvidencePair>,
    ) -> HashSet<EvidencePair> {
        let disk = WorkingFiles::of(&self.repo_root);
        let mut unchanged = HashSet::new();
        // Each pair as its note has it, and with the commit of this repository it is read at.
        let mut unread: Vec<(EvidencePair, EvidencePair, Option<FileStamp>)> = Vec::new();
        for pair in moved {
            let Some(commit) = facts.compared_from(&pair.0) else {
                continue;
            };
            let read_at = (commit.to_string(), pair.1.clone());
            // Stamped before the file is read: a write in between gives another stamp.
            let now = facts.name_now(&pair.1);
            let stamp = RepoPath::new(now).and_then(|path| disk.stamp_at(&path, now_nanoseconds()));
            let known = self
                .history
                .zip(stamp)
                .and_then(|(history, stamp)| kept.verdict(history, &read_at, stamp));
            match known {
                Some(true) => {
                    unchanged.insert(pair);
                }
                Some(false) => {}
                None => unread.push((pair, read_at, stamp)),
            }
        }
        let mut verdicts = Vec::new();
        for chunk in unread.chunks(MAX_EVIDENCE_PAIRS) {
            let requests: Vec<EvidenceRequest<'_>> = chunk
                .iter()
                .map(|(_, (commit, path), _)| EvidenceRequest {
                    path,
                    commit,
                    later_names: facts.later_names(path),
                })
                .collect();
            for ((pair, read_at, stamp), reading) in chunk
                .iter()
                .zip(read_text_pairs(&self.repo_root, &requests))
            {
                let (Some(before), Some(after)) = (reading.before, reading.after) else {
                    continue;
                };
                let is_unchanged = is_same_code(&pair.1, &before, &after);
                if is_unchanged {
                    unchanged.insert(pair.clone());
                }
                if let Some(stamp) = *stamp {
                    verdicts.push((read_at.clone(), stamp, is_unchanged));
                }
            }
        }
        if let Some(history) = self.history {
            kept.keep_verdicts(history, verdicts);
        }
        unchanged
    }
}
