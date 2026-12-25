//! The rule against what the page's TypeScript answered before it moved here: every tool with every
//! argument missing, of a wrong type, outside, hidden, climbing and in the Windows spelling, and the
//! requests of a hosted agent.

use agent_writes::{
    Arguments, Asking, Because, Copies, HostedRequest, HostedVerdict, OpenedFolders, Placed,
    Review, ToolCall, ToolName, TurnRemovals, Undo, WriteVerdict, first_path,
};
use serde_json::{Value, json};

fn golden(text: &str) -> Value {
    serde_json::from_str(text).expect("the recorded table is JSON")
}

fn list<'a>(from: &'a Value, name: &str) -> &'a [Value] {
    from[name].as_array().expect("a list")
}

fn arguments(value: &Value) -> Arguments {
    value.as_object().expect("arguments").clone()
}

/// Each base alone, then with one key set to each of its values, as the table was written.
fn recorded_arguments(table: &Value) -> Vec<Arguments> {
    let mut all = Vec::new();
    for base in list(table, "bases").iter().map(arguments) {
        all.push(base.clone());
        for group in list(table, "keys") {
            let values = list(table, group["values"].as_str().expect("a name"));
            for key in list(group, "keys") {
                for value in values {
                    let mut laid = base.clone();
                    laid.insert(key.as_str().expect("a key").to_string(), value.clone());
                    all.push(laid);
                }
            }
        }
    }
    all
}

fn told(verdict: HostedVerdict) -> Value {
    match verdict {
        HostedVerdict::Applies { target, removes } => {
            json!({ "target": target, "removes": removes })
        }
        _ => Value::Null,
    }
}

fn hosted(request: &HostedRequest<'_>, vault: Option<&str>, project: Option<&str>) -> Value {
    let opened = OpenedFolders::new(vault.unwrap_or_default(), project);
    told(request.write_verdict(&opened, |_| Copies::EveryFile))
}

fn answer_to(tool: &str, arguments: &Arguments, place: &Value) -> Value {
    let (vault, project) = (place["vault"].as_str(), place["project"].as_str());
    let named = format!("mcp__atlas-vault__{tool}");
    let asked = |review| {
        let request = HostedRequest {
            tool: Some(&named),
            name_is: ToolName::Stated,
            kind: Some("other"),
            review,
            path: None,
            listed: &[],
            placed: Placed::Elsewhere,
            arguments,
            atlas_server: Some("atlas-vault"),
            organization_fits: None,
            removals: TurnRemovals::Counted { so_far: 0 },
        };
        hosted(&request, vault, project)
    };
    let built_in = vault.map(|vault| {
        let opened = OpenedFolders::new(vault, project);
        let call = ToolCall {
            tool,
            arguments,
            opened: &opened,
        };
        json!({
            "reads": call.reads_opened_folders(),
            "previews": call.may_preview(),
            "touches": call.written_files(),
        })
    });
    json!({
        "write": asked(Review::OntologyWrite),
        "read": asked(Review::Permission),
        "builtIn": built_in,
    })
}

/// The page asked whether a write may apply apart from which files it names; a write goes when both
/// say so, and never as a preview.
fn applies(tool: &str, arguments: &Arguments, place: &Value) -> Option<bool> {
    let opened = OpenedFolders::new(place["vault"].as_str()?, place["project"].as_str());
    let call = ToolCall {
        tool,
        arguments,
        opened: &opened,
    };
    let verdict = call.write_verdict(Asking::ByTheRule, Undo::Ready, |_| Copies::EveryFile);
    Some(verdict == WriteVerdict::Applies)
}

#[test]
fn every_tool_answers_what_the_page_answered() {
    let table = golden(include_str!("goldens/tool-calls.json"));
    let cases = recorded_arguments(&table);
    let mut differing = Vec::new();
    let mut compared = 0;
    for row in list(&table, "rows") {
        let tool = row["tool"].as_str().expect("a tool");
        let index = |value: &Value| usize::try_from(value.as_u64().expect("a number")).unwrap();
        let place = &list(&table, "places")[index(&row["place"])];
        let answers = list(row, "runs").iter().flat_map(|run| {
            std::iter::repeat_n(&list(&table, "answers")[index(&run[0])], index(&run[1]))
        });
        let mut answered = 0;
        for (arguments, was) in cases.iter().zip(answers) {
            answered += 1;
            let mut was = was.clone();
            let applied = was["builtIn"].as_object_mut().map(|built_in| {
                built_in.remove("applies") == Some(Value::Bool(true))
                    && !built_in["touches"].is_null()
                    && arguments.get("confirm") != Some(&Value::Bool(false))
            });
            if answer_to(tool, arguments, place) != was
                || applies(tool, arguments, place) != applied
            {
                differing.push(format!("{tool} {arguments:?} in {place}: was {was}"));
            }
        }
        assert_eq!(answered, cases.len(), "{tool}: a case has no answer");
        compared += answered;
    }
    assert!(compared > 500_000, "only {compared} cases were compared");
    assert!(
        differing.is_empty(),
        "{} of {compared} answers changed, the first: {:#?}",
        differing.len(),
        &differing[..differing.len().min(5)]
    );
}

#[test]
fn every_request_answers_what_the_page_answered() {
    let table = golden(include_str!("goldens/requests.json"));
    let base = arguments(&table["base"]);
    let mut differing = Vec::new();
    for row in list(&table, "rows") {
        let mut asked = base.clone();
        asked.extend(arguments(&row["asked"]));
        let text = |name: &str| asked[name].as_str();
        let given = arguments(&asked["rawInput"]);
        let request = HostedRequest {
            tool: text("toolName"),
            name_is: if asked["correlated"] == json!(true) {
                ToolName::Verified
            } else {
                ToolName::Stated
            },
            kind: text("toolKind"),
            review: match text("reviewKind") {
                Some("ontology-write") => Review::OntologyWrite,
                _ => Review::Permission,
            },
            path: text("filePath"),
            listed: &[],
            placed: match text("pathVerdict") {
                Some("allow-inside-vault") => Placed::InVault,
                _ => Placed::Elsewhere,
            },
            arguments: &given,
            atlas_server: text("server"),
            organization_fits: text("fits"),
            removals: TurnRemovals::Counted { so_far: 0 },
        };
        if hosted(&request, text("vault"), None) != row["answer"] {
            differing.push(row.to_string());
        }
    }
    assert!(
        differing.is_empty(),
        "{} answers changed, the first: {:#?}",
        differing.len(),
        &differing[..differing.len().min(5)]
    );
}

fn patch() -> Arguments {
    arguments(&json!({ "slug": "capabilities/pay", "body": "Charges a card." }))
}

#[test]
fn the_setting_then_the_undo_copy_hold_a_write_the_rule_lets_pass() {
    let (patch, opened) = (patch(), OpenedFolders::new("/vault", None));
    let call = ToolCall {
        tool: "patch_concept",
        arguments: &patch,
        opened: &opened,
    };
    let unasked = |_: &[String]| panic!("the store is asked about a write that waits anyway");
    assert_eq!(
        call.write_verdict(Asking::EveryWrite, Undo::NotReady, unasked),
        WriteVerdict::Waits(Because::AskEveryWrite)
    );
    assert_eq!(
        call.write_verdict(Asking::ByTheRule, Undo::NotReady, unasked),
        WriteVerdict::Waits(Because::UndoNotReady)
    );
    let copied = |copies| {
        call.write_verdict(Asking::ByTheRule, Undo::Ready, |files| {
            assert_eq!(files, ["capabilities/pay.md"]);
            copies
        })
    };
    assert_eq!(
        copied(Copies::NotEvery),
        WriteVerdict::Waits(Because::Policy)
    );
    assert_eq!(copied(Copies::EveryFile), WriteVerdict::Applies);
}

#[test]
fn a_preview_the_model_asked_for_never_applies_whatever_the_setting() {
    let mut preview = patch();
    preview.insert("confirm".to_string(), Value::Bool(false));
    let opened = OpenedFolders::new("/vault", None);
    let call = ToolCall {
        tool: "patch_concept",
        arguments: &preview,
        opened: &opened,
    };
    for asking in [Asking::EveryWrite, Asking::ByTheRule] {
        assert_eq!(
            call.write_verdict(asking, Undo::Ready, |_| Copies::EveryFile),
            WriteVerdict::Waits(Because::Policy)
        );
    }
}

fn removal(arguments: &Arguments, removals: TurnRemovals) -> HostedRequest<'_> {
    HostedRequest {
        tool: Some("mcp__atlas-vault__delete_concept"),
        name_is: ToolName::Stated,
        kind: Some("other"),
        review: Review::OntologyWrite,
        path: None,
        listed: &[],
        placed: Placed::Elsewhere,
        arguments,
        atlas_server: Some("atlas-vault"),
        organization_fits: None,
        removals,
    }
}

#[test]
fn the_sixth_removal_of_a_turn_waits_until_the_person_allows_the_rest() {
    let opened = OpenedFolders::new("/vault", None);
    let confirmed = arguments(&json!({ "slug": "capabilities/old", "confirm": true }));
    let verdict = |removals| {
        removal(&confirmed, removals).write_verdict(&opened, |_| panic!("a removal edits no file"))
    };
    let applies = HostedVerdict::Applies {
        target: "delete_concept".to_string(),
        removes: Some("capabilities/old".to_string()),
    };
    assert_eq!(verdict(TurnRemovals::Counted { so_far: 4 }), applies);
    assert_eq!(
        verdict(TurnRemovals::Counted { so_far: 5 }),
        HostedVerdict::AsksOverBudget {
            target: "delete_concept".to_string(),
            removes: "capabilities/old".to_string(),
        }
    );
    assert_eq!(verdict(TurnRemovals::RestAllowed {}), applies);

    let dry_run = arguments(&json!({ "slug": "capabilities/old" }));
    assert_eq!(
        removal(&dry_run, TurnRemovals::Counted { so_far: 5 })
            .write_verdict(&opened, |_| Copies::EveryFile),
        HostedVerdict::Applies {
            target: "delete_concept".to_string(),
            removes: None,
        },
        "a dry run removes nothing"
    );
}

#[test]
fn a_hosted_edit_waits_when_no_undo_copies_its_file() {
    let given = Arguments::new();
    let edit = HostedRequest {
        tool: Some("Edit"),
        kind: Some("edit"),
        review: Review::Permission,
        path: Some("/vault/a.md"),
        placed: Placed::InVault,
        ..removal(&given, TurnRemovals::Counted { so_far: 0 })
    };
    let opened = OpenedFolders::new("/vault", None);
    assert_eq!(
        edit.write_verdict(&opened, |_| Copies::NotEvery),
        HostedVerdict::Asks
    );
    let applies = edit.write_verdict(&opened, |file| {
        assert_eq!(file, "/vault/a.md");
        Copies::EveryFile
    });
    assert_eq!(
        applies,
        HostedVerdict::Applies {
            target: "a.md".to_string(),
            removes: None,
        }
    );
}

/// A build that stopped at one of its own steps would wait on a card nobody watches.
#[test]
fn every_step_of_a_map_build_applies_in_both_shapes_a_hosted_agent_sends() {
    let root = "/code";
    let slug = "capabilities/refund";
    let steps = [
        ("analyze_repo_structure", json!({ "rootPath": root })),
        (
            "analyze_repo_structure",
            json!({ "rootPath": root, "sourceReads": [{ "path": "src/refund.ts", "symbol": "refund" }] }),
        ),
        ("infer_imports", json!({ "rootPath": "/code/src" })),
        (
            "add_concepts",
            json!({ "concepts": [
                { "slug": "domains/billing", "kind": "domain", "title": "Billing" },
                { "slug": slug, "kind": "capability", "title": "Refund" },
            ] }),
        ),
        (
            "add_relations",
            json!({ "relations": [{ "from": slug, "to": "domains/billing", "type": "depends_on" }] }),
        ),
        (
            "patch_concept",
            json!({ "slug": slug, "body": "What a refund is." }),
        ),
        (
            "patch_concept",
            json!({ "slug": slug, "frontmatter": { "dependencies": null } }),
        ),
        (
            "remove_relation",
            json!({ "from": slug, "to": "domains/billing", "confirm": true }),
        ),
        (
            "remove_relation",
            json!({ "from": slug, "to": "a", "replaceWith": "b", "confirm": true }),
        ),
        (
            "rename_concept",
            json!({ "oldSlug": slug, "newSlug": "capabilities/refunds", "confirm": true }),
        ),
        (
            "rename_concept",
            json!({ "oldSlug": slug, "newKind": "element", "domain": "domains/billing", "confirm": true }),
        ),
        (
            "connect_project_source",
            json!({ "projectSlug": "project" }),
        ),
        (
            "connect_project_source",
            json!({ "projectSlug": "project", "rootPath": root, "confirm": true }),
        ),
        (
            "disconnect_project_source",
            json!({ "projectSlug": "project", "confirm": true }),
        ),
        (
            "finalize_project_meaning",
            json!({ "projectSlug": "project", "answers": [] }),
        ),
    ];
    let opened = OpenedFolders::new("/code/atlas", Some(root));
    let ask = |tool: &str, given: &Value, kind, name_is| {
        let given = arguments(given);
        let name = format!("mcp__atlas-vault__{tool}");
        HostedRequest {
            tool: Some(&name),
            path: first_path(&given),
            kind: Some(kind),
            name_is,
            review: match tool {
                "analyze_repo_structure" | "infer_imports" => Review::Permission,
                _ => Review::OntologyWrite,
            },
            ..removal(&given, TurnRemovals::Counted { so_far: 0 })
        }
        .write_verdict(&opened, |_| Copies::NotEvery)
    };
    for (kind, name_is) in [("other", ToolName::Stated), ("execute", ToolName::Verified)] {
        for (tool, given) in &steps {
            assert_eq!(
                ask(tool, given, kind, name_is),
                HostedVerdict::Applies {
                    target: (*tool).to_string(),
                    removes: None,
                },
                "{tool} {given} as {kind}"
            );
        }
        let forced = json!({ "slug": slug, "confirm": true, "force": true });
        assert_eq!(
            ask("delete_concept", &forced, kind, name_is),
            HostedVerdict::Asks
        );
        let outside = json!({ "rootPath": "/Users/me" });
        assert_eq!(
            ask("analyze_repo_structure", &outside, kind, name_is),
            HostedVerdict::Asks
        );
    }
}
