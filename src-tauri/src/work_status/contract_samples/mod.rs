//! One full answer of each Monitor read, as the page receives it. The same files are compared with
//! typed constants in `src/shared/lib/work-status/monitor-contract.test.ts` and answer the browser
//! specs, so a field changed on one side alone turns a test red.

use std::collections::BTreeMap;
use std::fmt::Debug;

use serde::Serialize;
use serde_json::Value;

use super::agent_sessions::plain_text::PlainText;
use super::command_line::StepKind;
use super::dev_server_stop::ServerStop;
use super::field::{
    FieldFolder, FieldLeaf, FieldLight, FieldLightHand, FieldLightsRead, FieldRead, FieldStatus,
    FieldUncommitted, FolderKind,
};
use super::load::agents_elsewhere::AgentElsewhere;
use super::load::attribute::{LoadGroup, SessionLoad, ToolGroup};
use super::load::ports::{PortHolder, PortRow, ServerStopOffer};
use super::load::programs::{OutsideProgram, OutsidePrograms, ProgramSum};
use super::load::{LoadRead, LoadStatus, MacLoad, Pressure};
use super::step_trail::{HandKey, StepFile, StepTrailHand, StepTrailRead, TrailLine, TrailStep};
use super::tracked_files::Act;
use super::worktrees::AgentTool;

const NOW_MS: i64 = 1_766_400_000_000;
const GIB: u64 = 1024 * 1024 * 1024;
const MIB: u64 = 1024 * 1024;

const CSV_LEAD: HandKey = HandKey {
    pid: 301,
    subagent: None,
};
const CSV_SUBAGENT: HandKey = HandKey {
    pid: 301,
    subagent: Some(1),
};
const DATES_LEAD: HandKey = HandKey {
    pid: 302,
    subagent: None,
};

/// Words of the samples' names, paths and lines.
const PRIVATE: [&str; 6] = ["src", "notes", "chore", "feat", "vitest", "Sample"];

fn assert_answers_and_hides_names(sample: &str, answer: &(impl Serialize + Debug)) {
    assert_answers(sample, answer);
    let printed = format!("{answer:?}");
    for word in PRIVATE {
        assert!(!printed.contains(word), "{word} in {printed}");
    }
}

fn assert_answers(sample: &str, answer: &impl Serialize) {
    let sample: Value = serde_json::from_str(sample).expect("a sample is JSON");
    let answer = serde_json::to_value(answer).expect("an answer serializes");
    assert_eq!(answer, sample, "\n{answer:#}");
}

fn text(words: &str) -> PlainText {
    PlainText::name(words).expect("visible text")
}

fn command(words: &[&str], kind: Option<StepKind>) -> TrailLine {
    TrailLine {
        words: words.iter().map(ToString::to_string).collect(),
        description: None,
        script_lines: None,
        kind,
    }
}

fn file(worktree_id: &str, path: &str, act: Act) -> StepFile {
    StepFile {
        worktree_id: worktree_id.into(),
        path: path.into(),
        act,
    }
}

#[test]
fn the_step_trail_answers_as_its_sample() {
    let answer = StepTrailRead {
        serial: 12,
        whole: false,
        hands: vec![
            StepTrailHand {
                hand: CSV_LEAD,
                known_since_ms: NOW_MS - 900_000,
                first_seq: -1,
                steps: vec![
                    TrailStep {
                        seq: -1,
                        tool: text("Read"),
                        line: command(&["src/export/rows.ts"], None),
                        started_at_ms: NOW_MS - 600_000,
                        ended_at_ms: Some(NOW_MS - 599_000),
                        failed: false,
                        files: vec![file("feat-export-csv", "src/export/rows.ts", Act::Read)],
                    },
                    TrailStep {
                        seq: 0,
                        tool: text("Edit"),
                        line: command(&["src/export/csv.ts"], None),
                        started_at_ms: NOW_MS - 120_000,
                        ended_at_ms: Some(NOW_MS - 119_000),
                        failed: false,
                        files: vec![file("feat-export-csv", "src/export/csv.ts", Act::Change)],
                    },
                    TrailStep {
                        seq: 1,
                        tool: text("Bash"),
                        line: TrailLine {
                            description: Some(text("Run the export tests")),
                            ..command(
                                &["pnpm", "vitest", "run", "src/export"],
                                Some(StepKind::Test),
                            )
                        },
                        started_at_ms: NOW_MS - 45_000,
                        ended_at_ms: None,
                        failed: false,
                        files: vec![],
                    },
                ],
            },
            StepTrailHand {
                hand: CSV_SUBAGENT,
                known_since_ms: NOW_MS - 300_000,
                first_seq: 0,
                steps: vec![TrailStep {
                    seq: 0,
                    tool: text("Bash"),
                    line: TrailLine {
                        script_lines: Some(12),
                        ..command(&["python3"], None)
                    },
                    started_at_ms: NOW_MS - 90_000,
                    ended_at_ms: Some(NOW_MS - 80_000),
                    failed: true,
                    files: vec![],
                }],
            },
        ],
        gone: vec![HandKey {
            pid: 301,
            subagent: Some(2),
        }],
    };
    assert_answers_and_hides_names(include_str!("step-trail.json"), &answer);
}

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
    assert_answers_and_hides_names(include_str!("field.json"), &answer);
}

#[test]
fn a_field_git_did_not_list_says_so() {
    assert_answers(r#""failed""#, &FieldStatus::Failed);
}

#[test]
fn the_names_of_one_dot_answer_as_their_sample() {
    let answer = vec!["src/export/csv.ts".to_string()];
    assert_answers(include_str!("field-names.json"), &answer);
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
                hands: vec![
                    FieldLightHand {
                        hand: CSV_LEAD,
                        read_at_ms: Some(NOW_MS - 200_000),
                        changed_at_ms: Some(NOW_MS - 119_000),
                    },
                    FieldLightHand {
                        hand: CSV_SUBAGENT,
                        read_at_ms: Some(NOW_MS - 240_000),
                        changed_at_ms: None,
                    },
                ],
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
                hands: vec![FieldLightHand {
                    hand: DATES_LEAD,
                    read_at_ms: Some(NOW_MS - 400_000),
                    changed_at_ms: None,
                }],
                uncommitted: vec![],
                is_new: false,
                is_folder: false,
            },
            FieldLight {
                dot: 11,
                path: "notes/".into(),
                hands: vec![],
                uncommitted: vec![left_uncommitted("feat-export-csv", None)],
                is_new: true,
                is_folder: true,
            },
        ],
        gone: vec!["src/export/rows.ts".into()],
        more: 0,
        left_out: vec!["chore-lint-rules".into()],
    };
    assert_answers_and_hides_names(include_str!("field-lights.json"), &answer);
}

#[test]
fn a_load_sample_answers_ports_and_programs_as_its_sample() {
    let answer = LoadRead {
        status: LoadStatus::Read,
        sessions: BTreeMap::from([(
            301,
            SessionLoad {
                memory_bytes: 3 * GIB,
                cpu_cores: Some(2.25),
                groups: vec![LoadGroup {
                    tool: ToolGroup::Node,
                    count: 4,
                    memory_bytes: 3 * GIB,
                    cpu_cores: Some(2.25),
                }],
                step_cpu_cores: Some(Some(1.75)),
            },
        )]),
        mac: Some(MacLoad {
            memory_used_bytes: 24 * GIB,
            memory_total_bytes: 32 * GIB,
            pressure: Pressure::Normal,
            cpu_cores: Some(4.5),
            core_count: 12,
            gpu_percent: Some(12),
            load_average_1: Some(5.25),
        }),
        ports: Some(vec![
            PortRow {
                ports: vec![3000],
                holder: PortHolder::Session { pid: 301 },
                tool: ToolGroup::Node,
                name: None,
                script: Some(text("vite.js")),
                processes: 1,
                folder: vec![text("feat-export-csv"), text("web")],
                started_at: Some(NOW_MS / 1000 - 2_460),
                memory_bytes: Some(512 * MIB),
                stop: Some(ServerStopOffer { id: 4 }),
            },
            PortRow {
                ports: vec![5432, 5433],
                holder: PortHolder::Outside,
                tool: ToolGroup::Other,
                name: Some(text("Sample Database")),
                script: None,
                processes: 1,
                folder: vec![],
                started_at: None,
                memory_bytes: None,
                stop: None,
            },
            PortRow {
                ports: vec![8080, 8081],
                holder: PortHolder::OutsideAgent,
                tool: ToolGroup::Node,
                name: None,
                script: Some(text("serve-built-folder.mjs")),
                processes: 2,
                folder: vec![text("sample-shop")],
                started_at: Some(NOW_MS / 1000 - 4_080),
                memory_bytes: Some(128 * MIB),
                stop: None,
            },
        ]),
        outside_programs: Some(OutsidePrograms {
            programs: vec![
                OutsideProgram {
                    name: text("Sample Browser"),
                    sum: ProgramSum {
                        count: 9,
                        cpu_cores: Some(0.75),
                        memory_bytes: 4 * GIB,
                    },
                },
                OutsideProgram {
                    name: text("Sample Database"),
                    sum: ProgramSum {
                        count: 1,
                        cpu_cores: None,
                        memory_bytes: 256 * MIB,
                    },
                },
            ],
            rest: Some(ProgramSum {
                count: 31,
                cpu_cores: Some(0.25),
                memory_bytes: GIB,
            }),
            agents: vec![AgentElsewhere {
                tool: AgentTool::Codex,
                folder: vec![text("sample-warehouse")],
                load: SessionLoad {
                    memory_bytes: 2 * GIB,
                    cpu_cores: Some(1.5),
                    groups: vec![LoadGroup {
                        tool: ToolGroup::Rust,
                        count: 3,
                        memory_bytes: 2 * GIB,
                        cpu_cores: Some(1.5),
                    }],
                    step_cpu_cores: None,
                },
            }],
        }),
    };
    assert_answers_and_hides_names(include_str!("load-ports.json"), &answer);
}

#[test]
fn a_stop_answers_as_its_sample() {
    let answer = ServerStop::Stopped {
        memory_bytes: Some(512 * MIB),
    };
    assert_answers(include_str!("stop-server.json"), &answer);
    for (answer, status) in [
        (ServerStop::StillRunning, "stillRunning"),
        (ServerStop::Again, "again"),
        (ServerStop::Changed, "changed"),
        (ServerStop::EndedUnchecked, "endedUnchecked"),
        (ServerStop::SentUnchecked, "sentUnchecked"),
    ] {
        assert_answers(&format!(r#"{{"status":"{status}"}}"#), &answer);
    }
}
