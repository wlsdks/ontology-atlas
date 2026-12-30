//! The view the page of a browser tab stands in, above Atlas's own page. It answers for what a bare
//! `WKWebView` gets wrong: where Atlas's menus lie over it, the ⌘ keys that are Atlas's, and its size while
//! the window is resized. What WebKit tells of the page is asked here too; `wry` does not pass it on.

use std::cell::{Cell, RefCell};
use std::ffi::c_void;
use std::ptr::NonNull;

use block2::{Block, RcBlock};
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Bool, NSObject, Sel};
use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send, sel};
use objc2_app_kit::{
    NSApplication, NSAutoresizingMaskOptions, NSEvent, NSEventModifierFlags, NSEventType,
    NSResponder, NSView, NSWindow,
};
use objc2_core_graphics::CGMutablePath;
use objc2_foundation::{
    NSDictionary, NSError, NSKeyValueObservingOptions, NSNumber,
    NSObjectNSKeyValueObserverRegistration as _, NSObjectProtocol as _, NSPoint, NSRect, NSSize,
    NSString, NSURL, ns_string,
};
use objc2_quartz_core::{CACornerMask, CAShapeLayer, kCAFillRuleEvenOdd};
use wry::raw_window_handle::{
    AppKitWindowHandle, HandleError, HasWindowHandle, RawWindowHandle, WindowHandle,
};
use wry::{WebView, WebViewExtMacOS as _};

/// How far the drawn part reaches past the seat's own edges, so that a window growing under the person's
/// hand shows the page there before Atlas's page has laid itself out.
const BEYOND: f64 = 10_000.0;
const TAB: u16 = 48;

/// A rectangle in points from the top left of its parent, with the radius of its corners.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct Rounded {
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
    pub(crate) radius: f64,
}

impl Rounded {
    fn rect(self) -> NSRect {
        let size = NSSize::new(self.width.max(0.0), self.height.max(0.0));
        NSRect::new(NSPoint::new(self.x, self.y), size)
    }
}

pub(crate) struct SeatActs {
    holes: RefCell<Vec<NSRect>>,
    /// Atlas gives the page the keyboard at this moment.
    is_giving: Cell<bool>,
    /// Atlas gave the page the keyboard, or a press in it did.
    is_given: Cell<bool>,
    /// When the press was that gave it last: one press gives it once.
    pressed_at: Cell<f64>,
}

define_class!(
    // SAFETY: NSView asks nothing of a subclass beyond the main thread, and nothing is done on drop.
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "AtlasWebSeat"]
    #[ivars = SeatActs]
    pub(crate) struct Seat;

    impl Seat {
        #[unsafe(method(isFlipped))]
        fn is_flipped(&self) -> bool {
            true
        }

        /// Through a hole a press reaches Atlas's own page, whose menu is drawn there.
        #[unsafe(method_id(hitTest:))]
        fn hit_test(&self, point: NSPoint) -> Option<Retained<NSView>> {
            if self.is_hole(point) {
                None
            } else {
                // SAFETY: the superclass's own method, with the point it was called with.
                unsafe { msg_send![super(self), hitTest: point] }
            }
        }

        /// AppKit asks every view before the menu bar. While the page has the keyboard, a key that is
        /// Atlas's goes to Atlas's page with the focus, so each shortcut keeps its one owner there.
        #[unsafe(method(performKeyEquivalent:))]
        fn key_equivalent(&self, event: &NSEvent) -> bool {
            if self.has_focus() && !belongs_to_page(event) {
                self.give_back(event)
            } else {
                // SAFETY: the superclass's own method, with the event it was called with.
                unsafe { msg_send![super(self), performKeyEquivalent: event] }
            }
        }
    }
);

/// Copy, cut, paste, select all, undo and redo are the page's, and so is every key without ⌘ but
/// Ctrl+Tab, which walks the tabs of Work.
fn belongs_to_page(event: &NSEvent) -> bool {
    let flags = event.modifierFlags();
    if flags.contains(NSEventModifierFlags::Control) && event.keyCode() == TAB {
        return false;
    }
    if !flags.contains(NSEventModifierFlags::Command) {
        return true;
    }
    let key = event.charactersIgnoringModifiers();
    let key = key.map(|key| key.to_string().to_lowercase());
    matches!(key.as_deref(), Some("c" | "x" | "v" | "a" | "z"))
}

fn holds(rect: &NSRect, at: NSPoint) -> bool {
    at.x >= rect.origin.x
        && at.y >= rect.origin.y
        && at.x < rect.origin.x + rect.size.width
        && at.y < rect.origin.y + rect.size.height
}

impl Seat {
    /// A seat in `window`, above Atlas's own page. It follows the window's right and bottom edges by itself.
    pub(crate) fn over(window: &tauri::WebviewWindow, place: Rounded) -> Option<Retained<Self>> {
        let mtm = MainThreadMarker::new()?;
        let window = window.ns_window().ok().filter(|window| !window.is_null())?;
        // SAFETY: Tauri answers its live NSWindow, this is the main thread, and the reference ends here.
        let content = unsafe { &*window.cast::<NSWindow>() }.contentView()?;
        let this = Self::alloc(mtm).set_ivars(SeatActs {
            holes: RefCell::default(),
            is_giving: Cell::new(false),
            is_given: Cell::new(false),
            pressed_at: Cell::new(0.0),
        });
        // SAFETY: the designated initialiser of NSView, on a fresh allocation.
        let this: Retained<Self> = unsafe { msg_send![super(this), initWithFrame: place.rect()] };
        this.setAutoresizingMask(follows_its_parent());
        this.setWantsLayer(true);
        content.addSubview(&this);
        this.place(place);
        Some(this)
    }

    fn is_hole(&self, point: NSPoint) -> bool {
        // SAFETY: the superview is only read, and retained while it is.
        let parent = unsafe { self.superview() };
        let own = self.convertPoint_fromView(point, parent.as_deref());
        self.ivars()
            .holes
            .borrow()
            .iter()
            .any(|hole| holds(hole, own))
    }

    fn give_back(&self, event: &NSEvent) -> bool {
        let Some(atlas) = self.focus_atlas() else {
            return false;
        };
        // WebKit takes a ⌘ key as an equivalent, and Ctrl+Tab only as a key pressed.
        if !atlas.performKeyEquivalent(event) {
            atlas.keyDown(event);
        }
        true
    }

    /// Hands the keyboard to Atlas's own page.
    pub(crate) fn focus_atlas(&self) -> Option<Retained<NSView>> {
        let atlas = self.atlas_view()?;
        self.window()?.makeFirstResponder(Some(&atlas));
        Some(atlas)
    }

    /// The first view beside the seats: the one that holds Atlas's own page.
    fn atlas_view(&self) -> Option<Retained<NSView>> {
        // SAFETY: the superview is only read, and retained while it is.
        let parent = unsafe { self.superview() }?;
        let views = parent.subviews();
        views
            .iter()
            .find(|view| view.downcast_ref::<Self>().is_none())
    }

    pub(crate) fn has_focus(&self) -> bool {
        let responder: Option<Retained<NSResponder>> =
            self.window().and_then(|window| window.firstResponder());
        responder
            .and_then(|responder| responder.downcast::<NSView>().ok())
            .is_some_and(|view| view.isDescendantOf(self))
    }

    /// Whoever has the keyboard changed. WebKit makes a page's view the first responder as soon as a script
    /// in it focuses something, so a page that was given nothing hands it back before another key is read.
    fn guards_the_keyboard(&self) {
        if self.ivars().is_giving.get() {
            return;
        }
        if !self.has_focus() {
            // A press that gave it, or came while it was given, is spent: held down, it gives nothing again.
            if self.ivars().is_given.replace(false) {
                self.was_pressed();
            }
        } else if !self.ivars().is_given.get() {
            let is_given = self.was_pressed();
            self.ivars().is_given.set(is_given);
            if !is_given {
                self.focus_atlas();
            }
        }
        self.keeps_scripts_from_it(!self.ivars().is_given.get());
    }

    /// Whether WebKit leaves out what a script's `focus()` does to the window. To take the keyboard and get it
    /// back at once would already end a syllable that is being written in Atlas. A press goes through AppKit, and
    /// still gives it. Apple does not publish the name: where it is missing, the guard above stands alone.
    fn keeps_scripts_from_it(&self, is_kept: bool) {
        if let Some(page) = self.subviews().firstObject()
            && page.respondsToSelector(sel!(_setShouldSuppressFirstResponderChanges:))
        {
            // SAFETY: the page answers to the name, which takes one BOOL, on the main thread.
            unsafe {
                let _: () = msg_send![&*page, _setShouldSuppressFirstResponderChanges: is_kept];
            }
        }
    }

    /// Whether the window is at a press in the page now, one that has not given the keyboard before.
    fn was_pressed(&self) -> bool {
        let Some(event) = NSApplication::sharedApplication(self.mtm()).currentEvent() else {
            return false;
        };
        let is_press = matches!(
            event.r#type(),
            NSEventType::LeftMouseDown | NSEventType::RightMouseDown | NSEventType::OtherMouseDown
        );
        let is_here = self
            .window()
            .is_some_and(|window| window.windowNumber() == event.windowNumber());
        if !is_press || !is_here || event.timestamp() <= self.ivars().pressed_at.get() {
            return false;
        }
        let at = self.convertPoint_fromView(event.locationInWindow(), None);
        let is_in_the_page = holds(&self.bounds(), at)
            && !self
                .ivars()
                .holes
                .borrow()
                .iter()
                .any(|hole| holds(hole, at));
        if is_in_the_page {
            self.ivars().pressed_at.set(event.timestamp());
        }
        is_in_the_page
    }

    /// Puts the seat at `place` of the window. Its two lower corners are round, as the area it fills is.
    fn place(&self, place: Rounded) {
        // SAFETY: the superview is only read, and retained while it is.
        let Some(parent) = (unsafe { self.superview() }) else {
            return;
        };
        let mut rect = place.rect();
        if !parent.isFlipped() {
            rect.origin.y = parent.bounds().size.height - place.y - rect.size.height;
        }
        self.setFrame(rect);
        if let Some(layer) = self.layer() {
            layer.setCornerRadius(place.radius);
            layer.setMaskedCorners(
                CACornerMask::LayerMinXMaxYCorner | CACornerMask::LayerMaxXMaxYCorner,
            );
            layer.setMasksToBounds(true);
        }
    }

    /// Cuts `holes` out of what is drawn and pressed, each counted from the seat's top left.
    fn cut(&self, holes: &[Rounded]) {
        let Some(layer) = self.layer() else {
            return;
        };
        let whole = Rounded {
            x: -BEYOND,
            y: -BEYOND,
            width: BEYOND * 2.0,
            height: BEYOND * 2.0,
            radius: 0.0,
        };
        let path = CGMutablePath::new();
        // SAFETY: the path is alive, a null transform means none, and a radius is held to half its side as
        // Core Graphics asks. The layer keeps its mask alive.
        unsafe {
            CGMutablePath::add_rect(Some(&path), std::ptr::null(), whole.rect());
            for hole in holes
                .iter()
                .filter(|hole| hole.width > 0.0 && hole.height > 0.0)
            {
                let radius = hole
                    .radius
                    .max(0.0)
                    .min(hole.width / 2.0)
                    .min(hole.height / 2.0);
                CGMutablePath::add_rounded_rect(
                    Some(&path),
                    std::ptr::null(),
                    hole.rect(),
                    radius,
                    radius,
                );
            }
            if holes.is_empty() {
                layer.setMask(None);
            } else {
                let mask = CAShapeLayer::new();
                mask.setFillRule(kCAFillRuleEvenOdd);
                mask.setPath(Some(&path));
                layer.setMask(Some(&mask));
            }
        }
        *self.ivars().holes.borrow_mut() = holes.iter().map(|hole| hole.rect()).collect();
    }
}

fn follows_its_parent() -> NSAutoresizingMaskOptions {
    NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable
}

/// The seat as the window `wry` builds a page into.
pub(crate) struct Within<'a>(pub(crate) &'a Seat);

impl HasWindowHandle for Within<'_> {
    fn window_handle(&self) -> Result<WindowHandle<'_>, HandleError> {
        let view = NonNull::from(self.0).cast::<c_void>();
        // SAFETY: the seat outlives this borrow, and `Seat::over` answers only one that stands in a window.
        Ok(unsafe {
            WindowHandle::borrow_raw(RawWindowHandle::AppKit(AppKitWindowHandle::new(view)))
        })
    }
}

/// What WebKit tells of a page.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum News {
    /// Its address, its title, its way back or forward, whether it loads, or whether it has the keyboard.
    Changed,
    /// It never came: the address, where WebKit names it, and the system's number for why.
    DidNotLoad {
        address: Option<String>,
        code: isize,
    },
    /// The load of a page began. WebKit forgets what it was asked for before.
    Begins,
    /// A page took the place of the one before.
    Comes,
    /// It asks for a window of its own, at this address.
    WantsWindow(String),
}

pub(crate) struct WatchActs {
    seat: Retained<Seat>,
    tells: Box<dyn Fn(News)>,
    /// The delegates `wry` gave the page, which refuse what a page may not do. They are asked as before.
    refuses: Retained<NSObject>,
    shows: Retained<NSObject>,
}

/// `WKNavigationActionPolicyAllow`.
const GOES: isize = 1;
/// WebKit's `_WKNavigationActionPolicyAllowWithoutTryingAppLink`. After a plain `Allow` it first asks the system
/// for an app that opens such links, and a page could send the person out of Atlas. No public answer keeps a
/// load here, and one that WebKit did not know would go nowhere.
const GOES_WITHIN_THE_TAB: isize = 3;

define_class!(
    // SAFETY: NSObject asks nothing of a subclass, and nothing is done on drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "AtlasWebWatch"]
    #[ivars = WatchActs]
    struct Watch;

    impl Watch {
        #[unsafe(method(observeValueForKeyPath:ofObject:change:context:))]
        fn observed(
            &self,
            key: Option<&NSString>,
            _of: Option<&AnyObject>,
            _change: Option<&AnyObject>,
            _context: *mut c_void,
        ) {
            let acts = self.ivars();
            if key.is_some_and(|key| key.to_string() == RESPONDER) {
                acts.seat.guards_the_keyboard();
            }
            (acts.tells)(News::Changed);
        }

        #[unsafe(method(webView:didFailProvisionalNavigation:withError:))]
        fn did_not_load(&self, _view: &AnyObject, _load: Option<&AnyObject>, error: &NSError) {
            if gave_way(&error.domain().to_string(), error.code()) {
                return;
            }
            let info = error.userInfo();
            let address = info.objectForKey(ns_string!("NSErrorFailingURLKey"));
            let address = address.and_then(|address| address.downcast::<NSURL>().ok());
            let address = address.and_then(|address| address.absoluteString());
            (self.ivars().tells)(News::DidNotLoad {
                address: address.map(|address| address.to_string()),
                code: error.code(),
            });
        }

        #[unsafe(method(webView:didStartProvisionalNavigation:))]
        fn begins(&self, _view: &AnyObject, _load: Option<&AnyObject>) {
            (self.ivars().tells)(News::Begins);
        }

        #[unsafe(method(webView:didCommitNavigation:))]
        fn comes(&self, view: &AnyObject, load: Option<&AnyObject>) {
            // SAFETY: the same message, with what it was called with.
            unsafe {
                let _: () =
                    msg_send![&*self.ivars().refuses, webView: view, didCommitNavigation: load];
            }
            (self.ivars().tells)(News::Comes);
        }

        #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
        fn decides(&self, view: &AnyObject, action: &AnyObject, answers: &Block<dyn Fn(isize)>) {
            let answers = answers.copy();
            let within = RcBlock::new(move |answer: isize| {
                answers.call((if answer == GOES { GOES_WITHIN_THE_TAB } else { answer },));
            });
            // SAFETY: the same message, with a block of the same kind, which `wry` calls once.
            unsafe {
                let _: () = msg_send![
                    &*self.ivars().refuses,
                    webView: view,
                    decidePolicyForNavigationAction: action,
                    decisionHandler: &*within
                ];
            }
        }

        /// No file panel for a page behind another tab: the person is somewhere else by then.
        #[unsafe(method(webView:runOpenPanelWithParameters:initiatedByFrame:completionHandler:))]
        fn wants_a_file(
            &self,
            view: &AnyObject,
            asks: &AnyObject,
            frame: &AnyObject,
            answers: &Block<dyn Fn(*const AnyObject)>,
        ) {
            if self.ivars().seat.window().is_none() {
                answers.call((std::ptr::null(),));
            } else {
                // SAFETY: the same message, with what it was called with.
                unsafe {
                    let _: () = msg_send![
                        &*self.ivars().shows,
                        webView: view,
                        runOpenPanelWithParameters: asks,
                        initiatedByFrame: frame,
                        completionHandler: answers
                    ];
                }
            }
        }

        /// Never the mouse. WebKit refuses as well where no delegate answers this, which nothing public says.
        #[unsafe(method(_webViewDidRequestPointerLock:completionHandler:))]
        fn wants_the_mouse(&self, _view: &AnyObject, answers: &Block<dyn Fn(Bool)>) {
            answers.call((Bool::NO,));
        }

        /// Never a window. Asked instead, `wry` would end the program while Atlas's window is on no screen.
        #[unsafe(method_id(webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:))]
        fn wants_window(
            &self,
            _view: &AnyObject,
            _set_up: &AnyObject,
            action: &AnyObject,
            _features: &AnyObject,
        ) -> Option<Retained<AnyObject>> {
            // SAFETY: plain properties of the live action, each answered in its own type.
            let address = unsafe {
                let request: Option<Retained<AnyObject>> = msg_send![action, request];
                let url: Option<Retained<NSURL>> =
                    request.and_then(|request| msg_send![&*request, URL]);
                url.and_then(|url| url.absoluteString())
            };
            if let Some(address) = address {
                (self.ivars().tells)(News::WantsWindow(address.to_string()));
            }
            None
        }

        #[unsafe(method(respondsToSelector:))]
        fn responds_to(&self, asked: Sel) -> bool {
            // SAFETY: both ask an object whether it has a method, and send nothing else.
            unsafe {
                let here: bool = msg_send![super(self), respondsToSelector: asked];
                here || msg_send![&*self.ivars().refuses, respondsToSelector: asked]
                    || msg_send![&*self.ivars().shows, respondsToSelector: asked]
            }
        }

        #[unsafe(method_id(forwardingTargetForSelector:))]
        fn forwards_to(&self, asked: Sel) -> Option<Retained<AnyObject>> {
            let WatchActs { refuses, shows, .. } = self.ivars();
            // SAFETY: asks an object whether it has a method, and sends nothing else.
            let is_of_the_load: bool = unsafe { msg_send![&**refuses, respondsToSelector: asked] };
            Some(if is_of_the_load { refuses } else { shows }.clone().into())
        }
    }
);

/// Another load took its place (`NSURLErrorCancelled`), or it was refused as a download or by its scheme
/// (`WebKitErrorFrameLoadInterruptedByPolicyChange`): neither is a page that did not come.
fn gave_way(domain: &str, code: isize) -> bool {
    code == -999 || (domain == "WebKitErrorDomain" && code == 102)
}

/// Of the window: who has the keyboard.
const RESPONDER: &str = "firstResponder";
const WATCHED: [&str; 5] = ["URL", "title", "loading", "canGoBack", "canGoForward"];

/// A page of `wry` in its seat, watched until it is dropped.
pub(crate) struct SeatedPage {
    view: WebView,
    watch: Retained<Watch>,
    seat: Retained<Seat>,
    window: Retained<NSWindow>,
}

/// What the page says of itself now.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Reading {
    /// Of the page asked for last, also while it has not come.
    pub(crate) address: String,
    pub(crate) title: String,
    pub(crate) can_go_back: bool,
    pub(crate) can_go_forward: bool,
    pub(crate) is_loading: bool,
}

impl SeatedPage {
    /// `None` when AppKit has no main thread here. `is_unseen` keeps WebKit drawing for a window nobody sees.
    pub(crate) fn sit(
        view: WebView,
        seat: Retained<Seat>,
        is_unseen: bool,
        tells: impl Fn(News) + 'static,
    ) -> Option<Self> {
        let mtm = MainThreadMarker::new()?;
        let window = seat.window()?;
        let page = page_of(&view);
        page.setFrame(seat.bounds());
        page.setAutoresizingMask(follows_its_parent());
        // SAFETY: the live WKWebView, on the main thread. It holds its delegates weakly, so the watch keeps
        // those it takes the place of, and `Drop` takes the watch off before any of them goes.
        let watch = unsafe {
            stays_in_its_place(&page);
            seat.keeps_scripts_from_it(true);
            let refuses: Option<Retained<NSObject>> = msg_send![&*page, navigationDelegate];
            let shows: Option<Retained<NSObject>> = msg_send![&*page, UIDelegate];
            let watch = Watch::alloc(mtm).set_ivars(WatchActs {
                seat: seat.clone(),
                tells: Box::new(tells),
                refuses: refuses?,
                shows: shows?,
            });
            let watch: Retained<Watch> = msg_send![super(watch), init];
            let _: () = msg_send![&*page, setNavigationDelegate: &*watch];
            let _: () = msg_send![&*page, setUIDelegate: &*watch];
            for key in WATCHED {
                page.addObserver_forKeyPath_options_context(
                    &watch,
                    &NSString::from_str(key),
                    NSKeyValueObservingOptions::empty(),
                    std::ptr::null_mut(),
                );
            }
            window.addObserver_forKeyPath_options_context(
                &watch,
                &NSString::from_str(RESPONDER),
                NSKeyValueObservingOptions::empty(),
                std::ptr::null_mut(),
            );
            if is_unseen {
                let _: () = msg_send![&*page, _setWindowOcclusionDetectionEnabled: false];
            }
            watch
        };
        Some(Self {
            view,
            watch,
            seat,
            window,
        })
    }

    pub(crate) fn seat(&self) -> &Seat {
        &self.seat
    }

    pub(crate) fn view(&self) -> &WebView {
        &self.view
    }

    pub(crate) fn reading(&self) -> Reading {
        let page = page_of(&self.view);
        // SAFETY: plain properties of the live WKWebView, on the main thread, each answered in its own type.
        unsafe {
            let url: Option<Retained<AnyObject>> = msg_send![&*page, URL];
            let address: Option<Retained<NSString>> =
                url.and_then(|url| msg_send![&*url, absoluteString]);
            let title: Option<Retained<NSString>> = msg_send![&*page, title];
            Reading {
                address: address.map_or_default(|text| text.to_string()),
                title: title.map_or_default(|text| text.to_string()),
                can_go_back: msg_send![&*page, canGoBack],
                can_go_forward: msg_send![&*page, canGoForward],
                is_loading: msg_send![&*page, isLoading],
            }
        }
    }

    pub(crate) fn stop_loading(&self) {
        // SAFETY: a method of the live WKWebView without arguments, on the main thread.
        unsafe { msg_send![&*page_of(&self.view), stopLoading] }
    }

    pub(crate) fn focus(&self) {
        let acts = self.seat.ivars();
        acts.is_giving.set(true);
        self.window.makeFirstResponder(Some(&page_of(&self.view)));
        acts.is_giving.set(false);
        acts.is_given.set(self.seat.has_focus());
        self.seat.keeps_scripts_from_it(!acts.is_given.get());
    }

    /// Stands the page in the window, over Atlas's own page and at `place`.
    pub(crate) fn comes_in(&self, place: Rounded, holes: &[Rounded]) {
        // SAFETY: the superview is only asked whether there is one.
        if unsafe { self.seat.superview() }.is_none()
            && let Some(content) = self.window.contentView()
        {
            content.addSubview(&self.seat);
        }
        self.seat.place(place);
        self.seat.cut(holes);
    }

    /// Takes the page out of the window. A view without a window can be nobody's first responder, whatever a
    /// script in it asks for; one that is only hidden can.
    pub(crate) fn goes_out(&self) {
        if self.seat.has_focus() {
            self.seat.focus_atlas();
        }
        self.seat.removeFromSuperview();
    }

    /// What the page shows now, as WebKit draws it, in JPEG; nothing where it draws none.
    pub(crate) fn picture(&self, done: impl FnOnce(Option<Vec<u8>>) + 'static) {
        let done = RefCell::new(Some(done));
        let drawn = RcBlock::new(move |image: *mut AnyObject, _error: *mut AnyObject| {
            if let Some(done) = done.borrow_mut().take() {
                done(jpeg_of(image));
            }
        });
        let as_it_is: *const AnyObject = std::ptr::null();
        // SAFETY: a null configuration is the whole view; WebKit copies the block and calls it once, on the
        // main thread.
        unsafe {
            let _: () = msg_send![&*page_of(&self.view), takeSnapshotWithConfiguration: as_it_is, completionHandler: &*drawn];
        }
    }
}

impl Drop for SeatedPage {
    fn drop(&mut self) {
        let page = page_of(&self.view);
        self.goes_out();
        // SAFETY: takes off exactly what `sit` put on, and gives the page back the delegate it had.
        unsafe {
            for key in WATCHED {
                page.removeObserver_forKeyPath(&self.watch, &NSString::from_str(key));
            }
            self.window
                .removeObserver_forKeyPath(&self.watch, &NSString::from_str(RESPONDER));
            let _: () = msg_send![&*page, setNavigationDelegate: &*self.watch.ivars().refuses];
            let _: () = msg_send![&*page, setUIDelegate: &*self.watch.ivars().shows];
        }
        self.stop_loading();
    }
}

/// Takes back what `wry` gives every page: the whole screen, a video in a window of its own, and windows that no
/// press asked for.
///
/// # Safety
/// `page` is a live `WKWebView`, and this is the main thread.
unsafe fn stays_in_its_place(page: &NSView) {
    // SAFETY: as above. The set-up is answered as a copy that shares its preferences with the page.
    unsafe {
        let set_up: Retained<AnyObject> = msg_send![page, configuration];
        let allows: Retained<AnyObject> = msg_send![&*set_up, preferences];
        let _: () = msg_send![&*allows, setElementFullscreenEnabled: false];
        let _: () = msg_send![&*allows, setJavaScriptCanOpenWindowsAutomatically: false];
        // The very key `wry` turns on: a video that floats over every program is a window too.
        let no = NSNumber::numberWithBool(false);
        let _: () = msg_send![&*allows, setValue: &*no, forKey: ns_string!("allowsPictureInPictureMediaPlayback")];
    }
}

fn page_of(view: &WebView) -> Retained<NSView> {
    Retained::into_super(Retained::into_super(view.webview()))
}

fn jpeg_of(image: *mut AnyObject) -> Option<Vec<u8>> {
    const JPEG: usize = 3;
    // SAFETY: WebKit answers an NSImage or null, which `retain` tells apart. Each object asked is an owned
    // one of AppKit's, and the bytes are copied while their NSData lives.
    unsafe {
        let image = Retained::retain(image)?;
        let tiff: Option<Retained<AnyObject>> = msg_send![&*image, TIFFRepresentation];
        let drawn: Option<Retained<AnyObject>> =
            msg_send![objc2::class!(NSBitmapImageRep), imageRepWithData: &*tiff?];
        let as_usual = NSDictionary::<NSString, AnyObject>::new();
        let data: Option<Retained<objc2_foundation::NSData>> =
            msg_send![&*drawn?, representationUsingType: JPEG, properties: &*as_usual];
        Some(data?.to_vec())
    }
}

#[cfg(test)]
mod tests {
    use super::gave_way;

    #[test]
    fn a_load_that_another_took_the_place_of_is_no_failure() {
        assert!(gave_way("NSURLErrorDomain", -999));
        assert!(gave_way("WebKitErrorDomain", 102));
        assert!(!gave_way("NSURLErrorDomain", -1004));
    }
}
