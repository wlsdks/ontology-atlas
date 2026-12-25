//! The rows of `shapes.json` as the readers use them. A row's `params.test` names the test its
//! family's reader runs; the other params are that test's words. A row whose test this crate
//! does not know reads nothing, and `tests/classify_shapes.rs` fails on it.

use std::sync::LazyLock;

use serde::Deserialize;

use crate::{ShapeFamily, ShapeId, ShapeRow, shapes};

/// What a timer row asks of a deferred callback, or of the place the deferral is made.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "test", rename_all = "camelCase")]
pub enum TimerTest {
    /// The callback calls, reads or writes one of these names. `call_words` match a word of a
    /// called name (`restoreFocusAfterClose` holds `focus`), a setter's name aside. With
    /// `double_frame`, a frame deferral whose callback only defers to another frame counts too.
    #[serde(rename_all = "camelCase")]
    Touches {
        #[serde(default)]
        calls: Vec<String>,
        #[serde(default)]
        call_words: Vec<String>,
        #[serde(default)]
        reads: Vec<String>,
        #[serde(default)]
        writes: Vec<String>,
        #[serde(default)]
        double_frame: bool,
    },
    /// Every effect of the callback sets state: a bare `set<Name>(...)` or an assignment, through
    /// `transparent_calls` (`flushSync(() => ...)`) and further deferrals. Only when the written
    /// delay is at most `max_delay_ms`: a longer one is a lifetime, not a hop. A zero-delay call
    /// of `zero_delay_hops` counts whatever its callback does.
    #[serde(rename_all = "camelCase")]
    OnlySets {
        setter_prefix: String,
        #[serde(default)]
        max_delay_ms: u64,
        #[serde(default)]
        transparent_calls: Vec<String>,
        #[serde(default)]
        zero_delay_hops: Vec<String>,
    },
    /// The deferral is made inside a state setter's updater, to write another store after it.
    #[serde(rename_all = "camelCase")]
    InsideUpdater { setter_prefix: String },
    /// The callback schedules itself again and counts its tries in a name kept outside it.
    SelfReschedulesWithCounter,
}

impl TimerTest {
    /// Whether the test reads where the deferral is made rather than what its callback does.
    pub fn reads_context(&self) -> bool {
        matches!(
            self,
            Self::InsideUpdater { .. } | Self::SelfReschedulesWithCounter
        )
    }

    /// The order tests run in: a deferral's place says most, then a named thing its callback
    /// touches (a focus, a layout read), then that it only sets state, which most callbacks
    /// that touch something also do.
    fn precedence(&self) -> u8 {
        match self {
            Self::InsideUpdater { .. } | Self::SelfReschedulesWithCounter => 0,
            Self::Touches { .. } => 1,
            Self::OnlySets { .. } => 2,
        }
    }
}

/// What a catch row counts.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "test", rename_all = "camelCase")]
pub enum CatchTest {
    /// `.catch(handler)` whose handler takes nothing and returns one of `returns` (`null`,
    /// `undefined`, `emptyObject`), or, with `empty_block`, whose block holds no statement.
    #[serde(rename_all = "camelCase")]
    PromiseCatch {
        returns: Vec<String>,
        #[serde(default)]
        empty_block: bool,
    },
    /// A `catch` clause with nothing in its block, not even a comment.
    EmptyCatchClause,
}

/// What a comment row counts.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "test", rename_all = "camelCase")]
pub enum CommentTest {
    /// A comment that starts with this directive (`eslint-disable`, `eslint-disable-next-line`).
    Directive { prefix: String },
}

/// One row, read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Rule {
    Timer(TimerTest),
    Catch(CatchTest),
    Comment(CommentTest),
}

/// A row's test and the lint rules that forbid its shape: a disable of one of them over the
/// shape's line counts as the shape, not also as a disable (`params.foldRules`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReadRow {
    pub id: ShapeId,
    pub rule: Rule,
    pub fold_rules: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Folds {
    #[serde(default)]
    fold_rules: Vec<String>,
}

/// A row's test, or why it has none.
pub fn read(row: &ShapeRow) -> Result<ReadRow, String> {
    let params = serde_json::Value::Object(row.params.clone());
    let rule = match row.family {
        ShapeFamily::Timer => serde_json::from_value(params.clone()).map(Rule::Timer),
        ShapeFamily::Catch => serde_json::from_value(params.clone()).map(Rule::Catch),
        ShapeFamily::Comment => serde_json::from_value(params.clone()).map(Rule::Comment),
    };
    let folds: Result<Folds, _> = serde_json::from_value(params);
    match (rule, folds) {
        (Ok(rule), Ok(folds)) => Ok(ReadRow {
            id: row.id.clone(),
            rule,
            fold_rules: folds.fold_rules,
        }),
        (Err(error), _) | (_, Err(error)) => Err(format!("shapes.json row {}: {error}", row.id)),
    }
}

/// Every row this crate can read, in `shapes.json` order.
static ROWS: LazyLock<Vec<ReadRow>> =
    LazyLock::new(|| shapes().iter().filter_map(|row| read(row).ok()).collect());

/// The lint rules that fold into this shape.
pub fn fold_rules(shape: &str) -> &'static [String] {
    ROWS.iter()
        .find(|row| row.id == shape)
        .map_or_default(|row| row.fold_rules.as_slice())
}

/// The timer rows in the order their tests run ([`TimerTest::precedence`]), then file order.
pub fn timer_rules() -> &'static [(&'static str, &'static TimerTest)] {
    static TIMERS: LazyLock<Vec<(&str, &TimerTest)>> = LazyLock::new(|| {
        let mut timers: Vec<(&str, &TimerTest)> = ROWS
            .iter()
            .filter_map(|row| match &row.rule {
                Rule::Timer(test) => Some((row.id.as_str(), test)),
                _ => None,
            })
            .collect();
        timers.sort_by_key(|(_, test)| test.precedence());
        timers
    });
    &TIMERS
}

/// The catch rows, in `shapes.json` order.
pub fn catch_rules() -> impl Iterator<Item = (&'static str, &'static CatchTest)> {
    ROWS.iter().filter_map(|row| match &row.rule {
        Rule::Catch(test) => Some((row.id.as_str(), test)),
        _ => None,
    })
}

/// The comment rows, in `shapes.json` order.
pub fn comment_rules() -> impl Iterator<Item = (&'static str, &'static CommentTest)> {
    ROWS.iter().filter_map(|row| match &row.rule {
        Rule::Comment(test) => Some((row.id.as_str(), test)),
        _ => None,
    })
}
