use std::convert::Infallible;

use act_door::{Attached, Opens};
use atlas_contract::{Operation, Stream, wire};
use web_address::PageState;

use crate::compositions::web_pages::reads::Reads;

pub(crate) struct WebPages;

#[wire(input)]
pub(crate) struct WebPagesInput {}

#[wire(output)]
#[derive(Clone, Default)]
pub(crate) struct WebPagesSnapshot {
    pages: Vec<StandingPage>,
}

#[wire(output)]
#[derive(Clone)]
pub(crate) struct StandingPage {
    page: u32,
    state: PageState,
}

#[wire(output)]
pub(crate) enum WebPagesItem {
    Says { standing: StandingPage },
    Closed { page: u32 },
}

impl WebPagesItem {
    /// `None` once the page is closed.
    pub(crate) fn of(page: u32, state: Option<PageState>) -> Self {
        match state {
            Some(state) => Self::Says {
                standing: StandingPage { page, state },
            },
            None => Self::Closed { page },
        }
    }
}

impl Operation for WebPages {
    const NAME: &'static str = "web_pages";
    const SUMMARY: &'static str = "What the page of each browser tab says of itself: its address, its title and how it loads.";
}

impl Stream for WebPages {
    const NEVER_WAITS: &'static str = "it attaches to the one list in memory";
    type Input = WebPagesInput;
    type Snapshot = WebPagesSnapshot;
    type Item = WebPagesItem;
    type Failure = Infallible;

    fn fold(present: &mut WebPagesSnapshot, item: WebPagesItem) {
        match item {
            WebPagesItem::Says { standing } => {
                let mut known = present.pages.iter_mut();
                match known.find(|one| one.page == standing.page) {
                    Some(known) => *known = standing,
                    None => present.pages.push(standing),
                }
            }
            WebPagesItem::Closed { page } => present.pages.retain(|one| one.page != page),
        }
    }
}

impl Opens<WebPages> for Reads {
    fn open(&self, _: WebPagesInput) -> Result<Attached<WebPages>, Infallible> {
        Ok(self.attach())
    }
}

#[cfg(test)]
#[path = "web_pages_tests.rs"]
mod tests;
