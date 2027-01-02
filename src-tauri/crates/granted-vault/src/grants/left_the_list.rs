//! Which folders left the list in this run. A grant lasts until Atlas quits, so a conversation that was open
//! as its folder left asks here before each step.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use super::narrowing::{ListedFolder, TakenOff, covers, place_of};
use super::removal::{Recorded, Repositories};
use super::{Registry, comparable, is_source_granted, with_registry};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Default)]
pub(crate) struct RemovalId(u64);

/// The removals of this run that stand, in their order.
#[derive(Default)]
pub(super) struct Removals {
    next: RemovalId,
    stand: Vec<Removal>,
    documents: GrantedBefore,
    code: GrantedBefore,
}

/// The removal that comes next as each root was granted last.
#[derive(Default)]
struct GrantedBefore(HashMap<PathBuf, RemovalId>);

impl GrantedBefore {
    fn covers_since(&self, last: RemovalId, place: &Path) -> bool {
        let since = self.0.iter().filter(|(_, at)| **at > last);
        covers(since.map(|(root, _)| root.as_path()), place)
    }
}

impl Removals {
    pub(super) fn opens_anew(&mut self, root: &Path) {
        self.documents.0.insert(root.to_path_buf(), self.next);
    }

    pub(super) fn is_read_anew(&mut self, root: &Path) {
        self.code.0.insert(root.to_path_buf(), self.next);
    }

    fn keeps_vault_off(&self, vault: &Path) -> bool {
        let mut took = self.stand.iter().rev();
        let last = took.find(|removal| removal.took.vault(vault));
        last.is_some_and(|last| !self.documents.covers_since(last.id, vault))
    }

    fn keeps_code_off(&self, code: &Path) -> bool {
        let mut took = self.stand.iter().rev();
        let last = took.find(|removal| removal.took.code(code));
        last.is_some_and(|last| {
            let is_back = |before: &GrantedBefore| before.covers_since(last.id, code);
            !is_back(&self.documents) && !is_back(&self.code)
        })
    }
}

struct Removal {
    id: RemovalId,
    took: Took,
    /// The maps still listed that read code which left, by what they are connected to then.
    maps_without_code: HashSet<PathBuf>,
}

/// What a removal took off the list, which is less than what this run still grants.
#[derive(Debug)]
pub(crate) enum Took {
    Everything,
    Folders(Box<TookFolders>),
}

#[derive(Debug)]
pub(crate) struct TookFolders {
    left: HashSet<PathBuf>,
    before: Listed,
    after: Listed,
}

/// The roots that stand on the list.
#[derive(Debug)]
pub(crate) struct Listed {
    pub(super) vaults: HashSet<PathBuf>,
    /// Picked code folders, and the repositories of the recorded vaults.
    pub(super) code: HashSet<PathBuf>,
}

impl Listed {
    fn opens(&self, place: &Path) -> bool {
        covers(paths(&self.vaults), place)
    }

    fn reads(&self, place: &Path) -> bool {
        self.opens(place) || covers(paths(&self.code), place)
    }
}

impl Took {
    /// What taking `off` off the list that `recorded` holds takes.
    pub(crate) fn of(recorded: &Recorded, off: &TakenOff, repositories: &mut Repositories) -> Self {
        let left: HashSet<PathBuf> = off.places_left().collect();
        let mut before = recorded.listed(off.staying.iter().chain(off.removed), repositories);
        // It had a row, whether or not the records still hold it.
        before.vaults.extend(left.iter().cloned());
        Self::Folders(Box::new(TookFolders {
            left,
            before,
            after: recorded.after(off).listed(off.staying, repositories),
        }))
    }

    fn vault(&self, place: &Path) -> bool {
        match self {
            Self::Everything => true,
            Self::Folders(took) => {
                took.left.contains(place) || took.before.opens(place) && !took.after.opens(place)
            }
        }
    }

    pub(crate) fn code(&self, place: &Path) -> bool {
        match self {
            Self::Everything => true,
            Self::Folders(took) => took.before.reads(place) && !took.after.reads(place),
        }
    }

    pub(crate) fn code_of(&self, map: &ListedFolder) -> bool {
        let code = map.code.likely().iter();
        code.map(|code| comparable(code))
            .any(|code| self.code(code))
    }
}

fn paths(roots: &HashSet<PathBuf>) -> impl Iterator<Item = &Path> {
    roots.iter().map(PathBuf::as_path)
}

impl Registry {
    pub(super) fn note_removal(&mut self, took: Took, staying: &[ListedFolder]) -> RemovalId {
        let maps = staying.iter().filter(|map| took.code_of(map));
        let maps_without_code = maps.map(|map| comparable(&map.place).to_path_buf());
        let removal = Removal {
            id: self.removals.next,
            maps_without_code: maps_without_code.collect(),
            took,
        };
        self.note(removal)
    }

    pub(super) fn note_removal_of_everything(&mut self) -> RemovalId {
        self.note_removal(Took::Everything, &[])
    }

    fn note(&mut self, removal: Removal) -> RemovalId {
        let id = removal.id;
        self.removals.next = RemovalId(id.0 + 1);
        self.removals.stand.push(removal);
        id
    }

    pub(super) fn removal_did_not_stand(&mut self, id: RemovalId) {
        self.removals.stand.retain(|removal| removal.id != id);
    }
}

/// A moment of this run, before which what left the list does not count.
#[derive(Debug, Clone, Copy)]
pub struct ListMoment(RemovalId);

impl ListMoment {
    pub fn now() -> Self {
        with_registry(|registry| Self(registry.removals.next))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OffTheList {
    Vault,
    Code,
}

/// The folders a conversation works in, as they were listed when it was opened.
#[derive(Debug, Clone)]
pub struct FoldersInUse {
    since: ListMoment,
    vault: PathBuf,
    /// But what no grant held then, as no removal can take it.
    code: Vec<PathBuf>,
}

impl FoldersInUse {
    pub fn since(since: ListMoment, vault: &Path, code: impl IntoIterator<Item = PathBuf>) -> Self {
        let at = |folder: &Path| comparable(&place_of(folder)).to_path_buf();
        Self {
            since,
            vault: at(vault),
            code: (code.into_iter().map(|code| at(&code)))
                .filter(|code| is_source_granted(code))
                .collect(),
        }
    }

    /// The one that is off the list now: it left in this run, and the person did not open it again.
    pub fn off_the_list(&self) -> Option<OffTheList> {
        with_registry(|registry| {
            let removals = &registry.removals;
            if removals.keeps_vault_off(&self.vault) {
                return Some(OffTheList::Vault);
            }
            let is_off = self.code.iter().any(|code| removals.keeps_code_off(code));
            is_off.then_some(OffTheList::Code)
        })
    }

    /// Whether the person took one of them off the list since, also where it was put back later.
    /// O(removals since × granted folders), and no disk is read.
    pub fn one_left_the_list(&self) -> bool {
        with_registry(|registry| {
            let removals = registry.removals.stand.iter().rev();
            let mut since = removals.take_while(|removal| removal.id >= self.since.0);
            since.any(|removal| {
                removal.took.vault(&self.vault)
                    || removal.maps_without_code.contains(&self.vault)
                    || self.code.iter().any(|code| removal.took.code(code))
            })
        })
    }
}

impl TakenOff<'_> {
    /// The places of the removed folders that nothing else on the list stands for.
    fn places_left(&self) -> impl Iterator<Item = PathBuf> {
        let removed = self.removed.iter();
        removed
            .map(|folder| comparable(&folder.place))
            .filter(|place| {
                let mut staying = self.staying.iter();
                !staying.any(|folder| comparable(&folder.place) == *place)
            })
            .map(Path::to_path_buf)
    }
}
