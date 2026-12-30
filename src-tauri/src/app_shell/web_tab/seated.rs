//! macOS: each page is a view of `wry` in a [`Seat`] over Atlas's own page. It is built without an IPC handler
//! and without a scheme of its own, refuses what a page could take, and keeps its data in memory alone.

use std::cell::{Cell, OnceCell, RefCell};
use std::rc::{Rc, Weak};
use std::sync::Arc;

use tauri::{Manager as _, WebviewWindow};
use tokio::sync::oneshot;
use web_address::{
    KeyboardTurn, PageState, PageTrouble, StandingAddress, WebAddress, may_go, to_show,
};
use wry::{
    BackgroundThrottlingPolicy, PermissionResponse, WebView, WebViewBuilder,
    WebViewBuilderExtDarwin as _,
};

use super::{HearsPages, OpenedPage, PageHole, PagePlace, PageStep, coded};
use crate::app_shell::system_calls::macos::web_seat::{News, Rounded, Seat, SeatedPage, Within};
use crate::app_shell::webview_verify::stays_out_of_sight;

thread_local! {
    /// WebKit lives on the main thread, and so do the pages.
    static PAGES: RefCell<Vec<Held>> = const { RefCell::new(Vec::new()) };
    static LAST: Cell<u32> = const { Cell::new(0) };
}

struct Held {
    window: String,
    page: Rc<Page>,
}

struct Page {
    seated: OnceCell<SeatedPage>,
    number: u32,
    hears: Arc<dyn Fn(u32, Option<PageState>) + Send + Sync>,
    told: RefCell<Option<PageState>>,
    /// What was asked for last, or the address that did not come.
    asked: RefCell<String>,
    standing: RefCell<StandingAddress>,
    keyboard: RefCell<KeyboardTurn>,
    trouble: Cell<Option<PageTrouble>>,
    refused_download: RefCell<Option<String>>,
}

pub(super) fn open(
    window: &WebviewWindow,
    address: &WebAddress,
    place: &PagePlace,
) -> Result<OpenedPage, String> {
    let not_opened = || coded("web-tab-not-opened", "");
    let seat = Seat::over(window, place.whole()).ok_or_else(not_opened)?;
    let number = LAST.get().wrapping_add(1);
    LAST.set(number);
    let page = Rc::new(Page {
        seated: OnceCell::new(),
        number,
        hears: Arc::clone(&window.state::<HearsPages>().0),
        told: RefCell::default(),
        asked: RefCell::default(),
        standing: RefCell::default(),
        keyboard: RefCell::default(),
        trouble: Cell::new(None),
        refused_download: RefCell::default(),
    });
    let view = match view_in(&seat, &page) {
        Ok(view) => view,
        Err(error) => {
            log::warn!("web tab: no page was made: {error}");
            seat.removeFromSuperview();
            return Err(not_opened());
        }
    };
    let listens = Rc::downgrade(&page);
    let seated = SeatedPage::sit(view, seat, stays_out_of_sight(), move |news| {
        if let Some(page) = listens.upgrade() {
            page.hears(news);
        }
    });
    let _ = page.seated.set(seated.ok_or_else(not_opened)?);
    if let Some(seated) = page.seated.get() {
        seated.goes_out();
    }
    // Only now: what `SeatedPage::sit` takes from a page holds from its first load on.
    page.load(address.to_string());
    PAGES.with_borrow_mut(|pages| {
        pages.push(Held {
            window: window.label().to_owned(),
            page,
        });
    });
    Ok(OpenedPage { page: Some(number) })
}

/// Every handler that refuses is set: without one, `wry` grants the camera, saves downloads and leaves the web.
/// What `wry` cannot refuse, [`SeatedPage::sit`] does.
fn view_in(seat: &Seat, page: &Rc<Page>) -> wry::Result<WebView> {
    let of = |act: fn(&Page, String)| {
        let page: Weak<Page> = Rc::downgrade(page);
        move |url: String| {
            if let Some(page) = page.upgrade() {
                act(&page, url);
            }
        }
    };
    let wants_to_save = of(|page, url| {
        page.refused_download.replace(Some(url));
        page.tell();
    });
    let ended = of(|page, _| page.fails(None, PageTrouble::Stopped));
    WebViewBuilder::new()
        .with_incognito(true)
        // Focused, `wry` would bring the whole app to the front.
        .with_focused(false)
        .with_devtools(false)
        .with_back_forward_navigation_gestures(true)
        // A page behind another tab is out of the window, where WebKit would stop it.
        .with_background_throttling(BackgroundThrottlingPolicy::Disabled)
        .with_navigation_handler(|url| may_go(&url))
        .with_permission_handler(|_| PermissionResponse::Deny)
        .with_download_started_handler(move |url, _| {
            wants_to_save(url);
            false
        })
        .with_on_web_content_process_terminate_handler(move || ended(String::new()))
        .build_as_child(&Within(seat))
}

pub(super) fn go(window: &WebviewWindow, number: u32, address: &WebAddress) -> Result<(), String> {
    page_of(window, number)?.load(address.to_string());
    Ok(())
}

pub(super) fn step(window: &WebviewWindow, number: u32, step: PageStep) -> Result<(), String> {
    page_of(window, number)?.steps(step);
    Ok(())
}

pub(super) fn place(
    window: &WebviewWindow,
    number: u32,
    place: Option<PagePlace>,
) -> Result<(), String> {
    let page = page_of(window, number)?;
    let Some(seated) = page.seated.get() else {
        return Ok(());
    };
    let Some(place) = place else {
        page.keyboard.borrow_mut().hides();
        seated.goes_out();
        return Ok(());
    };
    let whole = place.whole();
    let holes: Vec<Rounded> = place
        .holes
        .into_vec()
        .iter()
        .map(PageHole::rounded)
        .collect();
    seated.comes_in(whole, &holes);
    let is_its_turn = page.keyboard.borrow_mut().shows();
    page.takes_keyboard(is_its_turn);
    Ok(())
}

pub(super) fn focus(window: &WebviewWindow, number: u32) -> Result<(), String> {
    let page = page_of(window, number)?;
    let is_its_turn = page.keyboard.borrow_mut().asks();
    page.takes_keyboard(is_its_turn);
    Ok(())
}

pub(super) fn picture(
    window: &WebviewWindow,
    number: u32,
    tells: oneshot::Sender<Option<Vec<u8>>>,
) {
    let page = page_of(window, number).ok();
    if let Some(seated) = page.as_ref().and_then(|page| page.seated.get()) {
        seated.picture(move |drawn| {
            let _ = tells.send(drawn);
        });
    }
}

pub(super) fn close(window: &WebviewWindow, number: u32) {
    ends(|held| held.window == window.label() && held.page.number == number);
}

/// The numbers of those it ended.
pub(super) fn close_all(window: &str) -> Vec<u32> {
    ends(|held| held.window == window)
}

fn ends(goes: impl Fn(&Held) -> bool) -> Vec<u32> {
    let gone: Vec<Held> =
        PAGES.with_borrow_mut(|pages| pages.extract_if(.., |held| goes(held)).collect());
    let numbers = gone.iter().map(|held| held.page.number).collect();
    // Outside the borrow: a view that goes may still tell of a change.
    drop(gone);
    numbers
}

fn page_of(window: &WebviewWindow, number: u32) -> Result<Rc<Page>, String> {
    PAGES.with_borrow(|pages| {
        pages
            .iter()
            .find(|held| held.window == window.label() && held.page.number == number)
            .map(|held| Rc::clone(&held.page))
            .ok_or_else(|| coded("web-tab-gone", ""))
    })
}

impl Page {
    fn hears(&self, news: News) {
        match news {
            News::Changed => self.tell(),
            News::Begins => self.standing.borrow_mut().begins(),
            News::Comes => {
                if let Some(seated) = self.seated.get() {
                    let named = seated.reading().address;
                    self.standing.borrow_mut().comes(&named);
                }
                self.trouble.set(None);
                self.refused_download.take();
                self.tell();
            }
            News::WantsWindow(url) => {
                if may_go(&url) {
                    self.load(url);
                }
            }
            News::DidNotLoad { address, code } => self.fails(address, trouble_of(code)),
        }
    }

    fn takes_keyboard(&self, is_its_turn: bool) {
        if let Some(seated) = self.seated.get().filter(|_| is_its_turn) {
            seated.focus();
        }
    }

    fn fails(&self, address: Option<String>, trouble: PageTrouble) {
        let stood = self.standing.borrow().read().map(str::to_owned);
        let address = address.or(stood).filter(|address| !address.is_empty());
        if let Some(address) = address {
            self.asked.replace(address);
        }
        self.trouble.set(Some(trouble));
        self.tell();
    }

    fn load(&self, url: String) {
        self.trouble.set(None);
        self.refused_download.take();
        self.standing.borrow_mut().asks();
        if let Some(seated) = self.seated.get() {
            // It answers no failure: what does not come is told by the watch.
            let _ = seated.view().load_url(&url);
        }
        self.asked.replace(url);
        self.tell();
    }

    fn steps(&self, step: PageStep) {
        let Some(seated) = self.seated.get() else {
            return;
        };
        let trouble = self.trouble.take();
        let has_a_page = self.standing.borrow().read().is_some();
        if step != PageStep::Stop {
            self.standing.borrow_mut().asks();
        }
        match step {
            PageStep::Stop => seated.stop_loading(),
            PageStep::Reload if trouble.is_some() || !has_a_page => {
                let asked = self.asked.borrow().clone();
                self.load(asked);
            }
            PageStep::Reload => {
                let _ = seated.view().reload();
            }
            // The page before the one that did not come still stands behind it.
            PageStep::Back if is_behind(trouble, has_a_page) => {}
            PageStep::Back => {
                let _ = seated.view().go_back();
            }
            PageStep::Forward => {
                let _ = seated.view().go_forward();
            }
        }
        self.tell();
    }

    fn tell(&self) {
        let Some(seated) = self.seated.get() else {
            return;
        };
        let now = seated.reading();
        let trouble = self.trouble.get();
        let mut standing = self.standing.borrow_mut();
        if !now.is_loading {
            standing.rests(&now.address);
        }
        let stands = standing.read();
        let is_behind = is_behind(trouble, stands.is_some());
        let address = match stands {
            Some(address) if trouble.is_none() => to_show(address),
            _ => to_show(&self.asked.borrow()),
        };
        drop(standing);
        let state = PageState {
            address,
            title: if trouble.is_some() {
                String::new()
            } else {
                now.title
            },
            can_go_back: now.can_go_back || is_behind,
            can_go_forward: now.can_go_forward,
            is_loading: now.is_loading && trouble.is_none(),
            has_keyboard: seated.seat().has_focus(),
            trouble,
            refused_download: self.refused_download.borrow().as_deref().map(to_show),
        };
        if self.told.borrow().as_ref() != Some(&state) {
            (self.hears)(self.number, Some(state.clone()));
            self.told.replace(Some(state));
        }
    }
}

/// Whether a page stands behind the one that did not come. One whose program ended is gone itself.
fn is_behind(trouble: Option<PageTrouble>, has_a_page: bool) -> bool {
    has_a_page && trouble.is_some_and(|trouble| trouble != PageTrouble::Stopped)
}

/// By the numbers of `NSURLErrorDomain`.
fn trouble_of(code: isize) -> PageTrouble {
    match code {
        -1009 => PageTrouble::Offline,
        -1206..=-1200 | -1022 => PageTrouble::NotSecure,
        _ => PageTrouble::NoAnswer,
    }
}

impl PagePlace {
    fn whole(&self) -> Rounded {
        Rounded {
            x: self.x.into(),
            y: self.y.into(),
            width: self.width.into(),
            height: self.height.into(),
            radius: self.radius.into(),
        }
    }
}

impl PageHole {
    fn rounded(&self) -> Rounded {
        Rounded {
            x: self.x.into(),
            y: self.y.into(),
            width: self.width.into(),
            height: self.height.into(),
            radius: self.radius.into(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{PageTrouble, is_behind, trouble_of};

    #[test]
    fn the_system_s_numbers_say_why_a_page_did_not_come() {
        assert_eq!(trouble_of(-1009), PageTrouble::Offline);
        assert_eq!(trouble_of(-1202), PageTrouble::NotSecure);
        assert_eq!(trouble_of(-1004), PageTrouble::NoAnswer);
        assert_eq!(trouble_of(-1003), PageTrouble::NoAnswer);
    }

    #[test]
    fn back_from_a_page_that_did_not_come_is_the_page_before_it() {
        assert!(is_behind(Some(PageTrouble::NoAnswer), true));
        assert!(!is_behind(Some(PageTrouble::NoAnswer), false));
        assert!(!is_behind(Some(PageTrouble::Stopped), true));
        assert!(!is_behind(None, true));
    }
}
