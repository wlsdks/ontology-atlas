//! The goldens the TypeScript loop recorded (`goldens/typescript/`), read in their own key order,
//! and the cases where the Rust runner departs from them on purpose (`goldens/rust-departures.json`).
//! A listed case is held to its departure, every other case to the TypeScript golden. A tool's
//! description or schema the MCP surface rewrote is one departure for every recording: the runner
//! is given the recorded text back, so every body and count is held to the golden unchanged.

use std::path::{Path, PathBuf};

use super::ordered_json::{self, Json};
use super::provider::AgentTool;

pub(super) const WRITE_ENV: &str = "ATLAS_WRITE_AGENT_TURN_GOLDENS";
const DEPARTURES: &str = "rust-departures.json";
/// The golden files the departures may name.
const GOLDEN_FILES: [&str; 6] = [
    "bodies.json",
    "responses.json",
    "citations.json",
    "next-steps.json",
    "turns.json",
    "compile-endings.json",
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

/// A recorded whole number, in the type the runner holds it in.
pub(super) fn whole<T: TryFrom<i64>>(value: &Json) -> Option<T> {
    let whole = answer_format::number::safe_integer(value.as_f64()?)?;
    T::try_from(whole).ok()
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

/// For one tool, a piece of its entry as recorded and as the MCP surface now writes it, both as
/// the JSON text a body holds: a whole description (its own, or an argument's), or a fragment of
/// its argument schema.
#[derive(Debug, Clone)]
pub(super) struct SurfaceDeparture {
    pub tool: String,
    pub reason: String,
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, Default)]
pub(super) struct Departures {
    pub cases: Vec<Departure>,
    pub surface: Vec<SurfaceDeparture>,
}

pub(super) fn parse_departures(file: &Json) -> Departures {
    let entries = |key: &str| {
        file.get(key)
            .and_then(Json::as_array)
            .unwrap_or_default()
            .to_vec()
    };
    let reason = |entry: &Json| {
        entry
            .get("reason")
            .and_then(Json::as_str)
            .unwrap_or_default()
            .to_string()
    };
    let surface_departure = |entry: &Json, json_text: fn(&str) -> String| SurfaceDeparture {
        tool: text(entry, "tool"),
        reason: reason(entry),
        from: json_text(&text(entry, "from")),
        to: json_text(&text(entry, "to")),
    };
    let surface = entries("toolDescriptions")
        .iter()
        .map(|entry| surface_departure(entry, quoted))
        .chain(
            entries("toolSchemas")
                .iter()
                .map(|entry| surface_departure(entry, str::to_string)),
        )
        .collect();
    let cases = entries("departures")
        .iter()
        .map(|entry| Departure {
            file: text(entry, "file"),
            case: text(entry, "case"),
            reason: reason(entry),
            changes: entry
                .get("changes")
                .and_then(Json::as_array)
                .unwrap_or_default()
                .to_vec(),
        })
        .collect();
    Departures { cases, surface }
}

pub(super) fn departures() -> Departures {
    let path = goldens_dir().join(DEPARTURES);
    if !path.exists() {
        return Departures::default();
    }
    parse_departures(&read_json(&path))
}

fn quoted(text: &str) -> String {
    ordered_json::to_text(&Json::str(text))
}

/// `body` with `from` written as `to` inside each entry of the departure's tool. Every adapter
/// writes an entry as `"name":<tool>,"description":` and the next entry starts at the next
/// `"name":"`. O(length of `body`).
fn swap_surface_text(body: &str, departure: &SurfaceDeparture) -> String {
    let entry_start = format!("\"name\":{},\"description\":", quoted(&departure.tool));
    let mut swapped = String::with_capacity(body.len());
    let mut rest = body;
    while let Some(start) = rest.find(&entry_start) {
        let after_start = start + entry_start.len();
        let end = rest[after_start..]
            .find("\"name\":\"")
            .map_or(rest.len(), |next| after_start + next);
        swapped.push_str(&rest[..start]);
        swapped.push_str(&rest[start..end].replace(&departure.from, &departure.to));
        rest = &rest[end..];
    }
    swapped.push_str(rest);
    swapped
}

/// A recorded request body as the surface now writes it: each surface departure's `from` in
/// its tool's entry written as `to`.
pub(super) fn as_sent_now(body: &str, departures: &[SurfaceDeparture]) -> String {
    departures.iter().fold(body.to_string(), |body, departure| {
        swap_surface_text(&body, departure)
    })
}

/// Whether a string in `value` holds the departure's recorded text in its tool's entry.
fn records_surface_text(value: &Json, departure: &SurfaceDeparture) -> bool {
    match value {
        Json::String(text) => swap_surface_text(text, departure) != *text,
        Json::Array(items) => items
            .iter()
            .any(|item| records_surface_text(item, departure)),
        Json::Object(entries) => entries
            .iter()
            .any(|(_, item)| records_surface_text(item, departure)),
        Json::Null | Json::Bool(_) | Json::Number(_) => false,
    }
}

/// `tool` as the goldens recorded it: each piece a departure names for it, which the surface now
/// writes as `to`, put back as the recorded `from`. Refused when the tool no longer says `to`
/// exactly once, so a departure cannot outlive the text it states.
pub(super) fn as_recorded(
    mut tool: AgentTool,
    departures: &[SurfaceDeparture],
) -> Result<AgentTool, String> {
    for departure in departures.iter().filter(|d| d.tool == tool.name) {
        let parameters = ordered_json::to_text(&tool.parameters);
        let description = quoted(&tool.description);
        let in_description = usize::from(description == departure.to);
        let found = parameters.matches(&departure.to).count() + in_description;
        if found != 1 {
            return Err(format!(
                "{} says the departure's `to` {found} times, not once: {:?}",
                tool.name, departure.to
            ));
        }
        if in_description == 1 {
            tool.description = ordered_json::parse(&departure.from)
                .as_ref()
                .and_then(Json::as_str)
                .ok_or_else(|| format!("{}: `from` is no description", tool.name))?
                .to_string();
        } else {
            let recorded = parameters.replacen(&departure.to, &departure.from, 1);
            tool.parameters = ordered_json::parse(&recorded)
                .ok_or_else(|| format!("{}: `from` leaves no JSON", tool.name))?;
        }
    }
    Ok(tool)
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
/// replaces the one place `from` occurs in a string; `{ path, remove: true }` takes an item out of
/// its list, so a later change names the items after it by their new places.
fn apply_change(case: &mut Json, change: &Json) -> Result<(), String> {
    let path = change
        .get("path")
        .and_then(Json::as_str)
        .ok_or("a change has no path")?;
    if change.get("remove") == Some(&Json::Bool(true)) {
        let (list, index) = path
            .strip_suffix(']')
            .and_then(|path| path.rsplit_once('['))
            .and_then(|(list, index)| Some((list, index.parse::<usize>().ok()?)))
            .ok_or_else(|| format!("{path}: only a list item can be removed"))?;
        let Json::Array(items) = at_path(case, list)? else {
            return Err(format!("{list} is not a list"));
        };
        if index >= items.len() {
            return Err(format!("{path}: no index {index}"));
        }
        items.remove(index);
        return Ok(());
    }
    let target = at_path(case, path)?;
    if let Some(value) = change.get("value") {
        *target = value.clone();
        return Ok(());
    }
    let replace = change
        .get("replace")
        .ok_or_else(|| format!("{path}: a change needs `value`, `replace` or `remove`"))?;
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
    all: &Departures,
    file: &str,
    key: &str,
    case: &Json,
) -> Result<Json, String> {
    let mut expected = case.clone();
    for departure in all.cases.iter().filter(|d| d.file == file && d.case == key) {
        for change in &departure.changes {
            apply_change(&mut expected, change)
                .map_err(|error| format!("{file} {key}: {error}"))?;
        }
    }
    Ok(expected)
}

/// Each departure names a case that exists, every change lands, and the case it describes
/// differs from the TypeScript golden; each surface departure changes a recorded tool entry.
pub(super) fn check_departures(all: &Departures, goldens: &dyn Fn(&str) -> Json) -> Vec<String> {
    let mut problems = Vec::new();
    for departure in &all.surface {
        let name = format!("{} surface text", departure.tool);
        if departure.reason.trim().is_empty() {
            problems.push(format!("{name}: no reason"));
        }
        let recorded = GOLDEN_FILES.iter().any(|file| {
            cases(&goldens(file))
                .iter()
                .any(|case| records_surface_text(case, departure))
        });
        if !recorded {
            problems.push(format!("{name}: names no recorded text"));
        }
        if departure.from == departure.to {
            problems.push(format!("{name}: changes nothing"));
        }
    }
    for departure in &all.cases {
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
                .map_or_else(|| left.len().min(right.len()), |((index, _), _)| index);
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
    all: &Departures,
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
            {"file":"next-steps.json","case":"no-marker","reason":"r","changes":[{"path":"result.body","remove":true}]},
            {"file":"missing.json","case":"no-marker","reason":"r","changes":[]},
            {"file":"next-steps.json","case":"no-marker","changes":[{"path":"result.body","value":"x"}]}
        ],"toolDescriptions":[
            {"tool":"get_concepts","reason":"r","from":"never recorded","to":"x"},
            {"tool":"no_such_tool","from":"never recorded","to":"x"}
        ],"toolSchemas":[
            {"tool":"add_concepts","reason":"r","from":"\"minLength\":99","to":"\"minLength\":1"}
        ]}"#,
    )
    .unwrap();
    let problems = check_departures(&parse_departures(&planted), &golden);
    assert_eq!(problems.len(), 10, "{problems:#?}");
    assert!(problems[0].contains("get_concepts surface text: names no recorded text"));
    assert!(problems[1].contains("no_such_tool surface text: no reason"));
    assert!(problems[2].contains("no_such_tool surface text: names no recorded text"));
    assert!(problems[3].contains("add_concepts surface text: names no recorded text"));
    assert!(problems[4].contains("has no case no-such-case"));
    assert!(problems[5].contains("no key nowhere"));
    assert!(problems[6].contains("changes nothing"));
    assert!(problems[7].contains("only a list item can be removed"));
    assert!(problems[8].contains("no such golden file"));
    assert!(problems[9].contains("no reason"));
}

#[test]
fn a_tool_is_given_back_only_the_text_a_departure_states() {
    let departure = |to: &str| SurfaceDeparture {
        tool: "read".to_string(),
        reason: "r".to_string(),
        from: quoted("Reads one."),
        to: quoted(to),
    };
    let tool = |description: &str, argument: &str| AgentTool {
        name: "read".to_string(),
        description: description.to_string(),
        parameters: Json::object(vec![(
            "properties",
            Json::object(vec![(
                "slug",
                Json::object(vec![("description", Json::str(argument))]),
            )]),
        )]),
        read_only: true,
        previews: false,
    };
    let own = as_recorded(tool("Reads two.", "A slug."), &[departure("Reads two.")]).unwrap();
    assert_eq!(own, tool("Reads one.", "A slug."));
    let argument = as_recorded(tool("Reads.", "Reads two."), &[departure("Reads two.")]).unwrap();
    assert_eq!(argument, tool("Reads.", "Reads one."));
    assert!(as_recorded(tool("Reads three.", "A slug."), &[departure("Reads two.")]).is_err());
    assert!(as_recorded(tool("Reads two.", "Reads two."), &[departure("Reads two.")]).is_err());
    let schema = |to: &str| SurfaceDeparture {
        from: r#""slug":{"#.to_string(),
        to: to.to_string(),
        ..departure("")
    };
    let capped = Json::object(vec![
        ("maxLength", number(9)),
        ("type", Json::str("string")),
    ]);
    let plain = Json::object(vec![("type", Json::str("string"))]);
    let with_slug = |slug: Json| AgentTool {
        parameters: Json::object(vec![("slug", slug)]),
        ..tool("Reads.", "")
    };
    let states = schema(r#""slug":{"maxLength":9,"#);
    let given_back = as_recorded(with_slug(capped.clone()), &[states]).unwrap();
    assert_eq!(given_back, with_slug(plain));
    assert!(as_recorded(with_slug(capped), &[schema(r#""slug":{"maxLength":8,"#)]).is_err());
}
