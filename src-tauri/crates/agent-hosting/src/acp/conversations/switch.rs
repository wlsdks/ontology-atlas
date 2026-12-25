//! The moves of Atlas whose old and new path stand side by side, each until the slice it names takes both
//! the old path and the move out (R-FLAG-3). A person is offered none of them: a release moves a program
//! over, and the stored file puts one back.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use agent_programs::PROGRAMS;
use confined_files::{Kept, read_stored};
use serde::Deserialize;

const FILE: &str = "switches.json";
const FORMAT_FIELD: &str = "format";
const FORMAT: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Switch {
    /// The app holds the conversations of an agent program, where the page held them.
    ConversationsInApp,
}

/// What the file says otherwise than the release, by the name of the switch and of the program.
#[derive(Default, Deserialize)]
struct SwitchFile {
    #[serde(default)]
    switches: BTreeMap<String, BTreeMap<String, bool>>,
}

impl Switch {
    const fn name(self) -> &'static str {
        match self {
            Self::ConversationsInApp => "conversations-in-app",
        }
    }

    /// The programs a release moved over.
    const fn moved_over(self) -> &'static [&'static str] {
        match self {
            Self::ConversationsInApp => &[],
        }
    }

    /// The programs that take the new path. A file nobody can read says nothing otherwise.
    pub(super) fn programs(self, data_folder: Option<&Path>) -> Vec<String> {
        let mut said = data_folder.map_or_else(SwitchFile::default, read);
        let said = said.switches.remove(self.name()).unwrap_or_default();
        let takes = |id: &str| {
            let moved = self.moved_over().contains(&id);
            said.get(id).copied().unwrap_or(moved)
        };
        let ids = PROGRAMS.iter().map(|program| program.id);
        ids.filter(|id| takes(id)).map(str::to_string).collect()
    }
}

fn read(data_folder: &Path) -> SwitchFile {
    let path: PathBuf = data_folder.join(FILE);
    let stored = read_stored(&path, FORMAT_FIELD, FORMAT, |bytes| {
        serde_json::from_slice::<SwitchFile>(bytes)
    });
    match stored {
        Ok(stored) => stored
            .own()
            .map_or_else(SwitchFile::default, Kept::into_inner),
        Err(error) => {
            log::warn!("the switches of Atlas were not read: {error}");
            SwitchFile::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    /// The slice that takes a switch out, and the switch after it. A new one does not compile until it is
    /// here.
    const fn taken_out_by(switch: Switch) -> (&'static str, Option<Switch>) {
        match switch {
            Switch::ConversationsInApp => ("S18", None),
        }
    }

    #[test]
    fn at_most_three_moves_go_on_at_once_and_each_names_a_slice_of_the_plan() {
        let plan = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../../docs/architecture/migration.md"
        );
        let plan = fs::read_to_string(plan).unwrap();
        let first = Some(Switch::ConversationsInApp);
        let switches: Vec<_> =
            std::iter::successors(first, |switch| taken_out_by(*switch).1).collect();
        assert!(switches.len() <= 3);
        for switch in switches {
            let (slice, _) = taken_out_by(switch);
            let says = format!("| | **{slice}. ");
            let name = switch.name();
            assert!(
                plan.contains(&says),
                "[R-FLAG-3] switch `{name}` names no slice: say which slice removes it"
            );
        }
    }

    #[test]
    fn the_file_moves_one_program_and_a_damaged_or_missing_one_moves_none() {
        let data = tempfile::tempdir().unwrap();
        let programs = || Switch::ConversationsInApp.programs(Some(data.path()));
        let moved = Switch::ConversationsInApp.moved_over();
        assert_eq!(programs(), moved);
        assert_eq!(Switch::ConversationsInApp.programs(None), moved);
        let write = |text: &str| fs::write(data.path().join(FILE), text).unwrap();
        write(
            r#"{ "format": 1, "switches": { "conversations-in-app": { "claude-acp": true, "codex-acp": false, "nobody": true } } }"#,
        );
        assert_eq!(programs(), ["claude-acp"]);
        write("not JSON");
        assert_eq!(programs(), moved);
    }
}
