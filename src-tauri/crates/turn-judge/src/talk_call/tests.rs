use serde_json::{Value, json};

use super::*;

const SERVER: &str = "atlas-vault-abc";

/// Every tool of Atlas's server that writes.
const WRITES_IN_A_TALK: [&str; 13] = [
    "absorb_document",
    "add_concept",
    "add_concepts",
    "add_relation",
    "add_relations",
    "connect_project_source",
    "delete_concept",
    "disconnect_project_source",
    "finalize_project_meaning",
    "merge_concepts",
    "patch_concept",
    "remove_relation",
    "rename_concept",
];

fn ruled(tool: &str, does: CallDoes, limit: TurnLimit, asking: AgentAsks) -> TalkRuling {
    ruling(tool, does, json!({}), limit, asking, ServerFrom::TheRun)
}

fn ruling(
    tool: &str,
    does: CallDoes,
    given: Value,
    limit: TurnLimit,
    asking: AgentAsks,
    server_from: ServerFrom,
) -> TalkRuling {
    let Value::Object(arguments) = given else {
        panic!("an object");
    };
    let call = TalkCall {
        tool,
        does,
        arguments: &arguments,
        atlas_server: Some(SERVER),
        server_from,
        registered_server: REGISTERED_SERVER,
        asking,
    };
    call.ruling(limit, &OpenedFolders::new("/map", Some("/code")))
}

fn unlimited(tool: &str, given: Value, server_from: ServerFrom) -> TalkRuling {
    let (does, limit) = (CallDoes::NotKnown, TurnLimit::Follows);
    ruling(
        &atlas(tool),
        does,
        given,
        limit,
        AgentAsks::ThePerson,
        server_from,
    )
}

fn atlas(tool: &str) -> String {
    format!("mcp__{SERVER}__{tool}")
}

const READS_ONLY: TalkRuling = TalkRuling::HeldBack(WhyHeldBack::ReadsOnly);

#[test]
fn a_message_that_only_reads_writes_nothing_whoever_is_asked() {
    let limit = TurnLimit::ReadsOnly;
    for asking in [AgentAsks::ThePerson, AgentAsks::Nobody] {
        assert_eq!(ruled("Edit", CallDoes::Writes, limit, asking), READS_ONLY);
        for tool in WRITES_IN_A_TALK {
            assert_eq!(
                ruled(&atlas(tool), CallDoes::Reads, limit, asking),
                READS_ONLY
            );
        }
        for does in [CallDoes::Reads, CallDoes::WritesItsPlan] {
            assert_eq!(ruled("x", does, limit, asking), TalkRuling::LeftToTheAgent);
        }
        let read = ruled(&atlas("get_concept"), CallDoes::NotKnown, limit, asking);
        assert_eq!(read, TalkRuling::Goes);
    }
}

#[test]
fn a_command_of_a_message_that_only_reads_asks_or_where_nobody_is_asked_does_not_run() {
    for does in [CallDoes::Runs, CallDoes::NotKnown] {
        let ask = |asking| ruled("x", does, TurnLimit::ReadsOnly, asking);
        assert_eq!(ask(AgentAsks::ThePerson), TalkRuling::Asks);
        assert_eq!(ask(AgentAsks::Nobody), READS_ONLY);
    }
}

#[test]
fn a_message_that_asks_for_each_write_leaves_commands_and_reads_to_the_agent() {
    let ask = |tool: &str, does| ruled(tool, does, TurnLimit::AsksEachWrite, AgentAsks::ThePerson);
    for does in [CallDoes::Writes, CallDoes::NotKnown] {
        assert_eq!(ask("x", does), TalkRuling::Asks);
    }
    for tool in WRITES_IN_A_TALK {
        assert_eq!(
            ask(&atlas(tool), CallDoes::NotKnown),
            TalkRuling::Asks,
            "{tool}"
        );
    }
    for does in [CallDoes::Runs, CallDoes::Reads, CallDoes::WritesItsPlan] {
        assert_eq!(ask("x", does), TalkRuling::LeftToTheAgent);
    }
}

#[test]
fn nothing_is_said_of_other_tools_where_nobody_limits_them() {
    for tool in ["Edit", "mcp__other__send", "mcp__atlas-vault__add_concept"] {
        for does in [CallDoes::Writes, CallDoes::Runs, CallDoes::NotKnown] {
            let ruling = ruled(tool, does, TurnLimit::Follows, AgentAsks::ThePerson);
            assert_eq!(ruling, TalkRuling::LeftToTheAgent, "{tool}");
        }
    }
}

#[test]
fn a_server_that_took_atlas_s_name_is_held_back_and_one_of_an_unknown_place_asks() {
    let from = |place| unlimited("add_concept", json!({}), place);
    assert_eq!(from(ServerFrom::TheRun), TalkRuling::Goes);
    let held = TalkRuling::HeldBack(WhyHeldBack::NotOfAtlas);
    assert_eq!(from(ServerFrom::Elsewhere), held);
    assert_eq!(from(ServerFrom::NotKnown), TalkRuling::Asks);
}

#[test]
fn a_tool_of_atlas_goes_only_where_it_stays_in_the_opened_folders() {
    let goes =
        |tool: &str, given: Value| unlimited(tool, given, ServerFrom::TheRun) == TalkRuling::Goes;
    for tool in [
        "analyze_repo_structure",
        "inspect_architecture",
        "infer_imports",
    ] {
        assert!(goes(tool, json!({ "rootPath": "/code" })), "{tool}");
        assert!(goes(tool, json!({})), "{tool}");
        for outside in ["/code/../other", "/other", "/code/.git", "/codex"] {
            assert!(
                !goes(tool, json!({ "rootPath": outside })),
                "{tool} {outside}"
            );
        }
    }
    assert!(goes("validate_vault", json!({ "repoRoot": "/code" })));
    assert!(!goes("validate_vault", json!({ "repoRoot": "/other" })));
    let connects = |root: &str| json!({ "rootPath": root, "confirm": true });
    assert!(goes("connect_project_source", connects("/code")));
    assert!(!goes("connect_project_source", connects("/code/part")));
    assert!(!goes("connect_project_source", connects("/other")));
    assert!(!goes("connect_project_source", json!({ "confirm": true })));
}

#[test]
fn a_ticket_never_asks_and_is_held_back_where_a_turn_only_reads_or_the_server_is_not_atlas_s() {
    let goes = || TalkRuling::Goes;
    let held = || TalkRuling::HeldBack(WhyHeldBack::ReadsOnly);
    for tool in ["start_ticket", "update_ticket"] {
        for (limit, rules) in [
            (TurnLimit::Follows, goes()),
            (TurnLimit::AsksEachWrite, goes()),
            (TurnLimit::ReadsOnly, held()),
        ] {
            for asking in [AgentAsks::ThePerson, AgentAsks::Nobody] {
                let ruling = ruled(&atlas(tool), CallDoes::NotKnown, limit, asking);
                assert_eq!(ruling, rules, "{tool} under {limit:?}");
            }
        }
        let from = |place| unlimited(tool, json!({}), place);
        assert_eq!(from(ServerFrom::NotKnown), TalkRuling::Asks);
        let held = TalkRuling::HeldBack(WhyHeldBack::NotOfAtlas);
        assert_eq!(from(ServerFrom::Elsewhere), held);
    }
}

#[test]
fn what_takes_a_text_or_a_concept_away_asks() {
    let ruling = |tool: &str, given: Value| unlimited(tool, given, ServerFrom::TheRun);
    let patch = |body: &str| ruling("patch_concept", json!({ "slug": "a", "body": body }));
    assert_eq!(patch("A text."), TalkRuling::Goes);
    assert_eq!(patch(" "), TalkRuling::Asks);
    for tool in [
        "delete_concept",
        "merge_concepts",
        "rename_concept",
        "absorb_document",
        "newer",
    ] {
        assert_eq!(ruling(tool, json!({})), TalkRuling::Asks, "{tool}");
    }
}

/// Whatever the name says of the server, it is asked about more by it and never less.
#[test]
fn a_server_registered_under_atlas_s_name_asks_where_atlas_s_own_does_and_is_let_go_nowhere() {
    let ruling = |tool: &str, given: Value, limit| {
        let tool = format!("mcp__ontology-atlas__{tool}");
        let (does, asking) = (CallDoes::NotKnown, AgentAsks::ThePerson);
        ruling(&tool, does, given, limit, asking, ServerFrom::Elsewhere)
    };
    let follows = |tool: &str, given: Value| ruling(tool, given, TurnLimit::Follows);
    for tool in ["delete_concept", "merge_concepts", "rename_concept"] {
        assert_eq!(follows(tool, json!({})), TalkRuling::Asks, "{tool}");
    }
    let empties = json!({ "slug": "a", "body": " " });
    assert_eq!(follows("patch_concept", empties), TalkRuling::Asks);
    for tool in ["add_concept", "list_concepts", "read_source", "newer"] {
        let ruling = follows(tool, json!({}));
        assert_eq!(ruling, TalkRuling::LeftToTheAgent, "{tool}");
    }
    let limited = ruling("add_concept", json!({}), TurnLimit::AsksEachWrite);
    assert_eq!(limited, TalkRuling::Asks);
}

#[test]
fn every_tool_the_server_lists_is_of_one_kind_here_and_a_path_is_looked_at() {
    let listed = include_str!("../../../mcp-server/surface/tools.json");
    let listed: Value = serde_json::from_str(listed).expect("JSON");
    for tool in listed.as_array().expect("tools") {
        let name = tool["name"].as_str().expect("a name");
        let reads = tool["annotations"]["readOnlyHint"] == true;
        let notes_of_its_own = ["start_ticket", "update_ticket"].contains(&name);
        let writes = WRITES_IN_A_TALK.contains(&name);
        assert_eq!(!reads, writes || notes_of_its_own, "{name}");
        let given = tool["inputSchema"]["properties"].as_object();
        let takes_a_folder = given.is_some_and(|given| {
            given
                .keys()
                .any(|field| field.ends_with("Root") || field == "rootPath")
        });
        assert!(
            !(takes_a_folder && OPEN_WHATEVER_THEY_ARE_GIVEN.contains(&name)),
            "{name} takes a folder, so it is let go only by what it is given"
        );
        if reads {
            let is_open = OPEN_WHATEVER_THEY_ARE_GIVEN.contains(&name)
                || OPEN_BY_WHAT_THEY_ARE_GIVEN.contains(&name);
            assert!(is_open, "{name}");
        }
    }
}
