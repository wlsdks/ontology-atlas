//! Every permission question of every recording, read as the page read it, and handed to the judge.
//!
//! `page/questions.jsonl` is what the page's `toPermissionRequest` and its memory of told calls made of
//! each on 2026-12-25; `page/modes.jsonl` what its `partitionModes` made of each list of modes.

use std::collections::HashMap;

use agent_programs::{Adapter, AskedFor, ModeKind, ServerCall, Stated, ToldCall, adapter_of};
use agent_protocol::test_goldens::{Entry, all_goldens, entries, value};
use agent_protocol::{
    AgentAsk, AgentLine, AgentNews, AgentSaid, ModeChoice, ModeId, OptionKind, PermissionRequest,
    RequestId, SessionUpdate, ToolCallId, ToolKind,
};
use serde_json::{Value, json};
use turn_judge as judge;

const CODEX: &str = "codex-acp";

/// The program whose way of asking a recording holds: the scripts told by the page's stand-in agent
/// play Codex.
fn adapter_in(recording: &str) -> Adapter {
    let is_codex = recording.starts_with("turn-")
        || ["codex", "correlated"]
            .iter()
            .any(|part| recording.contains(part));
    adapter_of(if is_codex { CODEX } else { "claude-acp" })
}

struct Question {
    recording: &'static str,
    id: RequestId,
    request: Box<PermissionRequest>,
    /// `None` when nobody told of its call.
    asking: Option<AskedFor>,
}

fn questions_in((recording, golden): (&'static str, &'static str)) -> Vec<Question> {
    let adapter = adapter_in(recording);
    let mut told: HashMap<ToolCallId, ServerCall> = HashMap::new();
    let mut questions = Vec::new();
    for entry in entries(golden) {
        let Entry::FromAgent(line) = entry else {
            continue;
        };
        match AgentLine::read(line).into_said() {
            Ok(AgentSaid::Tells(AgentNews::Update { update, .. })) => {
                let (SessionUpdate::ToolCall(call) | SessionUpdate::ToolCallUpdate(call)) = update
                else {
                    continue;
                };
                let Some(id) = call.tool_call_id.clone() else {
                    continue;
                };
                match (adapter.requests.told_call)(&call) {
                    ToldCall::Nothing => {}
                    ToldCall::OfAServer(call) => drop(told.insert(id, call)),
                    ToldCall::Unsaid => drop(told.remove(&id)),
                }
            }
            Ok(AgentSaid::Asks {
                id,
                ask: AgentAsk::Permission(request),
            }) => {
                let call = request.call().and_then(|call| call.tool_call_id.as_ref());
                let told = call.and_then(|call| told.remove(call));
                questions.push(Question {
                    recording,
                    id,
                    asking: adapter.read(&request, told).ok(),
                    request,
                });
            }
            _ => {}
        }
    }
    questions
}

fn questions() -> Vec<Question> {
    all_goldens().flat_map(questions_in).collect()
}

fn answer(question: &Question) -> Value {
    let mut answer = json!({ "recording": question.recording, "ask": value(question.id.text()) });
    let read = match &question.asking {
        None => json!({ "refused": true }),
        Some(AskedFor::Unreadable) => json!({
            "tool": null, "isVerified": false, "kind": null, "path": null, "listed": [],
            "server": null, "ofCall": null, "isAskedByAServer": false, "title": null,
            "arguments": {}, "options": [],
        }),
        Some(AskedFor::Stated(stated)) => {
            let tool = stated.tool.as_ref();
            let options = stated.options.iter();
            let options: Vec<_> = options
                .map(|offer| [offer.id.as_str(), offer.kind.as_str()])
                .collect();
            json!({
                "tool": tool.map(|tool| &tool.name),
                "isVerified": tool.is_some_and(|tool| tool.named_in.is_verified()),
                "kind": stated.kind.as_ref().map(ToolKind::as_str),
                "path": stated.path,
                "listed": stated.listed,
                "server": tool.and_then(|tool| tool.server.as_ref()),
                "ofCall": stated.of_call.as_ref().map(ToolCallId::as_str),
                "isAskedByAServer": stated.asked_by.is_some(),
                "title": stated.title,
                "arguments": stated.arguments,
                "options": options,
            })
        }
    };
    let read = read.as_object().expect("an object").clone();
    answer.as_object_mut().expect("an object").extend(read);
    answer
}

#[test]
fn every_recorded_question_reads_as_the_page_read_it() {
    let page: Vec<Value> = include_str!("page/questions.jsonl")
        .lines()
        .map(value)
        .collect();
    let mut ours: Vec<Value> = questions().iter().map(answer).collect();
    assert_eq!(ours.len(), page.len());
    for read in page {
        let at = ours
            .iter()
            .position(|ours| ours["recording"] == read["recording"] && ours["ask"] == read["ask"]);
        let at = at.unwrap_or_else(|| panic!("not read here: {read}"));
        assert_eq!(ours.remove(at), read);
    }
}

#[test]
fn every_recorded_list_of_modes_reads_as_the_page_read_it() {
    for list in include_str!("page/modes.jsonl").lines().map(value) {
        let adapter = adapter_of(list["program"].as_str().expect("a program"));
        let offered: Vec<ModeChoice> =
            serde_json::from_str(&list["listed"].to_string()).expect("a list of modes");
        for (kind, name) in [
            (ModeKind::Asks, "asks"),
            (ModeKind::Unchecked, "unchecked"),
            (ModeKind::NeverAsks, "hidden"),
        ] {
            let ids = offered.iter().filter_map(|choice| choice.id.as_ref());
            let of_kind = ids.filter(|id| adapter.modes.kind(&offered, id) == kind);
            let of_kind: Vec<&str> = of_kind.map(ModeId::as_str).collect();
            assert_eq!(json!(of_kind), list[name], "{name}: {list}");
        }
        let asking = adapter.asking_mode.expect("a mode that asks");
        assert!(adapter.modes.asks.contains(&asking));
    }
}

const fn option_kind(kind: &OptionKind) -> judge::OptionKind {
    match kind {
        OptionKind::AllowOnce => judge::OptionKind::AllowOnce,
        OptionKind::AllowAlways => judge::OptionKind::AllowAlways,
        OptionKind::RejectOnce => judge::OptionKind::RejectOnce,
        OptionKind::RejectAlways => judge::OptionKind::RejectAlways,
        OptionKind::Unknown(_) => judge::OptionKind::Other,
    }
}

/// A mandate that lets a turn read and write in `/work`, and facts that stand in no way.
fn judged(id: &str, stated: &Stated) -> judge::Verdict {
    let tool = stated.tool.as_ref();
    let listed: Vec<&str> = stated.listed.iter().map(String::as_str).collect();
    let options = stated.options.iter().map(|offer| judge::Offered {
        id: offer.id.as_str(),
        kind: option_kind(&offer.kind),
    });
    let options: Vec<_> = options.collect();
    let shown = stated.shown();
    let request = judge::Request {
        question: judge::Question::OfAProgram {
            asked: judge::Asked { id, shown: &shown },
            options: &options,
        },
        call: judge::Call::Hosted(judge::HostedCall {
            tool: tool.map(|tool| tool.name.as_str()),
            name_is: if tool.is_some_and(|tool| tool.named_in.is_verified()) {
                judge::ToolName::Verified
            } else {
                judge::ToolName::Stated
            },
            kind: stated.kind.as_ref().map(ToolKind::as_str),
            review: judge::Review::Permission,
            path: stated.path.as_deref(),
            listed: &listed,
            arguments: &stated.arguments,
            atlas_server: Some("atlas-vault"),
        }),
    };
    let mandate = judge::Mandate::new(judge::TurnStart {
        turn: judge::TurnId {
            conversation: "c1".to_string(),
            turn: "t1".to_string(),
        },
        started_by: judge::StartedBy::Person,
        folders: judge::OpenedFolders::new("/work", None),
        asking: judge::Asking::ByTheRule,
        work: judge::Work::Changes,
        within: None,
        tools: judge::TurnTools::default(),
    });
    let facts = judge::JudgeFacts {
        place: judge::Known::Yes(judge::Placed::Elsewhere),
        agent_runs: judge::Known::Yes(judge::AgentRuns::InTheVault),
        undo: judge::Known::Yes(judge::Undo::Ready),
        copies: judge::Known::Yes(judge::Copies::EveryFile),
        organization_fits: judge::Known::Yes(None),
        removals: judge::Known::Yes(judge::TurnRemovals::Counted { so_far: 0 }),
        card_slot: judge::Known::Yes(judge::CardSlot::Open),
    };
    judge::judge(Some(&mandate), &request, &facts)
}

/// The words of a command never pass for the tool they spell, and a server of a project's settings file
/// never for Atlas's own.
#[test]
fn a_judge_asked_with_a_question_lets_only_atlas_s_own_reads_go() {
    let mut went = Vec::new();
    for question in questions() {
        let Some(AskedFor::Stated(stated)) = &question.asking else {
            continue;
        };
        assert_eq!(
            stated.path.as_deref(),
            judge::first_path(&stated.arguments),
            "the judge looks for a path in the same arguments"
        );
        if let judge::Verdict::Allow(_) = judged(question.id.text(), stated) {
            went.push(format!("{} {}", question.recording, question.id.text()));
        }
    }
    let names = ["1", "2", "3"].map(|id| format!("permission-names {id}"));
    let recorded = "programs/claude-agent-acp-0.119.2/tool-server-calls 0";
    let mut expected = names.to_vec();
    expected.insert(0, "permission-correlated 82".to_string());
    expected.push(recorded.to_string());
    assert_eq!(went, expected);
}

#[test]
fn what_was_shown_changes_with_everything_a_rule_reads() {
    let all = questions();
    let shown = |question: &Question| match &question.asking {
        Some(AskedFor::Stated(stated)) => Some(stated.shown()),
        _ => None,
    };
    let of_one: Vec<_> = all
        .iter()
        .filter(|question| question.recording == "permission-correlated")
        .collect();
    let [patch, _, ticket, _] = of_one.as_slice() else {
        panic!("four questions");
    };
    assert_eq!(patch.request.title(), ticket.request.title());
    assert_ne!(shown(patch), shown(ticket), "another tool of another call");
}
