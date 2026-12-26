use std::collections::BTreeMap;

use agent_talk::{ItemKey, Part, PartPlace};

/// The parts of one message of the agent that is not whole yet.
pub(super) struct Message {
    pub(super) id: ItemKey,
    /// Every part before it stands in the line.
    next: u32,
    last: Option<u32>,
    /// Those after a part that was not heard yet.
    early: BTreeMap<u32, String>,
}

impl Message {
    pub(super) const fn new(id: ItemKey) -> Self {
        Self {
            id,
            next: 0,
            last: None,
            early: BTreeMap::new(),
        }
    }

    /// What the line reads on with now, which is nothing for a part that was there already.
    pub(super) fn hear(&mut self, part: Part, text: String) -> String {
        if part.place == PartPlace::Last {
            self.last = Some(part.number);
        }
        if part.number >= self.next {
            self.early.insert(part.number, text);
        }
        let mut more = String::new();
        while let Some(text) = self.early.remove(&self.next) {
            self.next += 1;
            more.push_str(&text);
        }
        more
    }

    pub(super) fn bytes(&self) -> usize {
        self.early.values().map(String::len).sum()
    }

    pub(super) fn is_whole(&self) -> bool {
        self.last.is_some_and(|last| self.next > last)
    }

    /// One text for each row of parts without a gap.
    pub(super) fn behind(&self) -> Vec<String> {
        let mut behind: Vec<String> = Vec::new();
        let mut follows = None;
        for (number, text) in &self.early {
            match behind.last_mut().filter(|_| follows == Some(*number)) {
                Some(last) => last.push_str(text),
                None => behind.push(text.clone()),
            }
            follows = number.checked_add(1);
        }
        behind
    }
}
