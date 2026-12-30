use atlas_contract::wire;

/// What the page of a browser tab says of itself.
#[wire(output)]
#[derive(Clone, PartialEq, Eq)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each says one thing of the page on its own, and the bar over it reads them by these names"
)]
pub struct PageState {
    /// While a page did not come, the address that was asked for.
    pub address: String,
    pub title: String,
    pub can_go_back: bool,
    pub can_go_forward: bool,
    pub is_loading: bool,
    /// What the person types goes to the page.
    pub has_keyboard: bool,
    pub trouble: Option<PageTrouble>,
    /// The address of a file the page wanted to save, which a tab never does.
    pub refused_download: Option<String>,
}

#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PageTrouble {
    Offline,
    NoAnswer,
    NotSecure,
    /// The program that drew it ended.
    Stopped,
}
