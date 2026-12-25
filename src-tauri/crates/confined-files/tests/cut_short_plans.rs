//! A plan over several files raced by another program at any one of its file operations, as
//! `apply_all_or_nothing` applies it. What a death, a failure or a full disk leaves is enumerated over
//! the write tools themselves (`mcp-server/tests/cut_short_writes.rs`).

use std::collections::BTreeMap;
use std::path::Path;

use confined_files::fault_points::{Fault, FaultRun, Operation};
use confined_files::{
    ApplyOptions, PlanEntry, Reservations, VaultRoot, apply_all_or_nothing, is_atlas_temporary,
};

const FILES: [(&str, &str); 3] = [
    ("changed", "the person's words\n"),
    ("deleted", "kept for years\n"),
    ("referrer", "see [[deleted]]\n"),
];
const THEIRS: &str = "saved by another program\n";

fn folder_of(root: &Path) -> BTreeMap<String, String> {
    std::fs::read_dir(root)
        .expect("the folder")
        .flatten()
        .filter(|entry| entry.path().is_file())
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| !is_atlas_temporary(name))
        .map(|name| {
            let text = std::fs::read_to_string(root.join(&name)).expect("a note");
            (name, text)
        })
        .collect()
}

/// The other program's words are kept at every moment but the operation that moves that very file,
/// between its check and its rename or removal; the plan then stops, names the file, and every other
/// file is as it was.
#[test]
fn a_save_by_another_program_during_a_plan_is_kept() {
    let mut cases = 0;
    let mut in_the_gap = 0;
    for saved in ["changed.md", "deleted.md", "referrer.md", "created.md"] {
        for at in 0.. {
            let dir = tempfile::tempdir().unwrap();
            let root = std::fs::canonicalize(dir.path()).unwrap();
            for (slug, text) in FILES {
                std::fs::write(root.join(format!("{slug}.md")), text).unwrap();
            }
            let before = folder_of(&root);
            let vault = VaultRoot::open(&root).unwrap();
            let path = |slug: &str| vault.write_path(slug).unwrap();
            let plan = vec![
                PlanEntry::write(path("created"), "kept for years\n".into()).expecting_absent(),
                PlanEntry::write(path("changed"), "the agent's words\n".into())
                    .expecting_text(FILES[0].1.into()),
                PlanEntry::write(path("referrer"), "see [[created]]\n".into())
                    .expecting_text(FILES[2].1.into()),
                PlanEntry::delete(path("deleted")).expecting_text(FILES[1].1.into()),
            ];
            let target = root.join(saved);
            let other_program = {
                let target = target.clone();
                Box::new(move || std::fs::write(target, THEIRS).unwrap())
            };
            let run = FaultRun::under(&root, at, Fault::Meanwhile(other_program));
            let applied =
                apply_all_or_nothing(plan, &ApplyOptions::new(Reservations::AllowReserved));
            let Some((operation, met)) = run.reached() else {
                break;
            };
            drop(run);
            cases += 1;
            let case = format!("{saved} at {at} ({operation:?} {})", met.display());
            let mut folder = folder_of(&root);
            if met.file_name() == target.file_name()
                && matches!(operation, Operation::Rename | Operation::Remove)
                && saved != "created.md"
            {
                in_the_gap += 1;
                continue;
            }
            assert_eq!(folder.remove(saved).as_deref(), Some(THEIRS), "{case}");
            if let Err(error) = applied {
                let mut as_it_was = before;
                as_it_was.remove(saved);
                assert_eq!(folder, as_it_was, "{case}: {error}");
            }
        }
    }
    assert!(cases > 60, "only {cases} cases ran");
    assert_eq!(in_the_gap, 3, "one per file that was there before");
}
