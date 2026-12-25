//! A lock another Atlas holds for a moment only, waited for.

use std::fs::File;
use std::io;
use std::path::Path;
use std::time::{Duration, Instant};

use super::{OwnLogRefused, lock};
use crate::fault_points::{Operation, perform};
use crate::literal_path::literal_path;

const LOOK_GAP: Duration = Duration::from_millis(5);

/// Held until it is dropped.
#[derive(Debug)]
pub struct InTurn(#[expect(dead_code, reason = "its lock ends as it is closed")] File);

/// Locks the file at `path` once whoever holds it lets go, and gives up after `limit`: another program
/// may stand still with it. The file is made where there is none, and stays.
pub fn lock_in_turn(path: &Path, limit: Duration) -> Result<InTurn, OwnLogRefused> {
    let folder = path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "the path has no folder"))?;
    perform(Operation::MakeFolder, folder, || {
        std::fs::create_dir_all(literal_path(folder))
    })?;
    let until = Instant::now() + limit;
    loop {
        match lock(path) {
            Err(OwnLogRefused::HeldByAnother) if Instant::now() < until => {
                std::thread::sleep(LOOK_GAP);
            }
            asked => return asked.map(InTurn),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_holds_it_at_a_time_and_a_held_one_is_waited_for_only_so_long() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("new/of.lock");
        let first = lock_in_turn(&path, Duration::ZERO).unwrap();
        let second = lock_in_turn(&path, Duration::ZERO);
        assert!(matches!(second, Err(OwnLogRefused::HeldByAnother)));
        std::thread::scope(|scope| {
            let waits = scope.spawn(|| lock_in_turn(&path, Duration::from_secs(30)).is_ok());
            drop(first);
            assert!(waits.join().unwrap());
        });
    }
}
