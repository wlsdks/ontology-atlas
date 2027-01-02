use agents_at_work::plain_text::PlainText;
use agents_at_work::sampled_answers::{NOW_MS, assert_answers_and_hides_names};

use crate::command_line::StepKind;
use crate::step_trail::{
    Behind, BehindEnd, HandKey, StepTrailHand, StepTrailRead, TrailLine, TrailStep,
};

const CSV_LEAD: HandKey = HandKey {
    pid: 301,
    subagent: None,
};
const CSV_SUBAGENT: HandKey = HandKey {
    pid: 301,
    subagent: Some(1),
};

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
                        behind: None,
                        end_is_proof: false,
                    },
                    TrailStep {
                        seq: 0,
                        tool: text("Edit"),
                        line: command(&["src/export/csv.ts"], None),
                        started_at_ms: NOW_MS - 120_000,
                        ended_at_ms: Some(NOW_MS - 119_000),
                        failed: false,
                        behind: None,
                        end_is_proof: false,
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
                        ended_at_ms: Some(NOW_MS - 44_000),
                        failed: false,
                        behind: Some(Behind {
                            ended_at_ms: Some(NOW_MS - 5_000),
                            end: Some(BehindEnd::Completed),
                        }),
                        end_is_proof: true,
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
                    behind: None,
                    end_is_proof: false,
                }],
            },
        ],
        gone: vec![HandKey {
            pid: 301,
            subagent: Some(2),
        }],
    };
    assert_answers_and_hides_names(include_str!("contract_samples/step-trail.json"), &answer);
}
