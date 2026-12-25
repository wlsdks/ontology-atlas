use std::collections::VecDeque;
use std::fmt;
use std::sync::Arc;

use super::{Position, UNACKNOWLEDGED_BYTES};

/// More than what a frame writes around its body.
const ENVELOPE_BYTES: usize = 64;

/// What one attachment is told and has not acknowledged.
#[derive(Debug, Default)]
pub(super) struct Window {
    /// `None` until its first snapshot.
    told: Option<Position>,
    on_way: VecDeque<OnWay>,
    on_way_bytes: usize,
    marked: Option<Marked>,
}

#[derive(Debug)]
struct OnWay {
    at: Position,
    bytes: usize,
}

/// A body too large to send whole, held until it is acknowledged.
#[derive(Debug)]
struct Marked {
    at: Position,
    body: Arc<str>,
}

#[derive(Debug, Clone, Copy)]
enum Kind {
    Snapshot,
    Item,
}

impl fmt::Display for Kind {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(match self {
            Self::Snapshot => "snapshot",
            Self::Item => "item",
        })
    }
}

impl Window {
    pub(super) fn told(&self) -> Option<Position> {
        self.told
    }

    /// The item after the last one told. `None` while the window has no room for it.
    pub(super) fn item(&mut self, body: Arc<str>) -> Option<String> {
        let has_room = self.on_way_bytes + cost_of(&body) <= UNACKNOWLEDGED_BYTES;
        let at = self.told.unwrap_or_default().next();
        has_room.then(|| self.send(Kind::Item, at, body))
    }

    /// Any snapshot fits where nothing is on its way, so none is made to be thrown away.
    pub(super) fn has_room_for_a_snapshot(&self) -> bool {
        self.on_way.is_empty()
    }

    pub(super) fn snapshot(&mut self, at: Position, body: Arc<str>) -> String {
        self.send(Kind::Snapshot, at, body)
    }

    fn send(&mut self, kind: Kind, at: Position, body: Arc<str>) -> String {
        let bytes = cost_of(&body);
        self.told = Some(at);
        self.on_way.push_back(OnWay { at, bytes });
        self.on_way_bytes += bytes;
        if is_whole(&body) {
            return format!(r#"{{"kind":"{kind}","at":{at},"body":{body}}}"#);
        }
        let size = body.len();
        self.marked = Some(Marked { at, body });
        format!(r#"{{"kind":"marker","of":"{kind}","at":{at},"bytes":{size}}}"#)
    }

    pub(super) fn acknowledge(&mut self, through: Position) {
        while let Some(first) = self.on_way.front()
            && first.at <= through
        {
            self.on_way_bytes -= first.bytes;
            self.on_way.pop_front();
        }
        self.marked.take_if(|marked| marked.at <= through);
    }

    /// Whether a body is still to be read, which an end would cut off.
    pub(super) fn is_being_read(&self) -> bool {
        self.marked.is_some()
    }

    pub(super) fn part(&self, at: Position, from: usize) -> Option<Vec<u8>> {
        let marked = self.marked.as_ref().filter(|marked| marked.at == at)?;
        let rest = marked.body.as_bytes().get(from..)?;
        let part = rest.get(..UNACKNOWLEDGED_BYTES).unwrap_or(rest);
        (!part.is_empty()).then(|| part.to_vec())
    }

    #[cfg(test)]
    pub(super) fn held_bytes(&self) -> usize {
        self.marked.as_ref().map_or(0, |marked| marked.body.len())
    }
}

fn is_whole(body: &str) -> bool {
    body.len() + ENVELOPE_BYTES <= UNACKNOWLEDGED_BYTES
}

/// A marker takes the whole window: its body is read in parts of that size, one at a time.
fn cost_of(body: &str) -> usize {
    if is_whole(body) {
        body.len() + ENVELOPE_BYTES
    } else {
        UNACKNOWLEDGED_BYTES
    }
}
