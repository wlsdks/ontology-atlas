use atlas_contract::Stream as _;
use web_address::PageState;

use super::{WebPages, WebPagesItem, WebPagesSnapshot};

fn titled(title: &str) -> PageState {
    PageState {
        address: "http://localhost:3000/".to_owned(),
        title: title.to_owned(),
        can_go_back: false,
        can_go_forward: false,
        is_loading: false,
        has_keyboard: false,
        trouble: None,
        refused_download: None,
    }
}

fn titles(present: &WebPagesSnapshot) -> Vec<(u32, &str)> {
    let pages = present.pages.iter();
    pages
        .map(|one| (one.page, one.state.title.as_str()))
        .collect()
}

#[test]
fn a_page_says_itself_anew_in_its_place_and_is_gone_once_closed() {
    let mut present = WebPagesSnapshot::default();
    for (page, state) in [
        (1, Some(titled("Shop"))),
        (2, Some(titled("Docs"))),
        (1, Some(titled("Cart"))),
    ] {
        WebPages::fold(&mut present, WebPagesItem::of(page, state));
    }
    assert_eq!(titles(&present), [(1, "Cart"), (2, "Docs")]);
    WebPages::fold(&mut present, WebPagesItem::of(1, None));
    assert_eq!(titles(&present), [(2, "Docs")]);
}
