use std::sync::Arc;

use act_door::{Attached, StreamOwner};
use web_address::PageState;

use super::operations::{WebPages, WebPagesItem, WebPagesSnapshot};

/// The pages of the browser tabs, as each last said how it stands.
#[derive(Clone)]
pub(crate) struct Reads(Arc<StreamOwner<WebPages>>);

impl Default for Reads {
    fn default() -> Self {
        Self(Arc::new(StreamOwner::new(WebPagesSnapshot::default())))
    }
}

impl Reads {
    /// `None` once the page is closed.
    pub(crate) fn tell(&self, page: u32, state: Option<PageState>) {
        if self.0.publish(WebPagesItem::of(page, state)).is_err() {
            log::warn!("web tab: what a page says of itself was not told");
        }
    }

    pub(super) fn attach(&self) -> Attached<WebPages> {
        self.0.attach()
    }
}
