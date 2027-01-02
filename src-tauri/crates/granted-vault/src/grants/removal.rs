//! Taking folders off the app's list, in the two records of what the person granted. A grant taken here
//! lasts until Atlas quits.

use std::collections::{HashMap, HashSet};
use std::io;
use std::path::{Path, PathBuf};

use ::confined_files::{StoredError, StoredRecord};

use super::left_the_list::{Listed, RemovalId, Took};
use super::narrowing::{ListedBy, ListedFolder, Narrowing, TakenOff, covers, newer_list_may_grant};
use super::record::{change_record, read_record};
use super::{Registry, comparable, log_not_saved, repo_root_of, with_registry, within};

/// What a removal changed in both records.
#[derive(Debug, Default)]
pub(crate) struct Forgotten {
    vaults: Narrowing,
    sources: Narrowing,
    /// Whether a root the person chose granted a removed folder.
    pub(crate) is_known: bool,
    removal: Option<RemovalId>,
}

/// What [`forget_everything`] took out.
#[derive(Debug)]
pub(crate) struct EveryGrant {
    /// By the file that held them.
    recorded: Vec<(PathBuf, HashSet<PathBuf>)>,
    unrecorded_vaults: HashSet<PathBuf>,
    unrecorded_sources: HashSet<PathBuf>,
    missing: HashSet<PathBuf>,
    picked: HashSet<PathBuf>,
    removal: RemovalId,
}

impl Registry {
    /// Takes what [`TakenOff`] says out of both records, each read as it stands now and saved once.
    /// Fails with nothing changed.
    fn forget(&mut self, off: &TakenOff) -> Result<Forgotten, StoredError> {
        let Some(store) = self.store.clone() else {
            return Ok(Forgotten::default());
        };
        let waited = holds_a_removed(&self.unrecorded_vaults, off);
        let mut waiting = off.vaults(paths(&self.unrecorded_vaults));
        let record = read_record(&store)?;
        if matches!(record, StoredRecord::Newer) {
            waiting.apply(&mut self.unrecorded_vaults);
            // This build cannot take a folder off that list, only its own choice beside it.
            let may_grant = |place: &Path| newer_list_may_grant(&store, place);
            if !waited || off.removed.iter().any(|folder| may_grant(&folder.place)) {
                return Err(StoredError::WrittenByNewerAtlas);
            }
            return Ok(Forgotten {
                sources: self.forget_sources(off)?,
                vaults: waiting,
                is_known: true,
                removal: None,
            });
        }
        let mut change = Narrowing::default();
        let mut is_known = waited || holds_a_removed(&self.missing, off);
        if let StoredRecord::Own(roots) = &record {
            change = off.vaults(roots.iter().map(Path::new));
            is_known |= roots
                .iter()
                .any(|root| off.holds_a_removed(Path::new(root)));
        }
        let sources = self.forget_sources(off)?;
        let before = self.unrecorded_vaults.clone();
        waiting.apply(&mut self.unrecorded_vaults);
        if !change.taken.is_empty() {
            let saved = change_record(&store, &self.unrecorded_vaults, |roots| {
                change = off.vaults(roots.iter().map(Path::new));
                change.apply_to(roots);
            });
            if let Err(why) = saved {
                self.unrecorded_vaults = before;
                log_not_saved("code", self.put_back_sources(&sources));
                return Err(why);
            }
            self.unrecorded_vaults.clear();
        }
        off.vaults(paths(&self.missing)).apply(&mut self.missing);
        change.taken.append(&mut waiting.taken);
        change.added.append(&mut waiting.added);
        Ok(Forgotten {
            vaults: change,
            sources,
            is_known,
            removal: None,
        })
    }

    /// The part of [`Self::forget`] for picked code folders. This build takes nothing off a newer
    /// Atlas's list of them, nor off a damaged one.
    fn forget_sources(&mut self, off: &TakenOff) -> Result<Narrowing, StoredError> {
        let mut change = off.sources(paths(&self.unrecorded_sources));
        let mut unrecorded = self.unrecorded_sources.clone();
        change.apply(&mut unrecorded);
        if let Some(store) = &self.source_store
            && let StoredRecord::Own(roots) = read_record(store)?
        {
            let mut recorded = off.sources(roots.iter().map(Path::new));
            if !recorded.taken.is_empty() {
                change_record(store, &unrecorded, |roots| {
                    recorded = off.sources(roots.iter().map(Path::new));
                    recorded.apply_to(roots);
                })?;
                unrecorded.clear();
            }
            change.taken.append(&mut recorded.taken);
        }
        self.unrecorded_sources = unrecorded;
        Ok(change)
    }

    fn put_back_sources(&mut self, change: &Narrowing) -> Result<(), StoredError> {
        if change.taken.is_empty() {
            return Ok(());
        }
        change.reversed().apply(&mut self.unrecorded_sources);
        self.persist_sources()
    }

    /// Undoes [`Self::forget`]; what a record cannot take waits for the next save.
    fn put_back(&mut self, change: &Forgotten) -> Result<(), StoredError> {
        if let Some(removal) = change.removal {
            self.removal_did_not_stand(removal);
        }
        let sources = self.put_back_sources(&change.sources);
        let back = change.vaults.reversed();
        back.apply(&mut self.unrecorded_vaults);
        self.missing.retain(|root| !back.taken.contains(root));
        let gone = |root: &&PathBuf| ::confined_files::real_path(root).is_err();
        self.missing.extend(back.added.iter().filter(gone).cloned());
        if let Some(store) = self.store.clone() {
            change_record(&store, &self.unrecorded_vaults, |roots| {
                back.apply_to(roots);
            })?;
            self.unrecorded_vaults.clear();
        }
        sources
    }

    /// Takes everything out of both records, also what no row shows. Fails with nothing changed.
    fn forget_everything(&mut self) -> Result<EveryGrant, StoredError> {
        let mut held = Vec::new();
        for store in [&self.source_store, &self.store].into_iter().flatten() {
            let roots = match read_record(store)? {
                StoredRecord::Newer => return Err(StoredError::WrittenByNewerAtlas),
                StoredRecord::Own(roots) if roots.is_empty() => continue,
                StoredRecord::Absent => continue,
                StoredRecord::Own(roots) => roots.iter().map(PathBuf::from).collect(),
                StoredRecord::Damaged(_) => HashSet::new(),
            };
            held.push((store.clone(), roots));
        }
        let mut emptied: Vec<&(PathBuf, HashSet<PathBuf>)> = Vec::new();
        for entry in &held {
            if let Err(why) = change_record(&entry.0, &HashSet::new(), Vec::clear) {
                for (store, roots) in emptied {
                    log_not_saved("listed", change_record(store, roots, |_| {}));
                }
                return Err(why);
            }
            emptied.push(entry);
        }
        Ok(EveryGrant {
            recorded: held,
            unrecorded_vaults: std::mem::take(&mut self.unrecorded_vaults),
            unrecorded_sources: std::mem::take(&mut self.unrecorded_sources),
            missing: std::mem::take(&mut self.missing),
            picked: std::mem::take(&mut self.picked),
            removal: self.note_removal_of_everything(),
        })
    }

    /// Undoes [`Self::forget_everything`], beside what was granted since.
    fn put_back_everything(&mut self, every: EveryGrant) {
        self.removal_did_not_stand(every.removal);
        self.unrecorded_vaults.extend(every.unrecorded_vaults);
        self.unrecorded_sources.extend(every.unrecorded_sources);
        self.missing.extend(every.missing);
        self.picked.extend(every.picked);
        for (store, roots) in every.recorded {
            let saved = change_record(&store, &roots, |_| {});
            if saved.is_err() {
                let waiting = if self.store.as_ref() == Some(&store) {
                    &mut self.unrecorded_vaults
                } else {
                    &mut self.unrecorded_sources
                };
                waiting.extend(roots);
            }
            log_not_saved("listed", saved);
        }
    }
}

fn paths(roots: &HashSet<PathBuf>) -> impl Iterator<Item = &Path> {
    roots.iter().map(PathBuf::as_path)
}

fn holds_a_removed(roots: &HashSet<PathBuf>, off: &TakenOff) -> bool {
    off.removed
        .iter()
        .any(|folder| within(roots, &folder.place))
}

/// Folders taken off the app's list leave both records as [`TakenOff`] says. Fails with nothing
/// changed on the disk: `folder-list-newer` when a newer Atlas wrote the record and it may hold one of
/// them, else `folder-list-not-saved`.
pub(crate) fn forget(off: &TakenOff) -> Result<Forgotten, String> {
    // Finding a repository runs git, so it comes before the registry lock. What left is noted under the
    // same lock as it leaves: until then a chat in it goes on.
    let mut repositories = Repositories::known();
    let recorded = with_registry(|registry| registry.recorded_by_this_build());
    Took::of(&recorded, off, &mut repositories);
    with_registry(|registry| {
        let recorded = registry.recorded_by_this_build();
        let mut forgotten = registry.forget(off)?;
        let took = Took::of(&recorded, off, &mut repositories);
        forgotten.removal = Some(registry.note_removal(took, off.staying));
        Ok(forgotten)
    })
    .map_err(refusal)
}

/// Every recorded grant leaves both records. Fails as [`forget`] does.
pub(crate) fn forget_everything() -> Result<EveryGrant, String> {
    with_registry(Registry::forget_everything).map_err(refusal)
}

/// Records again what [`forget_everything`] took out, as what Atlas keeps of it is still there.
pub(crate) fn put_back_everything(every: EveryGrant) {
    with_registry(|registry| registry.put_back_everything(every));
}

/// Records again what [`forget`] took out, as what Atlas keeps of it is still there.
pub(crate) fn put_back(change: &Forgotten) {
    with_registry(|registry| log_not_saved("listed", registry.put_back(change)));
}

fn refusal(why: StoredError) -> String {
    log::error!("a folder could not be taken off the folder list: {why}");
    match why {
        StoredError::WrittenByNewerAtlas => {
            atlas_contract::coded_error::coded("folder-list-newer", why)
        }
        StoredError::Changed | StoredError::Io(_) => {
            atlas_contract::coded_error::coded("folder-list-not-saved", why)
        }
    }
}

/// What the next launch would restore.
#[derive(Debug, Clone)]
pub(crate) struct Recorded {
    vaults: HashSet<PathBuf>,
    sources: HashSet<PathBuf>,
    container: Option<PathBuf>,
    /// Whether a newer Atlas wrote the record of code folders, which this build then leaves out.
    is_code_newer: bool,
}

/// Why nobody can say what a launch would restore.
#[derive(Debug)]
pub(crate) enum NotRecorded {
    /// This launch has not read the records yet.
    Starting,
    /// A newer Atlas wrote the list, and this build takes nothing off it.
    Newer,
    Unreadable(io::Error),
}

impl Registry {
    fn read_recorded(&self) -> Result<Recorded, NotRecorded> {
        let read = |store: &Option<PathBuf>, unrecorded: &HashSet<PathBuf>| {
            let mut roots = unrecorded.clone();
            if let Some(store) = store {
                match read_record(store).map_err(NotRecorded::Unreadable)? {
                    StoredRecord::Own(own) => roots.extend(own.iter().map(PathBuf::from)),
                    StoredRecord::Newer => return Err(NotRecorded::Newer),
                    StoredRecord::Absent | StoredRecord::Damaged(_) => {}
                }
            }
            Ok(roots)
        };
        let vaults = read(&self.store, &self.unrecorded_vaults)?;
        let (sources, is_code_newer) = match read(&self.source_store, &self.unrecorded_sources) {
            Err(NotRecorded::Newer) => (self.unrecorded_sources.clone(), true),
            told => (told?, false),
        };
        Ok(Recorded {
            vaults,
            sources,
            container: self.container.clone(),
            is_code_newer,
        })
    }

    /// Of a list that this build cannot read nothing is granted, but what waits beside it.
    fn recorded_by_this_build(&self) -> Recorded {
        self.read_recorded().unwrap_or_else(|_| Recorded {
            vaults: self.unrecorded_vaults.clone(),
            sources: self.unrecorded_sources.clone(),
            container: self.container.clone(),
            is_code_newer: true,
        })
    }
}

/// Both records as they stand now, with what waits for the next save.
pub(crate) fn recorded() -> Result<Recorded, NotRecorded> {
    with_registry(|registry| {
        if !registry.is_read {
            return Err(NotRecorded::Starting);
        }
        registry.read_recorded()
    })
}

impl Recorded {
    /// These records once `off` is taken out of them.
    pub(crate) fn after(&self, off: &TakenOff) -> Self {
        let mut after = self.clone();
        off.vaults(paths(&self.vaults)).apply(&mut after.vaults);
        off.sources(paths(&self.sources)).apply(&mut after.sources);
        after
    }

    /// Records `places` too, as rows that a choice granted until it left.
    pub(crate) fn keep(&mut self, places: Vec<PathBuf>) {
        self.vaults.extend(places);
    }

    /// The roots of these records that are not in `after`, but those a removed folder lay in.
    pub(crate) fn code_let_go<'a>(
        &'a self,
        after: &'a Self,
        off: &'a TakenOff,
    ) -> impl Iterator<Item = &'a Path> {
        let vaults = self
            .vaults
            .difference(&after.vaults)
            .filter(|root| !off.holds_a_removed(root));
        vaults
            .chain(self.sources.difference(&after.sources))
            .map(PathBuf::as_path)
    }

    /// The roots of these records that are not in `after` and that a removed folder lay in.
    pub(crate) fn around_removed<'a>(
        &'a self,
        after: &'a Self,
        off: &'a TakenOff,
    ) -> impl Iterator<Item = &'a Path> {
        let gone = self.vaults.difference(&after.vaults);
        gone.filter(|root| off.holds_a_removed(root))
            .map(PathBuf::as_path)
    }

    /// Whether a launch with these records lets Atlas read `code`: by a root, or by the repository
    /// that a recorded vault lives in, which `repositories` remembers.
    pub(crate) fn lets_read(&self, code: &Path, repositories: &mut Repositories) -> bool {
        let roots = paths(&self.vaults).chain(paths(&self.sources));
        covers(roots.chain(self.container.as_deref()), code)
            || paths(&self.vaults).any(|vault| {
                repositories
                    .around(vault)
                    .is_some_and(|repository| ::confined_files::is_within(&repository, code))
            })
    }

    /// What these records list beside `folders`. Every launch grants the app's own folder, so of what
    /// lies in it only the rows are listed.
    pub(super) fn listed<'a>(
        &self,
        folders: impl IntoIterator<Item = &'a ListedFolder>,
        repositories: &mut Repositories,
    ) -> Listed {
        let stands_by_itself = |folder: &&ListedFolder| match folder.by {
            ListedBy::Row => covers(self.container.as_deref(), &folder.place),
            ListedBy::Choice => true,
            ListedBy::RowOfChoices => false,
        };
        let named = folders.into_iter().filter(stands_by_itself);
        let named = named.map(|folder| comparable(&folder.place).to_path_buf());
        let around = paths(&self.vaults).filter_map(|vault| repositories.around(vault));
        let around: Vec<PathBuf> = around.collect();
        Listed {
            vaults: self.vaults.iter().cloned().chain(named).collect(),
            code: self.sources.iter().cloned().chain(around).collect(),
        }
    }

    /// How many folders these records hold; `None` when a newer Atlas wrote one of them.
    pub(crate) fn count(&self) -> Option<usize> {
        (!self.is_code_newer).then(|| self.vaults.union(&self.sources).count())
    }
}

/// The repository around each vault asked about, found once.
#[derive(Default)]
pub(crate) struct Repositories {
    found: HashMap<PathBuf, Option<PathBuf>>,
    /// As each vault was granted; the disk may have changed since.
    at_its_grant: HashMap<PathBuf, PathBuf>,
}

impl Repositories {
    /// One that a grant of this run found, and that is still there, needs no search.
    pub(crate) fn known() -> Self {
        Self {
            found: HashMap::new(),
            at_its_grant: with_registry(|registry| registry.repositories.clone()),
        }
    }

    fn around(&mut self, vault: &Path) -> Option<PathBuf> {
        let search = || {
            let nearest = (vault.ancestors()).find(|folder| folder.join(".git").exists())?;
            let known = self.at_its_grant.get(vault);
            if let Some(known) = known.filter(|known| *known == nearest) {
                return Some(known.clone());
            }
            repo_root_of(vault).map(|around| comparable(&around).to_path_buf())
        };
        (self.found.entry(vault.to_path_buf()))
            .or_insert_with(search)
            .clone()
    }
}
