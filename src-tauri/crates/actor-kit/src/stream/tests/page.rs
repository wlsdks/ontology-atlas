use std::collections::VecDeque;

use serde_json::Value;

use super::super::{Attachment, Due, Position, UNACKNOWLEDGED_BYTES, lock};

/// A page as the client of `src/shared/lib/atlas-client/open-stream.ts` behaves, at any pace.
pub(super) struct Page {
    attachment: Attachment,
    inbox: VecDeque<(Value, usize)>,
    /// Handed on and not acknowledged: the place and the bytes of each.
    handed_on: Vec<(u64, usize)>,
    reading: Vec<u8>,
    shown: Value,
    snapshots: usize,
}

impl Page {
    pub(super) fn of(attachment: Attachment) -> Self {
        Self {
            attachment,
            inbox: VecDeque::new(),
            handed_on: Vec::new(),
            reading: Vec::new(),
            shown: Value::Null,
            snapshots: 0,
        }
    }

    pub(super) fn next(&mut self) -> Option<Value> {
        let Due::Frame(frame) = self.attachment.due().unwrap() else {
            return None;
        };
        let read: Value = serde_json::from_str(&frame).unwrap();
        self.inbox.push_back((read.clone(), frame.len()));
        Some(read)
    }

    /// Asked of a page that has caught up: a frame still due would be lost.
    pub(super) fn is_ended(&self) -> bool {
        matches!(self.attachment.due(), Ok(Due::End))
    }

    pub(super) fn is_sent_what_fits(&mut self) {
        while self.next().is_some() {}
    }

    pub(super) fn part(&self, at: u64, from: usize) -> Option<Vec<u8>> {
        let part = self.attachment.part(Position::at(at), from)?;
        assert!(!part.is_empty() && part.len() <= UNACKNOWLEDGED_BYTES);
        Some(part)
    }

    pub(super) fn reads_body(&self, at: u64) -> Option<Vec<u8>> {
        let mut body = self.part(at, 0)?;
        while let Some(part) = self.part(at, body.len()) {
            body.extend(part);
        }
        Some(body)
    }

    pub(super) fn reads_a_part(&mut self) {
        if let Some(("marker", at, _)) = self.first() {
            let part = self.part(at, self.reading.len());
            self.reading.extend(part.unwrap_or_default());
        }
    }

    fn first(&self) -> Option<(&str, u64, usize)> {
        let (frame, _) = self.inbox.front()?;
        let size = frame["bytes"].as_u64().unwrap_or_default();
        Some((
            frame["kind"].as_str()?,
            frame["at"].as_u64()?,
            usize::try_from(size).unwrap(),
        ))
    }

    pub(super) fn hands_on_one(&mut self) {
        let is_whole = match self.first() {
            Some(("marker", _, size)) => self.reading.len() == size,
            Some(_) => true,
            None => false,
        };
        if !is_whole {
            return;
        }
        let (frame, bytes) = self.inbox.pop_front().unwrap();
        let (kind, body) = if frame["kind"] == "marker" {
            let body = std::mem::take(&mut self.reading);
            (&frame["of"], serde_json::from_slice(&body).unwrap())
        } else {
            (&frame["kind"], frame["body"].clone())
        };
        self.handed_on.push((frame["at"].as_u64().unwrap(), bytes));
        self.fold(kind == "snapshot", body);
    }

    fn fold(&mut self, is_snapshot: bool, body: Value) {
        if is_snapshot {
            self.snapshots += 1;
            self.shown = body;
            return;
        }
        let books = self.shown["books"].as_array_mut().unwrap();
        books.push(body["number"].clone());
        self.shown["lastTitle"] = body["title"].clone();
    }

    pub(super) fn acknowledges(&mut self) {
        if let Some((through, _)) = self.handed_on.last() {
            self.acknowledges_through(*through);
        }
    }

    pub(super) fn acknowledges_through(&mut self, through: u64) {
        self.attachment.acknowledge(Position::at(through));
        self.handed_on.clear();
    }

    pub(super) fn catches_up(&mut self) {
        loop {
            self.is_sent_what_fits();
            let Some((kind, at, size)) = self.first() else {
                if self.handed_on.is_empty() {
                    return;
                }
                self.acknowledges();
                continue;
            };
            if kind == "marker" {
                while self.reading.len() < size {
                    let part = self.part(at, self.reading.len()).unwrap();
                    self.reading.extend(part);
                }
            }
            self.hands_on_one();
            self.acknowledges();
        }
    }

    pub(super) fn on_way_bytes(&self) -> usize {
        let waiting = self.inbox.iter().map(|(_, bytes)| bytes);
        let handed_on = self.handed_on.iter().map(|(_, bytes)| bytes);
        waiting.chain(handed_on).sum()
    }

    pub(super) fn held_bytes(&self) -> usize {
        lock(&self.attachment.window).held_bytes()
    }

    pub(super) fn snapshots(&self) -> usize {
        self.snapshots
    }

    pub(super) fn shown(&self) -> Value {
        self.shown.clone()
    }
}
