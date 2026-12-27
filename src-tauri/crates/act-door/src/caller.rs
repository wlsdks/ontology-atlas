use std::fmt;
use std::sync::atomic::{AtomicBool, Ordering};

use uuid::Uuid;

use crate::OfferId;

/// Names one ask in its reply and in every log line it causes. A press goes by the id of its offer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct RequestId(Uuid);

impl fmt::Display for RequestId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(formatter)
    }
}

impl From<OfferId> for RequestId {
    fn from(offer: OfferId) -> Self {
        Self(offer.uuid())
    }
}

/// Who asks, for one ask, as the transport that took the call knows it. Only a mint makes one, so a
/// request can never name its own caller.
#[derive(Debug)]
pub struct Caller {
    pub(crate) kind: CallerKind,
    request: RequestId,
}

impl Caller {
    pub fn request(&self) -> RequestId {
        self.request
    }
}

#[derive(Debug, Clone, Copy)]
pub(crate) enum CallerKind {
    Person,
}

impl Caller {
    fn person() -> Self {
        Self {
            kind: CallerKind::Person,
            request: RequestId(Uuid::new_v4()),
        }
    }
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
        Caller::person()
    }
}

/// Makes the callers of the menu bar panel, whose buttons the app draws itself with no page. The
/// process has one, as of the page's.
#[derive(Debug)]
pub struct PanelMint {
    _taken_once: (),
}

static PANEL_MINT_TAKEN: AtomicBool = AtomicBool::new(false);

impl PanelMint {
    pub fn take() -> Option<Self> {
        (!PANEL_MINT_TAKEN.swap(true, Ordering::SeqCst)).then_some(Self { _taken_once: () })
    }

    pub fn caller(&self) -> Caller {
        Caller::person()
    }
}
