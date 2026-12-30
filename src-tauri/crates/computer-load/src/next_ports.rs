//! A port for the next server of each worktree, so that no two of them meet. In memory alone.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use atlas_contract::wire;
use machine_calls::free_port::PortState;

const FROM: u16 = 3001;
/// What the page shows as common ports: a server asks for those by itself.
const COMMON: [u16; 8] = [3000, 4000, 5000, 5173, 5432, 7000, 8000, 8080];
/// Tried for one ask, all worktrees together.
const MOST_TRIES: usize = 2_000;

/// A worktree's id, as the page sent it.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct NextPortWorktreeId(String);

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct NextPort {
    pub(crate) worktree_id: NextPortWorktreeId,
    /// `null` where none was found, or this system lets no port be tried.
    pub(crate) port: Option<u16>,
}

/// By repository, as a worktree's id is its own in one alone, then by that id.
#[derive(Default)]
pub(crate) struct NextPorts(HashMap<PathBuf, HashMap<String, u16>>);

impl NextPorts {
    /// One for each of `ids`, in their order: the one it had while that is free, else the lowest free one
    /// that no worktree of any repository has. A worktree that is not asked for any more gives its own up.
    pub(crate) fn of(
        &mut self,
        repository: &Path,
        ids: &[&str],
        state: impl Fn(u16) -> PortState,
    ) -> Vec<NextPort> {
        let mut tries = MOST_TRIES;
        let mut is_free = |port| {
            let may_try = tries > 0;
            tries = tries.saturating_sub(1);
            may_try && state(port) == PortState::Free
        };
        let mut had = self.0.remove(repository).unwrap_or_default();
        had.retain(|id, port| ids.contains(&id.as_str()) && is_free(*port));
        let elsewhere = self.0.values().flat_map(HashMap::values);
        let mut held: HashSet<u16> = elsewhere.chain(had.values()).copied().collect();
        held.extend(COMMON);
        let mut from_here = (FROM..=u16::MAX).take(MOST_TRIES + held.len());
        for id in ids {
            if had.contains_key(*id) {
                continue;
            }
            let Some(port) = from_here.find(|port| !held.contains(port) && is_free(*port)) else {
                break;
            };
            had.insert((*id).to_owned(), port);
        }
        let told = ids.iter().map(|id| NextPort {
            worktree_id: NextPortWorktreeId((*id).to_owned()),
            port: had.get(*id).copied(),
        });
        let told = told.collect();
        self.0.insert(repository.to_path_buf(), had);
        told
    }
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use super::*;

    fn told(
        ports: &mut NextPorts,
        repository: &str,
        ids: &[&str],
        taken: &[u16],
    ) -> Vec<Option<u16>> {
        let state = |port| {
            if taken.contains(&port) {
                PortState::Taken
            } else {
                PortState::Free
            }
        };
        let told = ports.of(Path::new(repository), ids, state);
        assert!(
            told.iter()
                .map(|one| one.worktree_id.0.as_str())
                .eq(ids.iter().copied())
        );
        told.into_iter().map(|one| one.port).collect()
    }

    #[test]
    fn each_worktree_gets_a_port_of_its_own_and_keeps_it_while_it_is_free() {
        let mut ports = NextPorts::default();
        let first = told(&mut ports, "/shop", &["main", "one", "two"], &[3002]);
        assert_eq!(first, [Some(3001), Some(3003), Some(3004)]);
        // Another order, and a lower one that came free.
        let again = told(&mut ports, "/shop", &["two", "main", "one"], &[]);
        assert_eq!(again, [Some(3004), Some(3001), Some(3003)]);
        // Its own server started there.
        let started = told(&mut ports, "/shop", &["main", "one", "two"], &[3001]);
        assert_eq!(started, [Some(3002), Some(3003), Some(3004)]);
    }

    #[test]
    fn worktrees_of_one_id_in_two_repositories_do_not_meet_and_one_that_went_gives_its_port_up() {
        let mut ports = NextPorts::default();
        assert_eq!(
            told(&mut ports, "/shop", &["main", "one"], &[]),
            [Some(3001), Some(3002)]
        );
        assert_eq!(told(&mut ports, "/other", &["main"], &[]), [Some(3003)]);
        assert_eq!(told(&mut ports, "/shop", &["main"], &[]), [Some(3001)]);
        assert_eq!(
            told(&mut ports, "/other", &["main", "two"], &[]),
            [Some(3003), Some(3002)]
        );
    }

    #[test]
    fn no_common_port_is_given() {
        let many: Vec<String> = (0..1_500).map(|n| n.to_string()).collect();
        let many: Vec<&str> = many.iter().map(String::as_str).collect();
        let given = told(&mut NextPorts::default(), "/shop", &many, &[]);
        let given: HashSet<u16> = given.into_iter().flatten().collect();
        assert_eq!(given.len(), many.len(), "one each");
        assert!(COMMON.iter().all(|port| !given.contains(port)));
    }

    #[test]
    fn where_nothing_is_free_the_tries_end() {
        for state in [PortState::Taken, PortState::Unsure] {
            let tries = Cell::new(0);
            let counted = |_| {
                tries.set(tries.get() + 1);
                state
            };
            let told = NextPorts::default().of(Path::new("/shop"), &["main", "one"], counted);
            assert!(told.iter().all(|one| one.port.is_none()));
            assert_eq!(tries.get(), MOST_TRIES);
        }
    }
}
