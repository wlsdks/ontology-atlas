//! The goldens the TypeScript loop recorded (`goldens/typescript/`), read in their own key order,
//! and the cases where the Rust runner departs from them on purpose (`goldens/rust-departures.json`).
//! A listed case is held to its departure, every other case to the TypeScript golden.

use std::path::{Path, PathBuf};

use super::ordered_json::{self, Json};

pub(super) const WRITE_ENV: &str = "ATLAS_WRITE_AGENT_TURN_GOLDENS";
const DEPARTURES: &str = "rust-departures.json";
/// The golden files the departures may name.
const GOLDEN_FILES: [&str; 5] = [
    "bodies.json",
    "responses.json",
    "citations.json",
    "next-steps.json",
    "turns.json",
];

pub(super) fn goldens_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("src/llm/agent_turn/goldens")
}

pub(super) fn read_json(path: &Path) -> Json {
    let text =
        std::fs::read_to_string(path).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
    ordered_json::parse(&text).unwrap_or_else(|| panic!("{} is not JSON", path.display()))
}

pub(super) fn golden(file: &str) -> Json {
    read_json(&goldens_dir().join("typescript").join(file))
}

pub(super) fn text(value: &Json, key: &str) -> String {
    value
        .get(key)
        .and_then(Json::as_str)
        .unwrap_or_else(|| panic!("no text field {key}"))
        .to_string()
}

/// `adapter / name` or `provider / name`, as the recorder keys its cases.
pub(super) fn case_key(case: &Json) -> String {
    let owner = case
        .get("adapter")
        .or_else(|| case.get("provider"))
        .and_then(Json::as_str);
    let name = case.get("name").and_then(Json::as_str).unwrap_or_default();
    match owner {
        Some(owner) => format!("{owner} / {name}"),
        None => name.to_string(),
    }
}

pub(super) fn cases(golden: &Json) -> Vec<Json> {
    golden
        .get("cases")
        .and_then(Json::as_array)
        .expect("a golden file has cases")
        .to_vec()
}

pub(super) fn number(value: usize) -> Json {
    Json::Number(value.to_string())
}

pub(super) fn strings(values: &[String]) -> Json {
    Json::Array(values.iter().map(|value| Json::str(value)).collect())
}

#[derive(Debug, Clone)]
pub(super) struct Departure {
    pub file: String,
    pub case: String,
    pub reason: String,
    pub changes: Vec<Json>,
}

pub(super) fn parse_departures(file: &Json) -> Vec<Departure> {
    file.get("departures")
        .and_then(Json::as_array)
        .unwrap_or_default()
        .iter()
        .map(|entry| Departure {
            file: text(entry, "file"),
            case: text(entry, "case"),
            reason: entry
                .get("reason")
                .and_then(Json::as_str)
                .unwrap_or_default()
                .to_string(),
            changes: entry
                .get("changes")
                .and_then(Json::as_array)
                .unwrap_or_default()
                .to_vec(),
        })
        .collect()
}

pub(super) fn departures() -> Vec<Departure> {
    let path = goldens_dir().join(DEPARTURES);
    if !path.exists() {
        return Vec::new();
    }
    parse_departures(&read_json(&path))
}

enum Step {
    Key(String),
    Index(usize),
}

/// `sends[0].scope.promptChars` as steps.
fn steps(path: &str) -> Vec<Step> {
    let mut out = Vec::new();
    for part in path.split('.') {
        let (key, indexes) = part.split_once('[').unwrap_or((part, ""));
        if !key.is_empty() {
            out.push(Step::Key(key.to_string()));
        }
        for index in indexes.split('[') {
            let index = index.trim_end_matches(']');
            if !index.is_empty() {
                out.push(Step::Index(index.parse().expect("a numeric index")));
            }
        }
    }
    out
}

fn at_path<'a>(value: &'a mut Json, path: &str) -> Result<&'a mut Json, String> {
    let mut current = value;
    for step in steps(path) {
        current = match (step, current) {
            (Step::Key(key), Json::Object(entries)) => entries
                .iter_mut()
                .rev()
                .find(|(name, _)| *name == key)
                .map(|(_, item)| item)
                .ok_or_else(|| format!("{path}: no key {key}"))?,
            (Step::Index(index), Json::Array(items)) => items
                .get_mut(index)
                .ok_or_else(|| format!("{path}: no index {index}"))?,
            _ => return Err(format!("{path} does not lead into the case")),
        };
    }
    Ok(current)
}

/// One change of a departure: `{ path, value }` replaces a value; `{ path, replace: { from, to } }`
/// replaces the one place `from` occurs in a string.
fn apply_change(case: &mut Json, change: &Json) -> Result<(), String> {
    let path = change
        .get("path")
        .and_then(Json::as_str)
        .ok_or("a change has no path")?;
    let target = at_path(case, path)?;
    if let Some(value) = change.get("value") {
        *target = value.clone();
        return Ok(());
    }
    let replace = change
        .get("replace")
        .ok_or_else(|| format!("{path}: a change needs `value` or `replace`"))?;
    let from = replace
        .get("from")
        .and_then(Json::as_str)
        .unwrap_or_default();
    let to = replace.get("to").and_then(Json::as_str).unwrap_or_default();
    let Json::String(current) = target else {
        return Err(format!("{path} is not a string"));
    };
    let found = current.matches(from).count();
    if from.is_empty() || found != 1 {
        return Err(format!("{path}: `from` occurs {found} times, not once"));
    }
    *current = current.replacen(from, to, 1);
    Ok(())
}

/// The golden case with every departure that names it applied.
pub(super) fn apply_departures(
    all: &[Departure],
    file: &str,
    key: &str,
    case: &Json,
) -> Result<Json, String> {
    let mut expected = case.clone();
    for departure in all.iter().filter(|d| d.file == file && d.case == key) {
        for change in &departure.changes {
            apply_change(&mut expected, change)
                .map_err(|error| format!("{file} {key}: {error}"))?;
        }
    }
    Ok(expected)
}

/// Each departure names a case that exists, every change lands, and the case it describes
/// differs from the TypeScript golden.
pub(super) fn check_departures(all: &[Departure], goldens: &dyn Fn(&str) -> Json) -> Vec<String> {
    let mut problems = Vec::new();
    for departure in all {
        if !GOLDEN_FILES.contains(&departure.file.as_str()) {
            problems.push(format!("{}: no such golden file", departure.file));
            continue;
        }
        let golden = goldens(&departure.file);
        if departure.reason.trim().is_empty() {
            problems.push(format!("{} {}: no reason", departure.file, departure.case));
        }
        let Some(case) = cases(&golden)
            .into_iter()
            .find(|case| case_key(case) == departure.case)
        else {
            problems.push(format!("{} has no case {}", departure.file, departure.case));
            continue;
        };
        let mut changed = case.clone();
        let mut landed = true;
        for change in &departure.changes {
            if let Err(error) = apply_change(&mut changed, change) {
                problems.push(format!("{} {}: {error}", departure.file, departure.case));
                landed = false;
            }
        }
        if landed && changed == case {
            problems.push(format!(
                "{} {}: the departure changes nothing",
                departure.file, departure.case
            ));
        }
    }
    problems
}

/// The first place two values part, as a path.
pub(super) fn first_difference(expected: &Json, actual: &Json, path: &str) -> Option<String> {
    if expected == actual {
        return None;
    }
    match (expected, actual) {
        (Json::Object(left), Json::Object(right)) => {
            let left_keys: Vec<&String> = left.iter().map(|(key, _)| key).collect();
            let right_keys: Vec<&String> = right.iter().map(|(key, _)| key).collect();
            if left_keys != right_keys {
                return Some(format!(
                    "{path}: keys {left_keys:?} expected, {right_keys:?} now"
                ));
            }
            left.iter()
                .zip(right)
                .find_map(|((key, a), (_, b))| first_difference(a, b, &format!("{path}.{key}")))
        }
        (Json::Array(left), Json::Array(right)) if left.len() == right.len() => left
            .iter()
            .zip(right)
            .enumerate()
            .find_map(|(index, (a, b))| first_difference(a, b, &format!("{path}[{index}]"))),
        (Json::String(left), Json::String(right)) => {
            let at = left
                .char_indices()
                .zip(right.chars())
                .find(|((_, a), b)| a != b)
                .map_or(left.len().min(right.len()), |((index, _), _)| index);
            let excerpt = |text: &str| {
                let start = text.floor_char_boundary(at.saturating_sub(80));
                let end = text.ceil_char_boundary((at + 80).min(text.len()));
                text[start..end].to_string()
            };
            Some(format!(
                "{path} differs at byte {at}:\n  expected {:?}\n  now      {:?}",
                excerpt(left),
                excerpt(right)
            ))
        }
        _ => Some(format!(
            "{path}: {} expected, {} now",
            ordered_json::to_text(expected),
            ordered_json::to_text(actual)
        )),
    }
}

/// Compares the fields the Rust code computed with the golden case, departures applied.
pub(super) fn assert_case(
    all: &[Departure],
    file: &str,
    case: &Json,
    computed: Vec<(&str, Json)>,
) -> Result<(), String> {
    let key = case_key(case);
    let expected = apply_departures(all, file, &key, case)?;
    let mut actual = case.clone();
    for (field, value) in computed {
        *at_path(&mut actual, field)? = value;
    }
    match first_difference(&expected, &actual, "case") {
        None => Ok(()),
        Some(difference) => Err(format!("{file} {key}: {difference}")),
    }
}

/// Runs every case and fails once, naming each case that differs.
pub(super) fn assert_all(results: Vec<Result<(), String>>, total: usize) {
    let failures: Vec<String> = results.into_iter().filter_map(Result::err).collect();
    assert!(
        failures.is_empty(),
        "{} of {total} cases differ:\n{}",
        failures.len(),
        failures.join("\n\n")
    );
}

#[test]
fn every_departure_names_a_recorded_case_and_changes_it() {
    let problems = check_departures(&departures(), &golden);
    assert!(problems.is_empty(), "{}", problems.join("\n"));
}

#[test]
fn a_departure_naming_no_recorded_case_is_refused() {
    let planted = ordered_json::parse(
        r#"{"departures":[
            {"file":"next-steps.json","case":"no-such-case","reason":"r","changes":[{"path":"result.body","value":"x"}]},
            {"file":"next-steps.json","case":"no-marker","reason":"r","changes":[{"path":"result.nowhere","value":"x"}]},
            {"file":"next-steps.json","case":"no-marker","reason":"r","changes":[{"path":"result.body","value":"그냥 답이에요."}]},
            {"file":"missing.json","case":"no-marker","reason":"r","changes":[]},
            {"file":"next-steps.json","case":"no-marker","changes":[{"path":"result.body","value":"x"}]}
        ]}"#,
    )
    .unwrap();
    let problems = check_departures(&parse_departures(&planted), &golden);
    assert_eq!(problems.len(), 5, "{problems:#?}");
    assert!(problems[0].contains("has no case no-such-case"));
    assert!(problems[1].contains("no key nowhere"));
    assert!(problems[2].contains("changes nothing"));
    assert!(problems[3].contains("no such golden file"));
    assert!(problems[4].contains("no reason"));
}
