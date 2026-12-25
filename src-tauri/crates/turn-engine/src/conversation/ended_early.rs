//! The line under an answer that is not whole. The agent's history does not say it, so it is
//! remembered by the request's words and which of its repeats it is.

use std::collections::HashMap;

use super::remark::{EndedEarly, Remark};
use super::rows::{Request, Row, RowBody, RowIds, Rows};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EndedRequest {
    pub text: String,
    /// How many requests before it had the same words.
    pub repeat: usize,
    pub how: EndedEarly,
    /// Whether the agent had done anything for it, which a history may leave out: a call that was allowed
    /// and never ended is in none.
    pub has_begun: bool,
}

impl EndedRequest {
    /// The last request of `rows`, or `None` when nothing was asked.
    pub(super) fn last_of(rows: &Rows, how: EndedEarly) -> Option<Self> {
        let texts = rows.iter().filter_map(|row| match &row.body {
            RowBody::Person {
                request: Request { text, .. },
            } => Some(text),
            _ => None,
        });
        let texts: Vec<&String> = texts.collect();
        let (last, before) = texts.split_last()?;
        Some(Self {
            text: (*last).clone(),
            repeat: before.iter().filter(|text| *text == last).count(),
            how,
            has_begun: since_last_request(rows).any(|row| row.body.is_work()),
        })
    }
}

impl EndedEarly {
    /// The line for an answer of `rows`, the ones after its request, or of more than they show where it
    /// `has_begun`; `None` where one stands already.
    pub(super) fn mark<'a>(
        self,
        has_begun: bool,
        mut rows: impl Iterator<Item = &'a Row> + Clone,
    ) -> Option<Remark> {
        let last = rows.clone().last();
        if last.is_some_and(|row| {
            matches!(
                row.body,
                RowBody::Remark {
                    remark: Remark::EndedEarly { .. }
                }
            )
        }) {
            return None;
        }
        let has_begun = has_begun || rows.any(|row| row.body.is_work());
        let is_unanswered = self == Self::Stopped && !has_begun;
        Some(Remark::EndedEarly {
            how: if is_unanswered {
                Self::StoppedBeforeAnswer
            } else {
                self
            },
        })
    }
}

/// The rows after the last request.
pub(super) fn since_last_request(rows: &Rows) -> impl Iterator<Item = &Row> + Clone {
    let is_request = |row: &Row| matches!(row.body, RowBody::Person { .. });
    let from = rows.iter().rposition(is_request).map_or(0, |at| at + 1);
    rows.iter().skip(from)
}

/// `rows` with the line under each answer of a loaded history that ended early. O(rows).
pub(super) fn marked(rows: Vec<Row>, ended: &[EndedRequest], ids: &mut RowIds) -> Vec<Row> {
    if ended.is_empty() {
        return rows;
    }
    let mut repeats: HashMap<String, usize> = HashMap::new();
    let mut told: Vec<Row> = Vec::with_capacity(rows.len());
    let mut open: Option<(&EndedRequest, usize)> = None;
    let mut close = |told: &mut Vec<Row>, open: Option<(&EndedRequest, usize)>| {
        let Some((one, from)) = open else { return };
        if let Some(mark) = one.how.mark(one.has_begun, told.iter().skip(from)) {
            told.push(ids.row(RowBody::Remark { remark: mark }));
        }
    };
    for row in rows {
        if let RowBody::Person {
            request: Request { text, .. },
        } = &row.body
        {
            close(&mut told, open.take());
            let repeat = repeats.entry(text.clone()).or_default();
            let found = ended
                .iter()
                .find(|one| one.text == *text && one.repeat == *repeat);
            open = found.map(|one| (one, told.len() + 1));
            *repeat += 1;
        }
        told.push(row);
    }
    close(&mut told, open);
    told
}
