//! The page reads these types from `contract.json` too
//! (`src/shared/lib/workarounds/tauri-workarounds.test.ts`): a field renamed, added or dropped on
//! either side fails one of the two.

use std::collections::BTreeMap;

use serde_json::{Value, json};
use workaround_count::{
    CheckPrepared, FileCount, FixRecord, FixStarted, FixState, FixVerdict, NotRunReason,
    ReportStatus, ShapeCount, WorkaroundFinding, WorkaroundPlace, WorkaroundProgress,
    WorkaroundReport, WorkaroundWeek, shapes,
};

const CONTRACT: &str = include_str!("fixtures/contract.json");
const EN_TOPOLOGY: &str = include_str!("../../../../messages/en/topology.json");

const CANVAS: &str = "src/widgets/ontology-map/ui/Canvas.tsx";
const FIX: &str = "atlas/fix-focusLater-map-canvas";
const FIX_WORKTREE: &str = "/fix-worktrees/repo-0123abcd/fix-focusLater-map-canvas";
const CHECK: &str = "pnpm vitest run src/widgets/ontology-map/ui/Canvas.test.tsx";
const HEAD: &str = "89abcdef0123456789abcdef0123456789abcdef";

fn concept_place_id(concept_id: &str) -> String {
    format!("concept:{concept_id}")
}

fn folder_place_id(folder: &str) -> String {
    format!("folder:{folder}")
}

fn finding(shape: &str, file: &str, line: u32, text: &str) -> WorkaroundFinding {
    WorkaroundFinding {
        shape: shape.to_string(),
        file: file.to_string(),
        line,
        text: text.to_string(),
        rule: None,
    }
}

fn focus_later() -> WorkaroundFinding {
    finding(
        "focusLater",
        CANVAS,
        42,
        "requestAnimationFrame(() => input.focus());",
    )
}

fn sample_report() -> WorkaroundReport {
    let briefing = "src/widgets/change-briefing";
    let swallowed = finding(
        "swallowed",
        "src/widgets/change-briefing/model/read.ts",
        12,
        "const read = await load().catch(() => null);",
    );
    let lint_off = WorkaroundFinding {
        rule: Some("react-hooks/exhaustive-deps".to_string()),
        ..finding(
            "lintOff",
            CANVAS,
            7,
            "// eslint-disable-next-line react-hooks/exhaustive-deps",
        )
    };
    WorkaroundReport {
        status: ReportStatus::Ready,
        total: 3,
        files_counted: 40,
        unreadable: 1,
        off_map_total: 1,
        places: vec![
            WorkaroundPlace {
                id: concept_place_id("map-canvas"),
                concept_id: Some("map-canvas".to_string()),
                folder: "src/widgets/ontology-map".to_string(),
                count: 2,
                count_eight_weeks_ago: Some(1),
                rank: Some(1),
                shapes: vec![
                    ShapeCount {
                        shape: "focusLater".to_string(),
                        count: 1,
                        rule: None,
                        example: focus_later(),
                        fix_branch: "atlas/fix-focusLater-map-canvas".to_string(),
                    },
                    ShapeCount {
                        shape: "lintOff".to_string(),
                        count: 1,
                        rule: lint_off.rule.clone(),
                        example: lint_off,
                        fix_branch: "atlas/fix-lintOff-map-canvas".to_string(),
                    },
                ],
                files: vec![FileCount {
                    file: CANVAS.to_string(),
                    count: 2,
                }],
            },
            WorkaroundPlace {
                id: folder_place_id(briefing),
                concept_id: None,
                folder: briefing.to_string(),
                count: 1,
                count_eight_weeks_ago: None,
                rank: None,
                shapes: vec![ShapeCount {
                    shape: "swallowed".to_string(),
                    count: 1,
                    rule: None,
                    example: swallowed,
                    fix_branch: "atlas/fix-swallowed-src-widgets-change-briefing".to_string(),
                }],
                files: vec![FileCount {
                    file: "src/widgets/change-briefing/model/read.ts".to_string(),
                    count: 1,
                }],
            },
        ],
        weeks: vec![WorkaroundWeek {
            week_start: "2026-12-07".to_string(),
            commit: "0123456789abcdef0123456789abcdef01234567".to_string(),
            total: 2,
            by_place: BTreeMap::from([
                (concept_place_id("map-canvas"), 1),
                (folder_place_id(briefing), 1),
            ]),
        }],
        history_start: Some("2026-12-01".to_string()),
        head: HEAD.to_string(),
    }
}

fn sample() -> Value {
    let progress = vec![WorkaroundProgress::Week {
        index: 1,
        week: WorkaroundWeek {
            week_start: "2026-12-14".to_string(),
            commit: "fedcba9876543210fedcba9876543210fedcba98".to_string(),
            total: 0,
            by_place: BTreeMap::new(),
        },
    }];
    let verdicts = vec![
        FixVerdict::Fixed {
            before: 2,
            after: 1,
            removed: vec![focus_later()],
            check: CHECK.to_string(),
        },
        FixVerdict::NothingRemoved,
        FixVerdict::NoCheck,
        FixVerdict::CheckPassesOld {
            check: CHECK.to_string(),
        },
        FixVerdict::CheckFailsNew {
            check: CHECK.to_string(),
        },
        FixVerdict::NewWorkaround {
            count: 1,
            first: finding("waitLayout", CANVAS, 50, "setTimeout(() => measure(), 0);"),
        },
        FixVerdict::NotRun {
            reason: NotRunReason::Restarted,
        },
        FixVerdict::WorktreeGone,
    ];
    json!({
        "report": sample_report(),
        "progress": progress,
        "fixStarted": FixStarted {
            fix_id: FIX.to_string(),
            branch: FIX.to_string(),
            worktree: FIX_WORKTREE.to_string(),
            base_commit: HEAD.to_string(),
            brief: "Fix the cause.".to_string(),
        },
        "fixRecord": FixRecord {
            fix_id: FIX.to_string(),
            branch: FIX.to_string(),
            worktree: FIX_WORKTREE.to_string(),
            place_id: concept_place_id("map-canvas"),
            shape: "focusLater".to_string(),
            state: FixState::Open,
            verdict: None,
        },
        "checkPrepared": CheckPrepared {
            fix_id: FIX.to_string(),
            base_worktree: format!("{FIX_WORKTREE}-base"),
            worktree: FIX_WORKTREE.to_string(),
            check_files: vec!["src/widgets/ontology-map/ui/Canvas.test.tsx".to_string()],
            brief: "Run the check on both.".to_string(),
            left_out: vec![".claude/settings.json".to_string()],
        },
        "verdicts": verdicts,
    })
}

#[test]
fn the_types_serialize_to_the_fixture_the_page_reads() {
    let fixture: Value = serde_json::from_str(CONTRACT).expect("contract.json parses");
    assert_eq!(sample(), fixture);
}

#[test]
fn the_fixture_reads_back_into_the_types() {
    let fixture: Value = serde_json::from_str(CONTRACT).expect("contract.json parses");
    let report: WorkaroundReport =
        serde_json::from_value(fixture["report"].clone()).expect("report reads");
    assert_eq!(report, sample_report());
    let verdicts: Vec<FixVerdict> =
        serde_json::from_value(fixture["verdicts"].clone()).expect("verdicts read");
    assert_eq!(verdicts.len(), 8);
}

#[test]
fn every_counted_shape_has_an_english_name() {
    let copy: Value = serde_json::from_str(EN_TOPOLOGY).expect("topology.json parses");
    let names = &copy["workarounds"]["shape"];
    assert!(!shapes().is_empty(), "shapes.json lists no shape");
    for row in shapes() {
        assert!(
            names[&row.id].is_string(),
            "shapes.json lists {} but messages/en/topology.json has no workarounds.shape.{}",
            row.id,
            row.id
        );
    }
}
