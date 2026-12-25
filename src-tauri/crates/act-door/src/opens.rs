use actor_kit::Attached;
use atlas_contract::Stream;

/// What the domain of a stream writes: it finds the owner of what is asked, in memory, and attaches.
pub trait Opens<S: Stream> {
    fn open(&self, input: S::Input) -> Result<Attached<S>, S::Failure>;
}
