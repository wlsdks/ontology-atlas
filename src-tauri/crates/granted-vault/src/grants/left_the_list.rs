//! Which folders left the list in this run. A grant lasts until Atlas quits, so a conversation that was open
//! as its folder left asks here before each step.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use super::narrowing::{TakenOff, covers, place_of};
use super::{Registry, comparable, is_source_granted, with_registry};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Default)]
pub(crate) struct RemovalId(u64);

/// The removals of this run that stand, in their order.
#[derive(Default)]
pub(super) struct Removals {
    next: RemovalId,
    stand: Vec<Removal>,
    /// The removal that comes next as each root was granted last.
    granted_before: HashMap<PathBuf, RemovalId>,
}

impl Removals {
    pub(super) fn is_granted_anew(&mut self, root: &Path) {
        self.granted_before.insert(root.to_path_buf(), self.next);
    }

    /// Whether the last removal that `took` the place stands, and nothing around it was granted since.
    fn keeps_off(&self, place: &Path, took: impl Fn(&Removal) -> bool) -> bool {
        let last = self.stand.iter().rev().find(|removal| took(removal));
        last.is_some_and(|last| {
            let since = self.granted_before.iter().filter(|(_, at)| **at > last.id);
            !covers(since.map(|(root, _)| root.as_path()), place)
        })
    }
}

struct Removal {
    id: RemovalId,
    left: HashSet<PathBuf>,
    vaults_after: HashSet<PathBuf>,
    code_after: HashSet<PathBuf>,
}

impl Removal {
    fn took_vault(&self, place: &Path) -> bool {
        self.left.contains(place) || !covers(paths(&self.vaults_after), place)
    }

    fn took_code(&self, place: &Path) -> bool {
        let after = paths(&self.vaults_after).chain(paths(&self.code_after));
        !covers(after, place)
    }
}

fn paths(roots: &HashSet<PathBuf>) -> impl Iterator<Item = &Path> {
    roots.iter().map(PathBuf::as_path)
}

impl Registry {
    pub(super) fn note_removal(&mut self, off: &TakenOff) -> RemovalId {
        let mut vaults_after = self.vaults.clone();
        off.vaults(paths(&self.vaults)).apply(&mut vaults_after);
        let mut code_after = self.sources.clone();
        off.sources(paths(&self.sources)).apply(&mut code_after);
        self.note(off.places_left().collect(), vaults_after, code_after)
    }

    pub(super) fn note_removal_of_everything(&mut self) -> RemovalId {
        self.note(HashSet::new(), HashSet::new(), HashSet::new())
    }

    fn note(
        &mut self,
        left: HashSet<PathBuf>,
        vaults_after: HashSet<PathBuf>,
        code_after: HashSet<PathBuf>,
    ) -> RemovalId {
        let id = self.removals.next;
        self.removals.next = RemovalId(id.0 + 1);
        self.removals.stand.push(Removal {
            id,
            left,
            vaults_after,
            code_after,
        });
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
    /// `None` also where no grant held it then, as no removal can take it.
    code: Option<PathBuf>,
}

impl FoldersInUse {
    pub fn since(since: ListMoment, vault: &Path, code: Option<&Path>) -> Self {
        let at = |folder: &Path| comparable(&place_of(folder)).to_path_buf();
        Self {
            since,
            vault: at(vault),
            code: code.map(at).filter(|code| is_source_granted(code)),
        }
    }

    /// The one that is off the list now: it left in this run, and the person did not open it again.
    pub fn off_the_list(&self) -> Option<OffTheList> {
        with_registry(|registry| {
            let removals = &registry.removals;
            if removals.keeps_off(&self.vault, |removal| removal.took_vault(&self.vault)) {
                return Some(OffTheList::Vault);
            }
            let code = self.code.as_deref()?;
            let is_off = removals.keeps_off(code, |removal| removal.took_code(code));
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
                let code = self.code.as_deref();
                removal.took_vault(&self.vault) || code.is_some_and(|code| removal.took_code(code))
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
