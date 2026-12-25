//! The rule against what the page's TypeScript answered before it moved here: every tool with every
//! argument missing, of a wrong type, outside, hidden, climbing and in the Windows spelling, and the
//! requests of a hosted agent.

use serde_json::{Value, json};
use turn_judge::{
    Allowed, Arguments, Because, BuiltInCall, Call, Copies, Fact, HostedCall, JudgeFacts, Known,
    ListedAs, Mandate, Narrowing, OpenedFolders, Placed, Question, Request, Review, ToolName,
    TurnRemovals, Undo, Verdict, WithUndo, first_path, judge, turns_on,
};

use crate::support::{
    KNOWN, QUESTION, allowed, applies, arguments, atlas_write, edit, mandate, mandate_in,
    of_a_note, placed,
};

fn golden(text: &str) -> Value {
    serde_json::from_str(text).expect("the recorded table is JSON")
}

fn list<'a>(from: &'a Value, name: &str) -> &'a [Value] {
    from[name].as_array().expect("a list")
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

/// Asked as the page asks, since half a million proofs would each hash what was shown.
fn applied(mandate: &Mandate, call: Call<'_>, facts: &JudgeFacts<'_>) -> Option<Allowed> {
    let question = Question::HeldByThePage;
    match judge(Some(mandate), &Request { question, call }, facts) {
        Verdict::Allow(proof) => Some(proof.into_allowed()),
        Verdict::AskPerson(_) | Verdict::Refuse(_) => None,
    }
}

/// The page's rule knew no read that goes by where it lies. Without a path none does, and the rule of
/// the opened folders answers, as it did then.
fn by_the_folders(mandate: &Mandate, call: HostedCall<'_>) -> Option<Allowed> {
    let call = HostedCall { path: None, ..call };
    applied(mandate, Call::Hosted(call), &placed(Placed::CodeFolder))
}

fn told(allowed: Option<Allowed>) -> Value {
    match allowed {
        Some(Allowed::Applies { target, removes }) => {
            json!({ "target": target, "removes": removes })
        }
        _ => Value::Null,
    }
}

fn answer_to(tool: &str, arguments: &Arguments, place: &Value) -> Value {
    let (vault, project) = (place["vault"].as_str(), place["project"].as_str());
    let mandate = mandate_in(OpenedFolders::new(vault.unwrap_or_default(), project));
    let named = format!("mcp__atlas-vault__{tool}");
    let asked = |review| {
        let call = HostedCall {
            review,
            ..atlas_write(&named, arguments)
        };
        told(by_the_folders(&mandate, call))
    };
    let built_in = vault.map(|_| {
        let call = |listed_as| BuiltInCall {
            tool,
            listed_as,
            arguments,
        };
        let goes = |listed_as| applied(&mandate, Call::BuiltIn(call(listed_as)), &KNOWN);
        json!({
            "reads": goes(ListedAs::Reads).is_some(),
            "previews": call(ListedAs::Writes).may_preview(&mandate),
            "touches": call(ListedAs::Writes).written_files(),
            "applies": goes(ListedAs::Writes).is_some(),
        })
    });
    json!({
        "write": asked(Review::OntologyWrite),
        "read": asked(Review::Permission),
        "builtIn": built_in,
    })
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
            // The page asked whether a write may apply apart from which files it names; a write
            // goes when both say so, and never as a preview.
            if let Some(built_in) = was["builtIn"].as_object_mut() {
                let goes = built_in["applies"] == true
                    && !built_in["touches"].is_null()
                    && arguments.get("confirm") != Some(&Value::Bool(false));
                built_in.insert("applies".to_string(), Value::Bool(goes));
            }
            if answer_to(tool, arguments, place) != was {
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
        let call = HostedCall {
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
            arguments: &given,
            atlas_server: text("server"),
        };
        let facts = JudgeFacts {
            organization_fits: Known::Yes(text("fits")),
            ..placed(match text("pathVerdict") {
                Some("allow-inside-vault") => Placed::InVault,
                _ => Placed::Elsewhere,
            })
        };
        let mandate = mandate_in(OpenedFolders::new(text("vault").unwrap_or_default(), None));
        let mut answer = applied(&mandate, Call::Hosted(call), &facts);
        if let Some(Allowed::Reads { .. }) = answer {
            answer = by_the_folders(&mandate, call);
        }
        if told(answer) != row["answer"] {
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

const fn patch_concept(arguments: &Arguments) -> Request<'_> {
    Request {
        question: QUESTION,
        call: Call::BuiltIn(BuiltInCall {
            tool: "patch_concept",
            listed_as: ListedAs::Writes,
            arguments,
        }),
    }
}

#[test]
fn the_setting_then_the_undo_copy_hold_a_write_the_rule_lets_pass() {
    let patch = patch();
    let request = patch_concept(&patch);
    let mut asks = mandate();
    asks.narrow(Narrowing::AskEveryWrite);
    let without_undo = JudgeFacts {
        undo: Known::Yes(Undo::NotReady),
        copies: JudgeFacts::UNREAD.copies,
        ..KNOWN
    };
    assert_eq!(
        judge(Some(&asks), &request, &without_undo),
        Verdict::AskPerson(Because::AskEveryWrite)
    );
    let mandate = mandate();
    assert_eq!(
        judge(Some(&mandate), &request, &without_undo),
        Verdict::AskPerson(Because::UndoNotReady {
            unknown: None,
            with_undo: WithUndo::Applies,
        })
    );
    for held in [&asks, &mandate] {
        assert_eq!(
            turns_on(held, &request, &without_undo),
            None,
            "the store is not asked about a write that waits anyway"
        );
    }
    let unread = JudgeFacts {
        copies: JudgeFacts::UNREAD.copies,
        ..KNOWN
    };
    assert_eq!(
        turns_on(&mandate, &request, &unread),
        Some(Fact::Copies(vec!["capabilities/pay.md".to_string()]))
    );
    let not_copied = JudgeFacts {
        copies: Known::Yes(Copies::NotEvery),
        ..KNOWN
    };
    assert_eq!(
        judge(Some(&mandate), &request, &not_copied),
        Verdict::AskPerson(Because::NotCopied)
    );
    assert_eq!(
        allowed(&mandate, request.call, &KNOWN),
        Some(applies("patch_concept", None))
    );
}

#[test]
fn a_preview_the_model_asked_for_never_applies_whatever_the_setting() {
    let mut preview = patch();
    preview.insert("confirm".to_string(), Value::Bool(false));
    let mut asks = mandate();
    asks.narrow(Narrowing::AskEveryWrite);
    for mandate in [mandate(), asks] {
        assert_eq!(
            judge(Some(&mandate), &patch_concept(&preview), &KNOWN),
            Verdict::AskPerson(Because::Preview)
        );
    }
}

fn removal(arguments: &Arguments) -> Request<'_> {
    Request {
        question: QUESTION,
        call: Call::Hosted(atlas_write("mcp__atlas-vault__delete_concept", arguments)),
    }
}

#[test]
fn the_sixth_removal_of_a_turn_waits_until_the_person_allows_the_rest() {
    let confirmed = arguments(&json!({ "slug": "capabilities/old", "confirm": true }));
    let after = |removals| JudgeFacts {
        removals: Known::Yes(removals),
        copies: JudgeFacts::UNREAD.copies,
        ..KNOWN
    };
    let goes = Some(applies("delete_concept", Some("capabilities/old")));
    let call = removal(&confirmed).call;
    let fourth = after(TurnRemovals::Counted { so_far: 4 });
    assert_eq!(allowed(&mandate(), call, &fourth), goes);
    let sixth = after(TurnRemovals::Counted { so_far: 5 });
    assert_eq!(
        judge(Some(&mandate()), &removal(&confirmed), &sixth),
        Verdict::AskPerson(Because::OverBudget {
            target: "delete_concept".to_string(),
            removes: "capabilities/old".to_string(),
        })
    );
    let rest = after(TurnRemovals::RestAllowed {});
    assert_eq!(allowed(&mandate(), call, &rest), goes);

    let dry_run = arguments(&json!({ "slug": "capabilities/old" }));
    assert_eq!(
        allowed(&mandate(), removal(&dry_run).call, &sixth),
        Some(applies("delete_concept", None)),
        "a dry run removes nothing"
    );
}

#[test]
fn a_hosted_edit_waits_when_no_undo_copies_its_file() {
    let note = of_a_note();
    let request = Request {
        question: QUESTION,
        call: Call::Hosted(edit(&note)),
    };
    let unread = JudgeFacts {
        copies: JudgeFacts::UNREAD.copies,
        ..KNOWN
    };
    assert_eq!(
        turns_on(&mandate(), &request, &unread),
        Some(Fact::Copies(vec!["/vault/a.md".to_string()]))
    );
    let not_copied = JudgeFacts {
        copies: Known::Yes(Copies::NotEvery),
        ..KNOWN
    };
    assert_eq!(allowed(&mandate(), request.call, &not_copied), None);
    assert_eq!(
        allowed(&mandate(), request.call, &KNOWN),
        Some(applies("a.md", None))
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
    let mandate = mandate_in(OpenedFolders::new("/code/atlas", Some(root)));
    let facts = JudgeFacts {
        copies: Known::Yes(Copies::NotEvery),
        ..placed(Placed::Elsewhere)
    };
    let ask = |tool: &str, given: &Value, kind, name_is| {
        let given = arguments(given);
        let name = format!("mcp__atlas-vault__{tool}");
        let call = HostedCall {
            path: first_path(&given),
            kind: Some(kind),
            name_is,
            review: match tool {
                "analyze_repo_structure" | "infer_imports" => Review::Permission,
                _ => Review::OntologyWrite,
            },
            ..atlas_write(&name, &given)
        };
        allowed(&mandate, Call::Hosted(call), &facts)
    };
    for (kind, name_is) in [("other", ToolName::Stated), ("execute", ToolName::Verified)] {
        for (tool, given) in &steps {
            assert_eq!(
                ask(tool, given, kind, name_is),
                Some(applies(tool, None)),
                "{tool} {given} as {kind}"
            );
        }
        let forced = json!({ "slug": slug, "confirm": true, "force": true });
        assert_eq!(ask("delete_concept", &forced, kind, name_is), None);
        let outside = json!({ "rootPath": "/Users/me" });
        assert_eq!(ask("analyze_repo_structure", &outside, kind, name_is), None);
    }
}
