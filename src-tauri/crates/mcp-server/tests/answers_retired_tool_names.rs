//! Every name in the registry's `retiredTools`, called as an agent with older notes would call it.
//!
//! A retired name the surface still describes is hidden from `tools/list` and still answers: it
//! runs the call that replaced it and adds one text block naming that call. A retired name the
//! surface no longer describes runs nothing and answers `tool_retired` with its replacement. No
//! retired name may answer `unknown_tool`, which would tell the agent the name never existed.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start the program and plant the files a write needs"
)]

mod support;

use serde_json::Value;
use support::{by_id, call, initialize, run_to_end};

const REGISTRY: &str = include_str!("../surface/registry.json");
const TOOLS: &str = include_str!("../surface/tools.json");

/// Each hidden read name, the arguments it is called with, and the call that must answer the same.
const HIDDEN_READS: [(&str, &str, &str, &str); 4] = [
    (
        "get_concept",
        r#"{"slug":"capabilities/cart","body":"full"}"#,
        "get_concepts",
        r#"{"slugs":["capabilities/cart"],"body":"full"}"#,
    ),
    (
        "find_path",
        r#"{"from":"capabilities/checkout","to":"capabilities/cart","maxHops":4}"#,
        "query_ontology",
        r#"{"operation":"path","from":"capabilities/checkout","to":"capabilities/cart","maxHops":4}"#,
    ),
    (
        "find_neighbors",
        r#"{"slug":"capabilities/cart","direction":"incoming","limit":5}"#,
        "query_ontology",
        r#"{"operation":"neighbors","slug":"capabilities/cart","includeUnresolved":true,"direction":"incoming","limit":5}"#,
    ),
    ("list_kinds", "{}", "list_concepts", r#"{"limit":1}"#),
];

/// Each hidden write name with a call that lands in [`write_vault`].
const HIDDEN_WRITES: [(&str, &str); 2] = [
    (
        "add_concept",
        r#"{"slug":"domains/billing","kind":"domain","title":"Billing"}"#,
    ),
    (
        "add_relation",
        r#"{"from":"first","to":"second","type":"relates"}"#,
    ),
];

struct Retired {
    name: String,
    replacement: String,
}

fn retired_names() -> Vec<Retired> {
    let registry: Value = serde_json::from_str(REGISTRY).expect("the registry");
    registry
        .get("retiredTools")
        .and_then(Value::as_array)
        .expect("retiredTools")
        .iter()
        .map(|row| Retired {
            name: row["name"].as_str().expect("name").to_string(),
            replacement: row["replacement"]
                .as_str()
                .expect("replacement")
                .to_string(),
        })
        .collect()
}

fn described(name: &str) -> bool {
    let tools: Value = serde_json::from_str(TOOLS).expect("the tool surface");
    tools
        .as_array()
        .expect("tools")
        .iter()
        .any(|tool| tool["name"] == name)
}

fn note(retired: &Retired) -> String {
    format!(
        "{} is retired from tools/list and will be removed; its replacement is {}.",
        retired.name, retired.replacement
    )
}

/// The `result` of each `tools/call` answer, in request order; the initialize answer is left out.
fn results(environment: &[(&str, &str)], calls: &[(&str, &str)]) -> Vec<Value> {
    let mut input = initialize("2025-06-18");
    for (offset, (name, arguments)) in calls.iter().enumerate() {
        let id = u32::try_from(offset).expect("few calls") + 2;
        input.push_str(&call(id, name, arguments));
    }
    let run = run_to_end(environment, input.as_bytes());
    let mut answers: Vec<(u32, Value)> = by_id(&run)
        .into_iter()
        .filter_map(|(id, line)| Some((id.parse::<u32>().ok()?, line)))
        .filter(|(id, _)| *id >= 2)
        .map(|(id, line)| {
            let answer: Value = serde_json::from_str(&line).expect("json");
            (id, answer.get("result").cloned().unwrap_or_default())
        })
        .collect();
    answers.sort_by_key(|(id, _)| *id);
    assert_eq!(answers.len(), calls.len(), "{:?}", run.lines);
    answers.into_iter().map(|(_, result)| result).collect()
}

fn texts(result: &Value) -> Vec<String> {
    result["content"]
        .as_array()
        .expect("content")
        .iter()
        .map(|block| block["text"].as_str().unwrap_or_default().to_string())
        .collect()
}

fn write_vault() -> tempfile::TempDir {
    let folder = tempfile::tempdir().expect("vault");
    for (file, uid, title) in [
        ("first.md", "11111111-1111-4111-8111-111111111111", "First"),
        (
            "second.md",
            "22222222-2222-4222-8222-222222222222",
            "Second",
        ),
    ] {
        let slug = file.trim_end_matches(".md");
        std::fs::write(
            folder.path().join(file),
            format!(
                "---\nuid: {uid}\nslug: {slug}\nkind: document\ntitle: {title}\n---\n\n{title}.\n"
            ),
        )
        .expect("plant");
    }
    folder
}

#[test]
fn every_retired_name_runs_its_replacement_or_answers_tool_retired() {
    let retired = retired_names();
    assert!(retired.len() >= 16, "the registry lists the retired names");
    let reads: Vec<&str> = HIDDEN_READS.iter().map(|(name, ..)| *name).collect();
    let writes: Vec<&str> = HIDDEN_WRITES.iter().map(|(name, _)| *name).collect();
    for row in &retired {
        let hidden = described(&row.name);
        assert_eq!(
            hidden,
            reads.contains(&row.name.as_str()) || writes.contains(&row.name.as_str()),
            "{} is {} the surface; give it a case in this file",
            row.name,
            if hidden { "still in" } else { "not in" }
        );
    }

    let mut calls = Vec::new();
    for (name, arguments, replacement, replacement_arguments) in HIDDEN_READS {
        calls.push((name, arguments));
        calls.push((replacement, replacement_arguments));
    }
    let answers = results(&[("OATLAS_READ_ONLY", "1")], &calls);
    for (pair, (name, ..)) in answers.chunks(2).zip(HIDDEN_READS) {
        let [forwarded, direct] = pair else {
            panic!("two answers per hidden read")
        };
        let row = retired
            .iter()
            .find(|row| row.name == name)
            .expect("retired");
        assert_ne!(forwarded["isError"], true, "{name}: {forwarded}");
        assert_eq!(
            forwarded["structuredContent"], direct["structuredContent"],
            "{name} answers what its replacement answers"
        );
        let mut expected = texts(direct);
        expected.push(note(row));
        assert_eq!(texts(forwarded), expected, "{name}");
    }

    let vault = write_vault();
    let path = vault.path().to_string_lossy().into_owned();
    let answers = results(&[("OATLAS_VAULT", path.as_str())], &HIDDEN_WRITES);
    for (answer, (name, _)) in answers.iter().zip(HIDDEN_WRITES) {
        let row = retired
            .iter()
            .find(|row| row.name == name)
            .expect("retired");
        assert_ne!(answer["isError"], true, "{name}: {answer}");
        assert_eq!(texts(answer).last(), Some(&note(row)), "{name}");
    }
    assert!(vault.path().join("domains/billing.md").is_file());
    let first = std::fs::read_to_string(vault.path().join("first.md")).expect("first");
    assert!(first.contains("relates: [second]"), "{first}");

    let cut: Vec<&Retired> = retired.iter().filter(|row| !described(&row.name)).collect();
    let calls: Vec<(&str, &str)> = cut.iter().map(|row| (row.name.as_str(), "{}")).collect();
    let answers = results(&[("OATLAS_READ_ONLY", "1")], &calls);
    for (answer, row) in answers.iter().zip(&cut) {
        let name = &row.name;
        assert_eq!(answer["isError"], true, "{name}: {answer}");
        let structured = &answer["structuredContent"];
        assert_eq!(structured["errorCode"], "tool_retired", "{name}: {answer}");
        assert_eq!(structured["retiredTool"], name.as_str(), "{name}");
        assert_eq!(
            structured["replacement"],
            row.replacement.as_str(),
            "{name}"
        );
    }
}
