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

/// A body too large to send whole, held until it is acknowledged or its reader has stopped.
#[derive(Debug)]
struct Marked {
    at: Position,
    body: Arc<str>,
    /// The newest item there was when a part of it was last read.
    last_read: Position,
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

    /// `None` while the window has no room for it.
    pub(super) fn item(&mut self, at: Position, body: Arc<str>) -> Option<String> {
        let has_room = self.on_way_bytes + cost_of(&body) <= UNACKNOWLEDGED_BYTES;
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
        self.marked = Some(Marked {
            at,
            body,
            last_read: at,
        });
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

    pub(super) fn part(&mut self, at: Position, from: usize, newest: Position) -> Option<Vec<u8>> {
        let marked = self.marked.as_mut().filter(|marked| marked.at == at)?;
        marked.last_read = newest;
        let rest = marked.body.as_bytes().get(from..)?;
        let part = rest.get(..UNACKNOWLEDGED_BYTES).unwrap_or(rest);
        (!part.is_empty()).then(|| part.to_vec())
    }

    pub(super) fn last_read(&self) -> Option<Position> {
        self.marked.as_ref().map(|marked| marked.last_read)
    }

    #[cfg(test)]
    pub(super) fn held_bytes(&self) -> usize {
        self.marked.as_ref().map_or(0, |marked| marked.body.len())
    }

    /// Its reader has read nothing of the marked body while a whole log of items went by.
    pub(super) fn let_go(&mut self) {
        self.marked = None;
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
