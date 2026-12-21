//! The answers that list many nodes and edges, written once per node and within a byte budget. A
//! node's fields go once into `nodesBySlug`; every row and edge names it by slug. A reply still over
//! [`QUERY_REPLY_BUDGET_BYTES`] keeps the first rows of each list, the same number in every list,
//! and `narrowedToFit` says how far they were cut and which call reads on.
//!
//! The answer is reshaped as JSON text read back into a tree whose leaves stay the text they were
//! written as, so a number is never read into a double and written again.

use std::collections::HashSet;

use answer_format::json::{quote, to_string};
use indexmap::IndexMap;
use serde::{Serialize, Serializer};
use serde_json::value::RawValue;

use super::super::reply_bytes::{QUERY_REPLY_BUDGET_BYTES, reply_bytes};
use crate::answer::ToolOutput;
use crate::arguments::Arguments;
use crate::error::ToolError;

/// JSON with its keys in the order they were written and its scalars as written.
#[derive(Clone)]
enum Json {
    Object(Vec<(String, Self)>),
    List(Vec<Self>),
    Leaf(Box<RawValue>),
}

impl Serialize for Json {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Object(members) => {
                serializer.collect_map(members.iter().map(|(key, value)| (key, value)))
            }
            Self::List(items) => serializer.collect_seq(items),
            Self::Leaf(raw) => raw.serialize(serializer),
        }
    }
}

impl Json {
    /// Reads `text`, one nesting level per pass: O(length × depth).
    fn parse(text: &str) -> Result<Self, serde_json::Error> {
        match text.trim_start().as_bytes().first() {
            Some(b'{') => {
                let members: IndexMap<String, &RawValue> = serde_json::from_str(text)?;
                members
                    .into_iter()
                    .map(|(key, raw)| Ok((key, Self::parse(raw.get())?)))
                    .collect::<Result<Vec<_>, _>>()
                    .map(Self::Object)
            }
            Some(b'[') => {
                let items: Vec<&RawValue> = serde_json::from_str(text)?;
                items
                    .into_iter()
                    .map(|raw| Self::parse(raw.get()))
                    .collect::<Result<Vec<_>, _>>()
                    .map(Self::List)
            }
            _ => RawValue::from_string(text.to_string()).map(Self::Leaf),
        }
    }

    fn leaf(text: String) -> Self {
        RawValue::from_string(text).map_or_else(|_| Self::List(Vec::new()), Self::Leaf)
    }

    fn text_leaf(text: &str) -> Self {
        Self::leaf(quote(text))
    }

    fn text(&self) -> Option<String> {
        match self {
            Self::Leaf(raw) if raw.get().starts_with('"') => serde_json::from_str(raw.get()).ok(),
            _ => None,
        }
    }

    fn number(&self) -> Option<usize> {
        match self {
            Self::Leaf(raw) => raw.get().parse().ok(),
            _ => None,
        }
    }

    fn member(&self, key: &str) -> Option<&Self> {
        match self {
            Self::Object(members) => members
                .iter()
                .find(|(name, _)| name == key)
                .map(|(_, value)| value),
            _ => None,
        }
    }

    fn member_mut(&mut self, key: &str) -> Option<&mut Self> {
        match self {
            Self::Object(members) => members
                .iter_mut()
                .find(|(name, _)| name == key)
                .map(|(_, value)| value),
            _ => None,
        }
    }

    fn take(&mut self, key: &str) -> Option<Self> {
        match self {
            Self::Object(members) => {
                let index = members.iter().position(|(name, _)| name == key)?;
                Some(members.remove(index).1)
            }
            _ => None,
        }
    }

    /// Sets `key` where it already is, else puts it ahead of `before`, else at the end.
    fn put(&mut self, key: &str, value: Self, before: &str) {
        let Self::Object(members) = self else {
            return;
        };
        if let Some(slot) = members.iter_mut().find(|(name, _)| name == key) {
            slot.1 = value;
            return;
        }
        let at = members
            .iter()
            .position(|(name, _)| name == before)
            .unwrap_or(members.len());
        members.insert(at, (key.to_string(), value));
    }

    /// Every text leaf, the table aside.
    fn collect_texts(&self, texts: &mut HashSet<String>) {
        match self {
            Self::Object(members) => {
                for (_, value) in members {
                    value.collect_texts(texts);
                }
            }
            Self::List(items) => {
                for item in items {
                    item.collect_texts(texts);
                }
            }
            Self::Leaf(_) => {
                if let Some(text) = self.text() {
                    texts.insert(text);
                }
            }
        }
    }

    fn deepest_distance(&self) -> usize {
        match self {
            Self::Object(members) => members
                .iter()
                .map(|(key, value)| match key.as_str() {
                    "distance" => value.number().unwrap_or(0),
                    _ => value.deepest_distance(),
                })
                .max()
                .unwrap_or(0),
            Self::List(items) => items.iter().map(Self::deepest_distance).max().unwrap_or(0),
            Self::Leaf(_) => 0,
        }
    }
}

/// One step of a path into an answer.
#[derive(Clone, Copy)]
enum Step {
    Key(&'static str),
    /// Every item of a list.
    Each,
    /// Every value of an object.
    Members,
    /// This value, and every item under `key` of it and of those items, at any depth.
    Down(&'static str),
}

fn each_at(json: &mut Json, path: &[Step], act: &mut dyn FnMut(&mut Json)) {
    let Some((step, rest)) = path.split_first() else {
        act(json);
        return;
    };
    match (step, json) {
        (Step::Key(key), json) => {
            if let Some(member) = json.member_mut(key) {
                each_at(member, rest, act);
            }
        }
        (Step::Each, Json::List(items)) => {
            for item in items {
                each_at(item, rest, act);
            }
        }
        (Step::Members, Json::Object(members)) => {
            for (_, value) in members {
                each_at(value, rest, act);
            }
        }
        (Step::Down(key), json) => {
            each_at(json, rest, act);
            if let Some(Json::List(items)) = json.member_mut(key) {
                for item in items {
                    each_at(item, path, act);
                }
            }
        }
        _ => {}
    }
}

/// A path whose last step names a key, split into the way to its object and the key.
fn parent_and_key(path: &'static [Step]) -> Option<(&'static [Step], &'static str)> {
    match path.split_last() {
        Some((Step::Key(key), parent)) => Some((parent, key)),
        _ => None,
    }
}

/// Every node of a reply, by slug, with its fields but the slug, in the order first met.
#[derive(Default, Clone)]
struct NodeTable(IndexMap<String, Vec<(String, Json)>>);

impl NodeTable {
    /// Keeps the fields of `node` when it is a node, and gives its slug.
    fn keep(&mut self, node: &Json) -> Option<String> {
        let Json::Object(fields) = node else {
            return None;
        };
        node.member("uid")?;
        let slug = node.member("slug")?.text()?;
        let entry = self.0.entry(slug.clone()).or_default();
        for (key, value) in fields {
            if key != "slug" && !entry.iter().any(|(known, _)| known == key) {
                entry.push((key.clone(), value.clone()));
            }
        }
        Some(slug)
    }

    /// The table of the nodes `reply` still names.
    fn named_in(&self, reply: &Json) -> Json {
        let mut named = HashSet::new();
        reply.collect_texts(&mut named);
        Json::Object(
            self.0
                .iter()
                .filter(|(slug, _)| named.contains(*slug))
                .map(|(slug, fields)| (slug.clone(), Json::Object(fields.clone())))
                .collect(),
        )
    }
}

/// The call that reads on from a cut reply.
#[derive(Clone, Copy)]
enum Narrower {
    /// One step less deep than the reply went.
    Depth,
    /// The pattern without its last step.
    Pattern,
    /// The project by domain.
    ProjectMap,
    /// No more rows than the reply kept, and fewer than the call asked for.
    Limit,
}

/// How one operation's reply is reshaped and cut.
struct Shape {
    /// A node under the last key, whose row names it by slug: kept in the table, taken out.
    lifted: &'static [&'static [Step]],
    /// A node, or a list of nodes: each kept in the table and written as its slug.
    named: &'static [&'static [Step]],
    /// The lists the budget may shorten, each with the name `narrowedToFit` gives it.
    cut: &'static [(&'static str, &'static [Step])],
    narrower: Narrower,
}

const PATH_ROW_NODE: &[Step] = &[
    Step::Key("paths"),
    Step::Key("rows"),
    Step::Each,
    Step::Key("node"),
];
const LAYER_NODES: &[Step] = &[Step::Key("layers"), Step::Each, Step::Key("nodes")];
const PATH_ROWS: &[Step] = &[Step::Key("paths"), Step::Key("rows")];
const EDGE_ROWS: &[Step] = &[Step::Key("edges"), Step::Key("rows")];

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
fn shape_of(operation: &str) -> Option<Shape> {
    let shape = match operation {
        "project_scope" => Shape {
            lifted: &[
                &[Step::Key("node")],
                &[
                    Step::Key("edges"),
                    Step::Members,
                    Step::Key("edges"),
                    Step::Each,
                    Step::Key("fromNode"),
                ],
                &[
                    Step::Key("edges"),
                    Step::Members,
                    Step::Key("edges"),
                    Step::Each,
                    Step::Key("toNode"),
                ],
            ],
            named: &[&[Step::Key("nodes"), Step::Key("rows")]],
            cut: &[
                ("nodes.rows", &[Step::Key("nodes"), Step::Key("rows")]),
                (
                    "edges.*.edges",
                    &[Step::Key("edges"), Step::Members, Step::Key("edges")],
                ),
            ],
            narrower: Narrower::ProjectMap,
        },
        "reachability" => Shape {
            lifted: &[&[Step::Key("node")], PATH_ROW_NODE],
            named: &[LAYER_NODES, &[Step::Key("terminalNodes")]],
            cut: &[
                ("layers[].nodes", LAYER_NODES),
                ("paths.rows", PATH_ROWS),
                ("terminalNodes", &[Step::Key("terminalNodes")]),
                ("edges.rows", EDGE_ROWS),
            ],
            narrower: Narrower::Depth,
        },
        "pattern_walk" => Shape {
            lifted: &[&[Step::Key("node")], PATH_ROW_NODE],
            named: &[LAYER_NODES, &[Step::Key("endNodes")]],
            cut: &[
                ("layers[].nodes", LAYER_NODES),
                ("endNodes", &[Step::Key("endNodes")]),
                ("paths.rows", PATH_ROWS),
                ("edges.rows", EDGE_ROWS),
            ],
            narrower: Narrower::Pattern,
        },
        "subgraph" => Shape {
            lifted: &[&[Step::Key("nodes"), Step::Each, Step::Key("node")]],
            named: &[],
            cut: &[
                ("nodes", &[Step::Key("nodes")]),
                ("edges", &[Step::Key("edges")]),
            ],
            narrower: Narrower::Depth,
        },
        "containment_tree" => Shape {
            lifted: &[&[
                Step::Key("roots"),
                Step::Each,
                Step::Down("children"),
                Step::Key("node"),
            ]],
            named: &[],
            cut: &[
                ("roots", &[Step::Key("roots")]),
                (
                    "roots[].children",
                    &[
                        Step::Key("roots"),
                        Step::Each,
                        Step::Down("children"),
                        Step::Key("children"),
                    ],
                ),
            ],
            narrower: Narrower::Depth,
        },
        "communities" => Shape {
            lifted: &[],
            named: &[
                &[
                    Step::Key("communities"),
                    Step::Each,
                    Step::Key("representative"),
                ],
                &[Step::Key("communities"), Step::Each, Step::Key("nodes")],
            ],
            // `limit` counts communities and cross edges; a community's nodes stop at a constant, so
            // the cut keeps whole communities and nextCall asks for as many.
            cut: &[
                ("communities", &[Step::Key("communities")]),
                (
                    "crossCommunityEdges.rows",
                    &[Step::Key("crossCommunityEdges"), Step::Key("rows")],
                ),
            ],
            narrower: Narrower::Limit,
        },
        _ => return None,
    };
    Some(shape)
}

/// Moves every node `shape` names into `table`, leaving slugs behind.
fn lift_nodes(reply: &mut Json, shape: &Shape, table: &mut NodeTable) {
    for path in shape.lifted {
        let Some((parent, key)) = parent_and_key(path) else {
            continue;
        };
        each_at(reply, parent, &mut |row| {
            if let Some(node) = row.take(key) {
                table.keep(&node);
            }
        });
    }
    for path in shape.named {
        each_at(reply, path, &mut |value| match value {
            Json::List(items) => {
                for item in items {
                    if let Some(slug) = table.keep(item) {
                        *item = Json::text_leaf(&slug);
                    }
                }
            }
            node => {
                if let Some(slug) = table.keep(node) {
                    *node = Json::text_leaf(&slug);
                }
            }
        });
    }
}

/// The longest list the budget may cut.
fn longest_list(reply: &mut Json, shape: &Shape) -> usize {
    let mut longest = 0;
    for (_, path) in shape.cut {
        each_at(reply, path, &mut |list| {
            if let Json::List(items) = list {
                longest = longest.max(items.len());
            }
        });
    }
    longest
}

/// Cuts every list of `shape` to `kept` rows and marks each cut where its answer has a mark: the
/// list's own `limited` or `nodeLimited`, else the answer's `limited`. Gives the names of the lists cut.
fn cut_lists(reply: &mut Json, shape: &Shape, kept: usize) -> Vec<&'static str> {
    let mut names = Vec::new();
    let mut unmarked = false;
    for (name, path) in shape.cut {
        let Some((parent, key)) = parent_and_key(path) else {
            continue;
        };
        let mut was_cut = false;
        each_at(reply, parent, &mut |row| {
            let Some(Json::List(items)) = row.member_mut(key) else {
                return;
            };
            if items.len() <= kept {
                return;
            }
            items.truncate(kept);
            was_cut = true;
            let mark = ["limited", "nodeLimited"]
                .into_iter()
                .find(|mark| row.member(mark).is_some());
            match mark {
                Some(mark) => row.put(mark, Json::leaf("true".to_string()), mark),
                None => unmarked = true,
            }
        });
        if was_cut {
            names.push(*name);
        }
    }
    if unmarked && reply.member("limited").is_some() {
        reply.put("limited", Json::leaf("true".to_string()), "limited");
    }
    names
}

/// What `next` says when no smaller call of the operation is left to offer.
const NO_NEXT_CALL: &str =
    "no smaller call of this operation is left; `types` narrows the relations it follows.";

/// The rows the call asked for: its own `limit`, else the one its answer states it used.
fn stated_limit(sent: &Json, reply: &Json) -> Option<usize> {
    sent.member("limit").and_then(Json::number).or_else(|| {
        reply
            .member("parameters")
            .and_then(|parameters| parameters.member("limit"))
            .and_then(Json::number)
    })
}

/// The arguments of the call that reads on from a reply cut to `kept` rows, and what it does.
/// `None` when no call smaller than this one is left: a nextCall never repeats the call.
fn next_arguments(
    arguments: &Arguments,
    reply: &Json,
    narrower: Narrower,
    kept: usize,
) -> Option<(Json, &'static str)> {
    let sent = Json::Object(
        arguments
            .keys()
            .filter_map(|key| {
                let raw = arguments.get(key)?;
                Some((key.to_string(), Json::leaf(raw.get().to_string())))
            })
            .collect(),
    );
    let next = narrower_call(sent.clone(), reply, narrower, kept)?;
    let repeats = to_string(&next.0).ok() == to_string(&sent).ok();
    (!repeats).then_some(next)
}

fn narrower_call(
    mut sent: Json,
    reply: &Json,
    narrower: Narrower,
    kept: usize,
) -> Option<(Json, &'static str)> {
    let as_limit = |mut sent: Json| {
        let rows = kept.max(1);
        let rows =
            stated_limit(&sent, reply).map_or(rows, |stated| rows.min(stated.saturating_sub(1)));
        if rows == 0 {
            return None;
        }
        sent.put("limit", Json::leaf(rows.to_string()), "");
        Some((
            sent,
            "nextCall asks for no more rows than this reply kept; `types` narrows the relations it follows.",
        ))
    };
    match narrower {
        Narrower::Depth => {
            let went = reply
                .member("depth")
                .and_then(Json::number)
                .unwrap_or(usize::MAX)
                .min(reply.deepest_distance());
            if went <= 1 {
                return as_limit(sent);
            }
            sent.put("depth", Json::leaf((went - 1).to_string()), "");
            Some((
                sent,
                "nextCall walks one step less deep; a slug of this reply as the new start reads on from there.",
            ))
        }
        Narrower::Pattern => {
            let Some(Json::List(pattern)) = reply.member("pattern") else {
                return as_limit(sent);
            };
            if pattern.len() <= 1 {
                return as_limit(sent);
            }
            let shorter = pattern.iter().take(pattern.len() - 1).cloned().collect();
            sent.put("pattern", Json::List(shorter), "");
            Some((
                sent,
                "nextCall walks the pattern without its last step; an end node of it as the new start reads the last step.",
            ))
        }
        Narrower::ProjectMap => {
            let project = reply
                .member("project")
                .cloned()
                .unwrap_or_else(|| Json::leaf("null".to_string()));
            let call = Json::Object(vec![
                ("operation".to_string(), Json::text_leaf("project_map")),
                ("project".to_string(), project),
            ]);
            Some((
                call,
                "nextCall lists the project by domain; subgraph with a domain's slug and depth 1 reads that domain's edges.",
            ))
        }
        Narrower::Limit => as_limit(sent),
    }
}

/// `reply` with its node table, and with `narrowedToFit` when `cut` says the lists were cut.
fn written(mut reply: Json, table: &NodeTable, cut: Option<Json>) -> Result<String, ToolError> {
    let nodes = table.named_in(&reply);
    if let Some(cut) = cut {
        reply.put("narrowedToFit", cut, "compiledSummary");
    }
    reply.put("nodesBySlug", nodes, "compiledSummary");
    to_string(&reply).map_err(|error| ToolError::failed(error.to_string()))
}

/// The answer of `operation`, each node once, cut to the budget. An operation with no shape is
/// written as it is.
pub(super) fn shaped_answer<T: Serialize>(
    answer: &T,
    operation: &str,
    arguments: &Arguments,
) -> Result<ToolOutput, ToolError> {
    let Some(shape) = shape_of(operation) else {
        return ToolOutput::json(answer);
    };
    let failed = |error: serde_json::Error| ToolError::failed(error.to_string());
    let text = to_string(answer).map_err(failed)?;
    let mut reply = Json::parse(&text).map_err(failed)?;
    let mut table = NodeTable::default();
    lift_nodes(&mut reply, &shape, &mut table);
    let whole = written(reply.clone(), &table, None)?;
    let whole_bytes = reply_bytes(&whole);
    if whole_bytes <= QUERY_REPLY_BUDGET_BYTES {
        return raw_output(whole);
    }
    let longest = longest_list(&mut reply, &shape);
    let render = |kept: usize| -> Result<String, ToolError> {
        let mut cut = reply.clone();
        let lists = cut_lists(&mut cut, &shape, kept);
        let next = next_arguments(arguments, &reply, shape.narrower, kept);
        let next_sentence = next.as_ref().map_or(NO_NEXT_CALL, |(_, sentence)| sentence);
        let mut note = vec![
            (
                "budgetBytes".to_string(),
                Json::leaf(QUERY_REPLY_BUDGET_BYTES.to_string()),
            ),
            ("fullBytes".to_string(), Json::leaf(whole_bytes.to_string())),
            ("limit".to_string(), Json::leaf(kept.to_string())),
            (
                "lists".to_string(),
                Json::List(lists.iter().map(|name| Json::text_leaf(name)).collect()),
            ),
            (
                "next".to_string(),
                Json::text_leaf(&format!(
                    "Lists were cut to their first {kept} rows to keep this reply under {QUERY_REPLY_BUDGET_BYTES} bytes; {next_sentence}"
                )),
            ),
        ];
        if let Some((next_arguments, _)) = next {
            note.push((
                "nextCall".to_string(),
                Json::Object(vec![
                    ("tool".to_string(), Json::text_leaf("query_ontology")),
                    ("arguments".to_string(), next_arguments),
                ]),
            ));
        }
        written(cut, &table, Some(Json::Object(note)))
    };
    // The reply grows with the rows it keeps, so the most that fit are found by bisection.
    let (mut fitting, mut over) = (0, longest);
    while over - fitting > 1 {
        let middle = fitting + (over - fitting) / 2;
        if reply_bytes(&render(middle)?) <= QUERY_REPLY_BUDGET_BYTES {
            fitting = middle;
        } else {
            over = middle;
        }
    }
    raw_output(render(fitting)?)
}

fn raw_output(text: String) -> Result<ToolOutput, ToolError> {
    let raw = RawValue::from_string(text).map_err(|error| ToolError::failed(error.to_string()))?;
    ToolOutput::json(&raw)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_answer_read_into_the_tree_is_written_back_byte_for_byte() {
        let text =
            r#"{"z":1797385349666.2764,"a":[1e+21,-0.1,null,true,"é \" \\ \n"],"é":{"b":{}}}"#;
        let tree = Json::parse(text).expect("parses");
        assert_eq!(to_string(&tree).expect("writes"), text);
    }

    fn arguments(text: &str) -> Arguments {
        Arguments::from_fields(serde_json::from_str(text).expect("arguments"))
    }

    fn next_limit(sent: &str, kept: usize) -> Option<String> {
        let reply = Json::parse(r#"{"parameters":{"limit":20}}"#).expect("parses");
        next_arguments(&arguments(sent), &reply, Narrower::Limit, kept)
            .map(|(next, _)| to_string(&next).expect("writes"))
    }

    #[test]
    fn a_next_call_asks_for_fewer_rows_than_the_call_did_and_is_left_out_when_none_are_fewer() {
        assert_eq!(
            next_limit(r#"{"operation":"communities"}"#, 18).as_deref(),
            Some(r#"{"operation":"communities","limit":18}"#)
        );
        assert_eq!(
            next_limit(r#"{"operation":"communities","limit":18}"#, 18).as_deref(),
            Some(r#"{"operation":"communities","limit":17}"#)
        );
        assert_eq!(
            next_limit(r#"{"operation":"communities","limit":3}"#, 0).as_deref(),
            Some(r#"{"operation":"communities","limit":1}"#)
        );
        assert_eq!(
            next_limit(r#"{"operation":"communities","limit":1}"#, 0),
            None
        );
    }

    #[test]
    fn a_lifted_node_leaves_its_slug_and_a_listed_node_becomes_it() {
        let text = r#"{"project":"p","node":{"uid":"1","slug":"p","kind":"project"},"nodes":{"rows":[{"uid":"2","slug":"d","kind":"domain"}]},"edges":{"internal":{"edges":[{"from":"d","to":"p","fromNode":{"uid":"2","slug":"d","kind":"domain"},"toNode":{"uid":"1","slug":"p","kind":"project","inDegree":1}}]}},"compiledSummary":{}}"#;
        let mut reply = Json::parse(text).expect("parses");
        let shape = shape_of("project_scope").expect("a shape");
        let mut table = NodeTable::default();
        lift_nodes(&mut reply, &shape, &mut table);
        assert_eq!(
            written(reply, &table, None).expect("writes"),
            r#"{"project":"p","nodes":{"rows":["d"]},"edges":{"internal":{"edges":[{"from":"d","to":"p"}]}},"nodesBySlug":{"p":{"uid":"1","kind":"project","inDegree":1},"d":{"uid":"2","kind":"domain"}},"compiledSummary":{}}"#
        );
    }
}
