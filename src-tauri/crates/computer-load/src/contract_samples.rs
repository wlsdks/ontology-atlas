use std::collections::BTreeMap;

use agents_at_work::agent_tool::AgentTool;
use agents_at_work::plain_text::PlainText;
use agents_at_work::sampled_answers::{NOW_MS, assert_answers_and_hides_names};

use crate::load::agents_elsewhere::AgentElsewhere;
use crate::load::attribute::{LoadGroup, SessionLoad, ToolGroup};
use crate::load::commands::{CommandLoad, Turn};
use crate::load::folders::ServerWorktreeId;
use crate::load::ports::{PortHolder, PortRow};
use crate::load::programs::{OutsideProgram, OutsidePrograms, ProgramSum, RestOfPrograms};
use crate::load::weights::{WeighedHolder, Weight};
use crate::load::{LoadRead, LoadStatus, MacLoad, Pressure};

const GIB: u64 = 1024 * 1024 * 1024;
const MIB: u64 = 1024 * 1024;

fn text(words: &str) -> PlainText {
    PlainText::name(words).expect("visible text")
}

fn agent_elsewhere() -> AgentElsewhere {
    AgentElsewhere {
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
            commands: vec![],
            step_cpu_cores: None,
        },
    }
}

fn weights() -> Vec<Weight> {
    vec![
        Weight {
            who: WeighedHolder::Session { pid: 301 },
            share: 0.1875,
        },
        Weight {
            who: WeighedHolder::Program {
                name: text("Sample Browser"),
                app: Some(text("org.example.browser")),
            },
            share: 0.125,
        },
        Weight {
            who: WeighedHolder::Agent {
                tool: AgentTool::Codex,
                folder: vec![text("sample-warehouse")],
            },
            share: 0.125,
        },
    ]
}

fn outside_programs() -> OutsidePrograms {
    OutsidePrograms {
        programs: vec![
            OutsideProgram {
                name: text("Sample Browser"),
                app: Some(text("org.example.browser")),
                plain: None,
                sum: ProgramSum {
                    count: 9,
                    cpu_cores: Some(0.75),
                    memory_bytes: 4 * GIB,
                },
            },
            OutsideProgram {
                name: text("Sample Database"),
                app: Some(text("org.example.database")),
                plain: None,
                sum: ProgramSum {
                    count: 1,
                    cpu_cores: None,
                    memory_bytes: 256 * MIB,
                },
            },
        ],
        rest: Some(RestOfPrograms {
            programs: 12,
            sum: ProgramSum {
                count: 31,
                cpu_cores: Some(0.25),
                memory_bytes: GIB,
            },
        }),
        agents: vec![agent_elsewhere()],
    }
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
                commands: vec![CommandLoad {
                    started_at_ms: NOW_MS - 90_000,
                    memory_bytes: GIB,
                    cpu_cores: Some(1.75),
                    turn: Some(Turn {
                        waited_from_ms: NOW_MS - 89_000,
                        came_at_ms: Some(NOW_MS - 30_000),
                    }),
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
                is_server: true,
                ports: vec![3000],
                holder: PortHolder::Session { pid: 301 },
                tool: ToolGroup::Node,
                name: None,
                app: None,
                script: Some(text("vite.js")),
                folder: vec![text("feat-export-csv"), text("web")],
                worktree_id: Some(ServerWorktreeId("feat-export-csv".to_owned())),
                started_at: Some(NOW_MS / 1000 - 2_460),
                memory_bytes: Some(512 * MIB),
                stop_pid: Some(311),
                is_airplay: false,
            },
            PortRow {
                is_server: false,
                ports: vec![5432, 5433],
                holder: PortHolder::Outside,
                tool: ToolGroup::Other,
                name: Some(text("Sample Database")),
                app: Some(text("org.example.database")),
                script: None,
                folder: vec![],
                worktree_id: None,
                started_at: None,
                memory_bytes: None,
                stop_pid: None,
                is_airplay: false,
            },
            PortRow {
                is_server: true,
                ports: vec![8080, 8081],
                holder: PortHolder::OutsideAgent,
                tool: ToolGroup::Node,
                name: None,
                app: None,
                script: Some(text("serve-built-folder.mjs")),
                folder: vec![text("sample-shop")],
                worktree_id: None,
                started_at: Some(NOW_MS / 1000 - 4_080),
                memory_bytes: Some(128 * MIB),
                stop_pid: None,
                is_airplay: false,
            },
        ]),
        outside_programs: Some(outside_programs()),
        weights: weights(),
    };
    assert_answers_and_hides_names(include_str!("contract_samples/load-ports.json"), &answer);
}
