use std::fmt;
use std::marker::PhantomData;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use atlas_contract::Stream;
use tokio::sync::watch;

use log::{After, Log};
use window::Window;

mod log;
#[cfg(test)]
mod tests;
mod window;

/// Q27: what may be on its way to one attachment before it acknowledges, and the most of a body one
/// ask reads.
pub(crate) const UNACKNOWLEDGED_BYTES: usize = 256 * 1024;

/// The one owner of what a stream tells: the present, and the items that made it so. It tells no
/// attachment anything itself, so none can slow it. Dropped, the stream ends for every attachment once it
/// has been told what was published.
pub struct StreamOwner<S: Stream>(Arc<Owned<S>>);

/// One reader of a stream, which the opener of `S` hands to whoever asked.
pub struct Attached<S>(Attachment, PhantomData<fn() -> S>);

/// How far one reader is told. At most [`UNACKNOWLEDGED_BYTES`] are on their way to it; past that it
/// waits, and keeps nothing but the one body it may be reading.
pub struct Attachment {
    owner: Arc<dyn Owner>,
    window: Mutex<Window>,
}

/// A reader in this process, who gets the present itself: nothing is written for them.
pub struct Follower<S: Stream> {
    owner: Arc<Owned<S>>,
    changed: watch::Receiver<()>,
    told: Option<Position>,
}

/// The place of an item in its stream, or of a snapshot: the last item it holds. The first item is 1.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Default)]
pub struct Position(u64);

impl Position {
    pub const fn at(place: u64) -> Self {
        Self(place)
    }

    const fn next(self) -> Self {
        Self(self.0.saturating_add(1))
    }
}

impl fmt::Display for Position {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(formatter)
    }
}

/// Why an item was not taken.
#[derive(Debug, thiserror::Error)]
pub enum Unpublished {
    #[error("the item does not write as JSON")]
    Unwritable(#[from] serde_json::Error),
    #[error("a fold of this stream panicked, so its present is not whole")]
    Ended,
}

/// Why the present was not told.
#[derive(Debug, thiserror::Error)]
pub enum Unwritten {
    #[error("the present does not write as JSON")]
    Unwritable(#[from] serde_json::Error),
    #[error("folding an item into the present, or writing it, panicked")]
    Panicked,
}

struct Owned<S: Stream> {
    /// Poisoned by a `fold` that panicked, its present is not whole: the stream has ended.
    told: Mutex<Told<S>>,
    /// Wakes every attachment: something was published, acknowledged or ended.
    changed: watch::Sender<()>,
}

struct Told<S: Stream> {
    /// Shared with each snapshot being written, so a reader holds the lock for a pointer's copy alone.
    /// An item published meanwhile copies the whole present first, under the lock.
    present: Arc<S::Snapshot>,
    log: Log,
    life: Life,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Life {
    Running,
    Ended,
}

impl<S: Stream> StreamOwner<S> {
    pub fn new(present: S::Snapshot) -> Self {
        Self(Arc::new(Owned {
            told: Mutex::new(Told {
                present: Arc::new(present),
                log: Log::default(),
                life: Life::Running,
            }),
            changed: watch::Sender::new(()),
        }))
    }

    /// Folds `item` into the present and keeps it for the attachments. An item that does not write as
    /// JSON is refused, and nothing changes. A `fold` that panics ends the stream.
    pub fn publish(&self, item: S::Item) -> Result<(), Unpublished> {
        self.tell(item, Before::Kept)
    }

    /// The same for an item that ends what one before it told: that one is kept for nobody any more, and
    /// a reader who was not told it is told the present.
    pub fn publish_and_forget(&self, item: S::Item) -> Result<(), Unpublished> {
        self.tell(item, Before::Forgotten)
    }

    fn tell(&self, item: S::Item, before: Before) -> Result<(), Unpublished> {
        let text = serde_json::to_string(&item)?;
        // Declared before the lock, so the attachments wake after it is free, or poisoned.
        let _wakes = Wakes(&self.0.changed);
        let mut told = self.0.told.lock().map_err(|_| Unpublished::Ended)?;
        S::fold(Arc::make_mut(&mut told.present), item);
        if before == Before::Forgotten {
            told.log.forget();
        }
        told.log.push(text.into());
        Ok(())
    }

    /// A reader that is told the present first.
    pub fn attach(&self) -> Attached<S> {
        let attachment = Attachment {
            owner: Arc::<Owned<S>>::clone(&self.0),
            window: Mutex::default(),
        };
        Attached(attachment, PhantomData)
    }

    pub fn follow(&self) -> Follower<S> {
        Follower {
            owner: Arc::<Owned<S>>::clone(&self.0),
            changed: self.0.changed.subscribe(),
            told: None,
        }
    }
}

impl<S: Stream> Follower<S> {
    /// The present, once it is another than the one told last. `None` once the stream has ended.
    pub async fn next(&mut self) -> Option<Arc<S::Snapshot>> {
        loop {
            {
                let told = self.owner.told.lock().ok()?;
                let newest = told.log.newest();
                if self.told != Some(newest) {
                    self.told = Some(newest);
                    return Some(Arc::clone(&told.present));
                }
                if told.life == Life::Ended {
                    return None;
                }
            }
            self.changed.changed().await.ok()?;
        }
    }
}

impl<S: Stream> Drop for StreamOwner<S> {
    fn drop(&mut self) {
        let _wakes = Wakes(&self.0.changed);
        if let Ok(mut told) = self.0.told.lock() {
            told.life = Life::Ended;
        }
    }
}

/// What becomes of the items before the one that is published.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Before {
    Kept,
    Forgotten,
}

/// Wakes every attachment as it is dropped.
struct Wakes<'a>(&'a watch::Sender<()>);

impl Drop for Wakes<'_> {
    fn drop(&mut self) {
        self.0.send_replace(());
    }
}

impl<S> From<Attached<S>> for Attachment {
    fn from(attached: Attached<S>) -> Self {
        attached.0
    }
}

/// What an attachment reads of its owner, whichever stream it is.
trait Owner: Send + Sync {
    /// What follows the place a reader was told, `None` before its first snapshot.
    fn after(&self, told: Option<Position>) -> After;
    /// The present as JSON, and its place.
    fn snapshot(&self) -> Result<(Position, String), Unwritten>;
    fn changed(&self) -> &watch::Sender<()>;
}

impl<S: Stream> Owner for Owned<S> {
    fn after(&self, position: Option<Position>) -> After {
        let Ok(told) = self.told.lock() else {
            return After::Ended;
        };
        let after = position.map_or(After::NotKept, |position| told.log.after(position));
        match (after, told.life) {
            (After::Nothing, Life::Ended) => After::Ended,
            (after, _) => after,
        }
    }

    fn snapshot(&self) -> Result<(Position, String), Unwritten> {
        let (at, present) = {
            let told = self.told.lock().map_err(|_| Unwritten::Panicked)?;
            (told.log.newest(), Arc::clone(&told.present))
        };
        let written = catch_unwind(AssertUnwindSafe(|| serde_json::to_string(&*present)));
        Ok((at, written.map_err(|_| Unwritten::Panicked)??))
    }

    fn changed(&self) -> &watch::Sender<()> {
        &self.changed
    }
}

/// What there is to tell an attachment now.
enum Due {
    Frame(String),
    /// Nothing before something is published or acknowledged.
    Nothing,
    End,
}

impl Attachment {
    /// The next frame, as the JSON a page reads: the present, an item, or a marker for a body too large
    /// to send whole. `None` once the stream has ended, and its reader has acknowledged a body it was
    /// reading. One caller at a time.
    pub async fn next(&self) -> Result<Option<String>, Unwritten> {
        let mut changed = self.owner.changed().subscribe();
        loop {
            match self.due()? {
                Due::Frame(frame) => return Ok(Some(frame)),
                Due::End => return Ok(None),
                Due::Nothing => {}
            }
            if changed.changed().await.is_err() {
                return Ok(None);
            }
        }
    }

    /// The reader has handed on every frame through `position`, so as much more may follow.
    pub fn acknowledge(&self, position: Position) {
        lock(&self.window).acknowledge(position);
        self.owner.changed().send_replace(());
    }

    /// The bytes from `from` of the body marked at `position`, at most [`UNACKNOWLEDGED_BYTES`]. `None`
    /// when no such body is marked.
    pub fn part(&self, position: Position, from: usize) -> Option<Vec<u8>> {
        lock(&self.window).part(position, from)
    }

    fn due(&self) -> Result<Due, Unwritten> {
        let mut window = lock(&self.window);
        let frame = match self.owner.after(window.told()) {
            After::Ended if !window.is_being_read() => return Ok(Due::End),
            After::Item(body) => window.item(body),
            After::NotKept if window.has_room_for_a_snapshot() => {
                let (at, body) = self.owner.snapshot()?;
                Some(window.snapshot(at, body.into()))
            }
            After::Nothing | After::Ended | After::NotKept => None,
        };
        Ok(frame.map_or(Due::Nothing, Due::Frame))
    }
}

impl fmt::Debug for Attachment {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("Attachment")
    }
}

fn lock<T>(held: &Mutex<T>) -> MutexGuard<'_, T> {
    held.lock().unwrap_or_else(PoisonError::into_inner)
}
