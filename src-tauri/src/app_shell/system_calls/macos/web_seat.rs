//! The view the page of a browser tab stands in, above Atlas's own page. It answers for what a bare
//! `WKWebView` gets wrong: where Atlas's menus lie over it, the ⌘ keys that are Atlas's, and its size while
//! the window is resized. What WebKit tells of the page is asked here too; `wry` does not pass it on.

use std::cell::RefCell;
use std::ffi::c_void;
use std::ptr::NonNull;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObject, Sel};
use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send};
use objc2_app_kit::{
    NSAutoresizingMaskOptions, NSEvent, NSEventModifierFlags, NSResponder, NSView, NSWindow,
};
use objc2_core_graphics::CGMutablePath;
use objc2_foundation::{
    NSDictionary, NSError, NSKeyValueObservingOptions, NSObjectNSKeyValueObserverRegistration as _,
    NSPoint, NSRect, NSSize, NSString, NSURL, ns_string,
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
    /// A hidden seat in `window`, above Atlas's own page. It follows the window's right and bottom edges by
    /// itself.
    pub(crate) fn over(window: &tauri::WebviewWindow, place: Rounded) -> Option<Retained<Self>> {
        let mtm = MainThreadMarker::new()?;
        let window = window.ns_window().ok().filter(|window| !window.is_null())?;
        // SAFETY: Tauri answers its live NSWindow, this is the main thread, and the reference ends here.
        let content = unsafe { &*window.cast::<NSWindow>() }.contentView()?;
        let this = Self::alloc(mtm).set_ivars(SeatActs {
            holes: RefCell::default(),
        });
        // SAFETY: the designated initialiser of NSView, on a fresh allocation.
        let this: Retained<Self> = unsafe { msg_send![super(this), initWithFrame: place.rect()] };
        this.setAutoresizingMask(follows_its_parent());
        this.setWantsLayer(true);
        this.setHidden(true);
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

    /// Puts the seat at `place` of the window. Its two lower corners are round, as the area it fills is.
    pub(crate) fn place(&self, place: Rounded) {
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
    pub(crate) fn cut(&self, holes: &[Rounded]) {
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
}

pub(crate) struct WatchActs {
    tells: Box<dyn Fn(News)>,
    /// The delegate `wry` gave the page, which refuses what a page may not do. It is asked as before.
    refuses: Retained<NSObject>,
}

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
            _key: Option<&NSString>,
            _of: Option<&AnyObject>,
            _change: Option<&AnyObject>,
            _context: *mut c_void,
        ) {
            (self.ivars().tells)(News::Changed);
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

        #[unsafe(method(respondsToSelector:))]
        fn responds_to(&self, asked: Sel) -> bool {
            // SAFETY: both ask an object whether it has a method, and send nothing else.
            unsafe {
                let here: bool = msg_send![super(self), respondsToSelector: asked];
                here || msg_send![&*self.ivars().refuses, respondsToSelector: asked]
            }
        }

        #[unsafe(method_id(forwardingTargetForSelector:))]
        fn forwards_to(&self, _asked: Sel) -> Option<Retained<AnyObject>> {
            Some(self.ivars().refuses.clone().into())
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
    pub(crate) address: String,
    pub(crate) title: String,
    pub(crate) can_go_back: bool,
    pub(crate) can_go_forward: bool,
    pub(crate) is_loading: bool,
    pub(crate) has_keyboard: bool,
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
        // SAFETY: the live WKWebView, on the main thread. It holds its delegate weakly, so the watch keeps
        // the one it takes the place of, and `Drop` takes the watch off before either goes.
        let watch = unsafe {
            let refuses: Option<Retained<NSObject>> = msg_send![&*page, navigationDelegate];
            let watch = Watch::alloc(mtm).set_ivars(WatchActs {
                tells: Box::new(tells),
                refuses: refuses?,
            });
            let watch: Retained<Watch> = msg_send![super(watch), init];
            let _: () = msg_send![&*page, setNavigationDelegate: &*watch];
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
                has_keyboard: self.seat.has_focus(),
            }
        }
    }

    pub(crate) fn stop_loading(&self) {
        // SAFETY: a method of the live WKWebView without arguments, on the main thread.
        unsafe { msg_send![&*page_of(&self.view), stopLoading] }
    }

    pub(crate) fn focus(&self) {
        self.window
            .makeFirstResponder(Some(&page_of(&self.view)));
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
        if self.seat.has_focus() {
            self.seat.focus_atlas();
        }
        // SAFETY: takes off exactly what `sit` put on, and gives the page back the delegate it had.
        unsafe {
            for key in WATCHED {
                page.removeObserver_forKeyPath(&self.watch, &NSString::from_str(key));
            }
            self.window
                .removeObserver_forKeyPath(&self.watch, &NSString::from_str(RESPONDER));
            let _: () = msg_send![&*page, setNavigationDelegate: &*self.watch.ivars().refuses];
        }
        self.stop_loading();
        self.seat.removeFromSuperview();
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
