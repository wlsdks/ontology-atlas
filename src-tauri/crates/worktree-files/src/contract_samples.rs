use agents_at_work::sampled_answers::{NOW_MS, assert_answers, assert_answers_and_hides_names};

use crate::field::{
    FieldFolder, FieldLeaf, FieldLight, FieldLightsRead, FieldRead, FieldStatus, FieldUncommitted,
    FolderKind,
};

fn plate(path: &str, kind: FolderKind, level: u8, [x, y, w, h]: [f64; 4]) -> FieldFolder {
    FieldFolder {
        path: path.into(),
        name: path.rsplit('/').next().unwrap_or_default().into(),
        kind,
        level,
        x,
        y,
        w,
        h,
        files: 0,
        first_dot: 0,
        dots: 0,
    }
}

#[test]
fn the_field_answers_as_its_sample() {
    let with = |folder: FieldFolder, files, first_dot, dots| FieldFolder {
        files,
        first_dot,
        dots,
        ..folder
    };
    let answer = FieldRead {
        status: FieldStatus::Read,
        generation: 3,
        files: 11,
        files_per_dot: 1,
        folders: vec![
            with(
                plate("src", FolderKind::Folder, 1, [0.0, 0.0, 448.0, 480.0]),
                8,
                0,
                9,
            ),
            with(
                plate(
                    "src/export",
                    FolderKind::Folder,
                    2,
                    [4.0, 28.0, 220.0, 448.0],
                ),
                4,
                0,
                4,
            ),
            with(
                plate(
                    "src/dates",
                    FolderKind::Folder,
                    2,
                    [228.0, 28.0, 216.0, 336.0],
                ),
                3,
                4,
                4,
            ),
            with(
                plate("", FolderKind::Loose, 2, [228.0, 368.0, 216.0, 108.0]),
                1,
                8,
                1,
            ),
            with(
                plate("", FolderKind::Other, 1, [452.0, 0.0, 188.0, 480.0]),
                3,
                9,
                3,
            ),
        ],
        leaves: vec![
            FieldLeaf {
                first_dot: 0,
                dots: 4,
                pitch: 104.5,
            },
            FieldLeaf {
                first_dot: 4,
                dots: 4,
                pitch: 104.5,
            },
            FieldLeaf {
                first_dot: 8,
                dots: 1,
                pitch: 104.5,
            },
            FieldLeaf {
                first_dot: 9,
                dots: 3,
                pitch: 104.5,
            },
        ],
        positions: "wAPACIAKwAjAA8AWgArAFqARAAdgGAAH/////2AYgBEAFWAaICIABSAiAA8gIgAZ".into(),
        left_out: vec!["chore-lint-rules".into()],
    };
    assert_answers_and_hides_names(include_str!("contract_samples/field.json"), &answer);
}

#[test]
fn a_field_git_did_not_list_says_so() {
    assert_answers(r#""failed""#, &FieldStatus::Failed);
}

#[test]
fn the_names_of_one_dot_answer_as_their_sample() {
    let answer = vec!["src/export/csv.ts".to_string()];
    assert_answers(include_str!("contract_samples/field-names.json"), &answer);
}

#[test]
fn the_lights_answer_as_their_sample() {
    let left_uncommitted = |worktree_id: &str, ago_ms: Option<i64>| FieldUncommitted {
        worktree_id: worktree_id.into(),
        changed_at_ms: ago_ms.map(|ago| NOW_MS - ago),
    };
    let answer = FieldLightsRead {
        generation: 3,
        serial: 7,
        whole: false,
        lights: vec![
            FieldLight {
                dot: 0,
                path: "src/export/csv.ts".into(),
                uncommitted: vec![
                    left_uncommitted("feat-export-csv", Some(119_000)),
                    left_uncommitted("fix-date-format", Some(700_000)),
                ],
                is_new: false,
                is_folder: false,
            },
            FieldLight {
                dot: 4,
                path: "src/dates/format.ts".into(),
                uncommitted: vec![left_uncommitted("fix-date-format", Some(400_000))],
                is_new: false,
                is_folder: false,
            },
            FieldLight {
                dot: 11,
                path: "notes/".into(),
                uncommitted: vec![left_uncommitted("feat-export-csv", None)],
                is_new: true,
                is_folder: true,
            },
        ],
        gone: vec!["src/export/rows.ts".into()],
        more: 0,
        left_out: vec!["chore-lint-rules".into()],
    };
    assert_answers_and_hides_names(include_str!("contract_samples/field-lights.json"), &answer);
}
