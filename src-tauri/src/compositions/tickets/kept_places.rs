//! What each ticket that is not held whole says of the parts it is about, so that the tickets of concept after
//! concept are told without reading tens of thousands of files each time.

use std::collections::HashMap;
use std::sync::Arc;

use atlas_contract::Moment;
use work_tickets::{TicketNumber, TicketStore};

use super::about_a_part::Places;
use super::held::Read;
use super::keeps_left::{is_lately, leaves_from};
use super::marks::FileMark;

/// About a hundred thousand tickets. Those past it are read from their files each time.
const MOST_BYTES: usize = 32 * 1024 * 1024;
/// What one takes beside its texts.
const ONE: usize = 128;

#[derive(Debug, Clone)]
pub(super) struct KeptOne {
    mark: FileMark,
    pub(super) places: Arc<Places>,
    is_unfinished: bool,
    leaves_from: Option<Moment>,
}

impl KeptOne {
    /// `mark` was taken before the read, so a file written meanwhile is read again.
    pub(super) fn of(mark: FileMark, read: &Read) -> Self {
        let places = read.ticket().map(|ticket| Places::of(ticket));
        Self {
            mark,
            places: Arc::new(places.unwrap_or_default()),
            is_unfinished: read.is_unfinished(),
            leaves_from: read.ticket().and_then(|ticket| leaves_from(ticket)),
        }
    }

    /// Whether the ticket is to be held whole though it is past the newest.
    pub(super) fn is_held(&self, now_ms: i64) -> bool {
        self.is_unfinished || self.leaves_from.is_some_and(|at| is_lately(at, now_ms))
    }

    fn bytes(&self) -> usize {
        ONE + self.places.bytes()
    }
}

#[derive(Debug, Default)]
pub(super) struct KeptPlaces {
    of: HashMap<TicketNumber, KeptOne>,
    bytes: usize,
}

impl KeptPlaces {
    /// While the file stands as it did when it was read.
    pub(super) fn get(&self, number: TicketNumber, mark: FileMark) -> Option<KeptOne> {
        let one = self.of.get(&number)?;
        (one.mark == mark && mark.tells()).then(|| one.clone())
    }

    pub(super) fn keep(&mut self, number: TicketNumber, one: KeptOne) {
        self.let_go(number);
        let bytes = one.bytes();
        if self.bytes + bytes <= MOST_BYTES {
            self.bytes += bytes;
            self.of.insert(number, one);
        }
    }

    fn let_go(&mut self, number: TicketNumber) {
        if let Some(before) = self.of.remove(&number) {
            self.bytes -= before.bytes();
        }
    }

    /// Lets go of those that are not among `numbers`, the highest first, once some of them must be gone.
    pub(super) fn follow(&mut self, numbers: &[TicketNumber]) {
        if self.of.len() <= numbers.len() {
            return;
        }
        let is_gone = |number: &&TicketNumber| {
            let there = numbers.binary_search_by(|one| number.cmp(&one));
            there.is_err()
        };
        let gone: Vec<TicketNumber> = self.of.keys().filter(is_gone).copied().collect();
        for number in gone {
            self.let_go(number);
        }
    }
}

/// `None` for a ticket whose file is not there.
pub(super) fn mark_of(store: &TicketStore, number: TicketNumber) -> Option<FileMark> {
    FileMark::of(&store.file_of(number))
}
