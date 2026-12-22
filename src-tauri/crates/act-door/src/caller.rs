use std::sync::atomic::{AtomicBool, Ordering};

/// Who asks, as the transport that took the call knows it. Only a mint makes one, so a request can
/// never name its own caller.
#[derive(Debug)]
pub struct Caller {
    pub(crate) kind: CallerKind,
}

#[derive(Debug, Clone, Copy)]
pub(crate) enum CallerKind {
    Person,
}

/// Makes the callers of the page transport. The process has one, for whoever takes it first.
#[derive(Debug)]
pub struct PageMint {
    _taken_once: (),
}

static PAGE_MINT_TAKEN: AtomicBool = AtomicBool::new(false);

impl PageMint {
    pub fn take() -> Option<Self> {
        (!PAGE_MINT_TAKEN.swap(true, Ordering::SeqCst)).then_some(Self { _taken_once: () })
    }

    pub fn caller(&self) -> Caller {
        Caller {
            kind: CallerKind::Person,
        }
    }
}
