use std::fmt;
use std::marker::PhantomData;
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
/// attachment anything itself, so none can slow it. Dropped, the stream ends for every attachment.
pub struct StreamOwner<S: Stream>(Arc<Owned<S>>);

/// One reader of a stream, which the opener of `S` hands to whoever asked.
pub struct Attached<S>(Attachment, PhantomData<fn() -> S>);

/// How far one reader is told. At most [`UNACKNOWLEDGED_BYTES`] are on their way to it; past that it
/// waits, and keeps nothing but the one body it may be reading.
pub struct Attachment {
    owner: Arc<dyn Owner>,
    window: Mutex<Window>,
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

struct Owned<S: Stream> {
    told: Mutex<Told<S>>,
    /// Wakes every attachment: something was published, acknowledged or ended.
    changed: watch::Sender<()>,
}

struct Told<S: Stream> {
    /// Shared with a snapshot being written, so the lock is held for no longer than a pointer's copy.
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
    /// JSON is refused, and nothing changes.
    pub fn publish(&self, item: S::Item) -> Result<(), serde_json::Error> {
        let text = serde_json::to_string(&item)?;
        {
            let mut told = lock(&self.0.told);
            S::fold(Arc::make_mut(&mut told.present), item);
            told.log.push(text.into());
        }
        self.0.changed.send_replace(());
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
}

impl<S: Stream> Drop for StreamOwner<S> {
    fn drop(&mut self) {
        lock(&self.0.told).life = Life::Ended;
        self.0.changed.send_replace(());
    }
}

impl<S> From<Attached<S>> for Attachment {
    fn from(attached: Attached<S>) -> Self {
        attached.0
    }
}

/// What an attachment reads of its owner, whichever stream it is.
trait Owner: Send + Sync {
    fn after(&self, told: Position) -> After;
    fn newest(&self) -> Position;
    /// The present as JSON, and its place.
    fn snapshot(&self) -> Result<(Position, String), serde_json::Error>;
    fn changed(&self) -> &watch::Sender<()>;
}

impl<S: Stream> Owner for Owned<S> {
    fn after(&self, position: Position) -> After {
        let told = lock(&self.told);
        match told.life {
            Life::Running => told.log.after(position),
            Life::Ended => After::Ended,
        }
    }

    fn newest(&self) -> Position {
        lock(&self.told).log.newest()
    }

    fn snapshot(&self) -> Result<(Position, String), serde_json::Error> {
        let (at, present) = {
            let told = lock(&self.told);
            (told.log.newest(), Arc::clone(&told.present))
        };
        Ok((at, serde_json::to_string(&*present)?))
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
    /// to send whole. `None` once the owner has ended the stream. One caller at a time.
    pub async fn next(&self) -> Result<Option<String>, serde_json::Error> {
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
    /// when it is no longer held, and the reader attaches again.
    pub fn part(&self, position: Position, from: usize) -> Option<Vec<u8>> {
        let newest = self.owner.newest();
        lock(&self.window).part(position, from, newest)
    }

    fn due(&self) -> Result<Due, serde_json::Error> {
        let mut window = lock(&self.window);
        let told = window.told();
        let after = self.owner.after(told.unwrap_or_default());
        if matches!(after, After::Ended) {
            return Ok(Due::End);
        }
        if let Some(read) = window.last_read()
            && matches!(self.owner.after(read), After::NotKept)
        {
            window.let_go();
        }
        let frame = match (told, after) {
            (Some(_), After::Nothing) => None,
            (Some(told), After::Item(body)) => window.item(told.next(), body),
            _ if window.has_room_for_a_snapshot() => {
                let (at, body) = self.owner.snapshot()?;
                Some(window.snapshot(at, body.into()))
            }
            _ => None,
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
