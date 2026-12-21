//! The facts the reference model of the rules and this crate both state, as sorted lines, so the
//! two are compared fact by fact rather than byte by byte: which documents, which relations,
//! which answers.

use std::collections::BTreeMap;

use organization_documents::{FolderRead, Overview};
use serde_json::Value;

/// Each list's facts, one line per row.
pub type Facts = BTreeMap<&'static str, Vec<String>>;

fn texts(value: &Value) -> String {
    match value {
        Value::Array(items) => items.iter().map(texts).collect::<Vec<_>>().join(","),
        Value::String(text) => text.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

fn sorted(mut lines: Vec<String>) -> Vec<String> {
    lines.sort();
    lines
}

fn rows<'a>(value: &'a Value, key: &str) -> impl Iterator<Item = &'a Value> + use<'a> {
    value[key].as_array().into_iter().flatten()
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The reference model's output.
pub fn reference_facts(reference: &Value) -> Facts {
    let why = |text: &str| {
        match text {
            "ruled out" => "ruledOut",
            "names something that ended" => "ended",
            other => other,
        }
        .to_string()
    };
    let mut facts = Facts::new();
    facts.insert("claims", vec![reference["claims"].to_string()]);
    facts.insert(
        "accountsDiffer",
        sorted(
            rows(reference, "accountsDiffer")
                .map(|row| {
                    format!(
                        "{} {} {}",
                        texts(&row["document"]),
                        texts(&row["says"]),
                        texts(&row["between"])
                    )
                })
                .collect(),
        ),
    );
    facts.insert(
        "paperOutOfDate",
        sorted(
            rows(reference, "paperOutOfDate")
                .map(|row| {
                    format!(
                        "{} {} {} {} -> {}",
                        texts(&row["document"]),
                        texts(&row["says"]),
                        texts(&row["paper"]),
                        why(&texts(&row["why"])),
                        texts(&row["now"])
                    )
                })
                .collect(),
        ),
    );
    facts.insert(
        "secondhand",
        sorted(
            rows(reference, "secondhand")
                .map(|row| {
                    format!(
                        "{} {} {} by {}",
                        texts(&row["document"]),
                        texts(&row["says"]),
                        texts(&row["about"]),
                        texts(&row["saidBy"])
                    )
                })
                .collect(),
        ),
    );
    facts.insert(
        "notKnown",
        sorted(
            rows(reference, "notKnown")
                .map(|row| {
                    format!(
                        "{} {} ended {}",
                        texts(&row["document"]),
                        texts(&row["missing"]),
                        texts(&row["lastAnswerEnded"])
                    )
                })
                .collect(),
        ),
    );
    facts.insert(
        "openQuestions",
        sorted(
            rows(reference, "openQuestions")
                .map(|row| format!("{} {}", texts(&row["document"]), texts(&row["question"])))
                .collect(),
        ),
    );
    facts.insert(
        "pastDue",
        sorted(
            rows(reference, "pastDue")
                .map(|row| {
                    let due = row["due"]
                        .as_array()
                        .and_then(|dues| dues.iter().filter_map(Value::as_str).max())
                        .unwrap_or_default()
                        .to_string();
                    format!(
                        "{} {} {}",
                        texts(&row["document"]),
                        due,
                        texts(&row["state"])
                    )
                })
                .collect(),
        ),
    );
    facts.insert(
        "problems",
        sorted(
            rows(reference, "problems")
                .map(|row| format!("{} {}", texts(&row[0]), texts(&row[1])))
                .collect(),
        ),
    );
    facts
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// This crate's answer on the same folder.
pub fn crate_facts(folder: &FolderRead, overview: &Overview) -> Facts {
    let value = serde_json::to_value(overview).expect("the overview is JSON");
    let claims: usize = folder
        .documents
        .iter()
        .map(|read| read.judgement.claims.len())
        .sum();
    let mut facts = Facts::new();
    facts.insert("claims", vec![claims.to_string()]);
    facts.insert(
        "accountsDiffer",
        sorted(
            rows(&value, "accountsDiffer")
                .map(|row| {
                    format!(
                        "{} {} {}",
                        texts(&row["slug"]),
                        texts(&row["says"]),
                        texts(&row["between"])
                    )
                })
                .collect(),
        ),
    );
    facts.insert(
        "paperOutOfDate",
        sorted(
            rows(&value, "paperOutOfDate")
                .map(|row| {
                    format!(
                        "{} {} {} {} -> {}",
                        texts(&row["slug"]),
                        texts(&row["says"]),
                        texts(&row["paper"]),
                        texts(&row["why"]),
                        texts(&row["now"])
                    )
                })
                .collect(),
        ),
    );
    facts.insert(
        "secondhand",
        sorted(
            rows(&value, "secondhand")
                .map(|row| {
                    format!(
                        "{} {} {} by {}",
                        texts(&row["slug"]),
                        texts(&row["says"]),
                        texts(&row["about"]),
                        texts(&row["saidBy"])
                    )
                })
                .collect(),
        ),
    );
    facts.insert(
        "notKnown",
        sorted(
            rows(&value, "notKnown")
                .map(|row| {
                    format!(
                        "{} {} ended {}",
                        texts(&row["slug"]),
                        texts(&row["missing"]),
                        texts(&row["lastAnswerEnded"])
                    )
                })
                .collect(),
        ),
    );
    facts.insert(
        "openQuestions",
        sorted(
            rows(&value, "documents")
                .flat_map(|document| {
                    let slug = texts(&document["slug"]);
                    rows(document, "openQuestions")
                        .map(move |question| match question["ask"].as_str() {
                            Some(ask) => format!("{slug} {} (ask {ask})", texts(&question["text"])),
                            None => format!("{slug} {}", texts(&question["text"])),
                        })
                        .collect::<Vec<_>>()
                })
                .collect(),
        ),
    );
    facts.insert(
        "pastDue",
        sorted(
            rows(&value, "pastDue")
                .map(|row| {
                    format!(
                        "{} {} {}",
                        texts(&row["slug"]),
                        texts(&row["due"]),
                        texts(&row["state"])
                    )
                })
                .collect(),
        ),
    );
    facts.insert(
        "problems",
        sorted(
            rows(&value, "problems")
                .map(|row| format!("{} {}", texts(&row["where"]), texts(&row["code"])))
                .collect(),
        ),
    );
    facts
}

/// Every line one side states and the other does not, by list.
pub fn differences(reference: &Facts, found: &Facts) -> Vec<String> {
    let mut lines = Vec::new();
    for (list, expected) in reference {
        let actual = found.get(list).cloned().unwrap_or_default();
        for line in expected.iter().filter(|line| !actual.contains(line)) {
            lines.push(format!("{list}: only the reference: {line}"));
        }
        for line in actual.iter().filter(|line| !expected.contains(line)) {
            lines.push(format!("{list}: only the crate: {line}"));
        }
    }
    lines
}
