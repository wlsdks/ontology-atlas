//! What a panel of the app's own drawing needs of AppKit that the typed crates offer only as `unsafe`: a
//! view and a window whose events come to a closure, words drawn and measured, timers and watches that end
//! when dropped. All of it runs on the main thread, which each constructor asks a marker for.

use std::cell::Cell;
use std::ptr::NonNull;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObjectProtocol, ProtocolObject};
use objc2::{
    AnyThread as _, DefinedClass, MainThreadMarker, MainThreadOnly, Message as _, define_class,
    msg_send, sel,
};
use objc2_app_kit::{
    NSAccessibility as _, NSAccessibilityAnnouncementKey,
    NSAccessibilityAnnouncementRequestedNotification, NSAccessibilityButtonRole,
    NSAccessibilityCheckBoxRole, NSAccessibilityDisclosureTriangleRole, NSAccessibilityGroupRole,
    NSAccessibilityPostNotificationWithUserInfo, NSAccessibilityPriorityKey,
    NSAccessibilityPriorityLevel, NSAccessibilityStaticTextRole, NSAccessibilitySwitchSubrole,
    NSAppearance, NSAppearanceCustomization as _, NSAppearanceNameAqua, NSAppearanceNameDarkAqua,
    NSApplication, NSApplicationDidChangeScreenParametersNotification, NSBackingStoreType,
    NSButton, NSColor, NSCompositingOperation, NSEvent, NSEventMask, NSEventModifierFlags,
    NSEventType, NSFont, NSFontAttributeName, NSFontWeightRegular, NSFontWeightSemibold,
    NSForegroundColorAttributeName, NSImage, NSPanel, NSScrollView, NSStringDrawing as _,
    NSTrackingArea, NSTrackingAreaOptions, NSView, NSViewBoundsDidChangeNotification, NSWindow,
    NSWindowDidChangeOcclusionStateNotification, NSWindowStyleMask, NSWorkspace,
    NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification,
    NSWorkspaceActiveSpaceDidChangeNotification, NSWorkspaceDidActivateApplicationNotification,
    NSWorkspaceWillSleepNotification,
};
use objc2_foundation::{
    NSArray, NSAttributedStringKey, NSDictionary, NSNotification, NSNotificationCenter,
    NSNotificationName, NSNumber, NSObject, NSPoint, NSRect, NSSize, NSString, NSTimer,
    NSUserDefaults,
};

/// What the pointer or a reader of the screen does to a view.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Touch {
    /// A press begins on it.
    Began,
    Over {
        is_inside: bool,
    },
    Held {
        is_inside: bool,
    },
    Pressed,
}

pub(crate) struct ViewActs {
    draws: Box<dyn Fn(NSRect)>,
    feels: Box<dyn Fn(Touch)>,
    /// Where a pointer counts, if not all over the view.
    takes: Cell<Option<NSRect>>,
    is_pressed: Cell<bool>,
}

define_class!(
    // SAFETY: NSView asks nothing of a subclass beyond the main thread, and nothing is done on drop.
    #[unsafe(super(NSView))]
    #[thread_kind = MainThreadOnly]
    #[name = "AtlasPanelPart"]
    #[ivars = ViewActs]
    pub(crate) struct PartView;

    impl PartView {
        #[unsafe(method(isFlipped))]
        fn is_flipped(&self) -> bool {
            true
        }

        #[unsafe(method(drawRect:))]
        fn draw_rect(&self, _dirty: NSRect) {
            (self.ivars().draws)(self.bounds());
        }

        #[unsafe(method(acceptsFirstMouse:))]
        fn accepts_first_mouse(&self, _event: Option<&NSEvent>) -> bool {
            true
        }

        #[unsafe(method(mouseEntered:))]
        fn mouse_entered(&self, event: &NSEvent) {
            let is_inside = self.holds(event);
            self.feels(Touch::Over { is_inside });
        }

        #[unsafe(method(mouseExited:))]
        fn mouse_exited(&self, _event: &NSEvent) {
            self.feels(Touch::Over { is_inside: false });
        }

        #[unsafe(method(mouseMoved:))]
        fn mouse_moved(&self, event: &NSEvent) {
            let is_inside = self.holds(event);
            self.feels(Touch::Over { is_inside });
        }

        #[unsafe(method(mouseDown:))]
        fn mouse_down(&self, event: &NSEvent) {
            let is_inside = self.holds(event);
            self.ivars().is_pressed.set(is_inside);
            if !is_inside {
                return;
            }
            self.feels(Touch::Began);
            self.feels(Touch::Held { is_inside: true });
        }

        #[unsafe(method(mouseDragged:))]
        fn mouse_dragged(&self, event: &NSEvent) {
            if !self.ivars().is_pressed.get() {
                return;
            }
            let is_inside = self.holds(event);
            self.feels(Touch::Held { is_inside });
        }

        #[unsafe(method(mouseUp:))]
        fn mouse_up(&self, event: &NSEvent) {
            if !self.ivars().is_pressed.take() {
                return;
            }
            let is_inside = self.holds(event);
            self.feels(Touch::Held { is_inside: false });
            if is_inside {
                self.feels(Touch::Pressed);
            }
        }

        #[unsafe(method(accessibilityPerformPress))]
        fn accessibility_perform_press(&self) -> bool {
            self.feels(Touch::Began);
            self.feels(Touch::Pressed);
            true
        }

        #[unsafe(method(updateTrackingAreas))]
        fn update_tracking_areas(&self) {
            for area in &self.trackingAreas() {
                self.removeTrackingArea(&area);
            }
            // SAFETY: the superclass has this method, with no argument and no answer.
            let () = unsafe { msg_send![super(self), updateTrackingAreas] };
            let options = NSTrackingAreaOptions::MouseEnteredAndExited
                | NSTrackingAreaOptions::MouseMoved
                | NSTrackingAreaOptions::ActiveAlways
                | NSTrackingAreaOptions::InVisibleRect;
            // SAFETY: the view answers the three messages the options ask for, and a view outlives its
            // own tracking areas.
            let area = unsafe {
                NSTrackingArea::initWithRect_options_owner_userInfo(
                    NSTrackingArea::alloc(),
                    NSRect::ZERO,
                    options,
                    Some(self),
                    None,
                )
            };
            self.addTrackingArea(&area);
        }
    }
);

/// How a view is told to someone who does not see it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ReadAs {
    Text,
    /// It holds others, which are read each by itself.
    Group,
    Button,
    Switch {
        is_on: bool,
    },
    Disclosure {
        is_unfolded: bool,
    },
}

impl PartView {
    pub(crate) fn new(
        mtm: MainThreadMarker,
        frame: NSRect,
        draws: impl Fn(NSRect) + 'static,
        feels: impl Fn(Touch) + 'static,
    ) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(ViewActs {
            draws: Box::new(draws),
            feels: Box::new(feels),
            takes: Cell::new(None),
            is_pressed: Cell::new(false),
        });
        // SAFETY: the superclass has this initializer, and its answer is the object itself.
        unsafe { msg_send![super(this), initWithFrame: frame] }
    }

    /// A pointer counts only there, in the view's own measure.
    pub(crate) fn takes_in(&self, place: Option<NSRect>) {
        self.ivars().takes.set(place);
    }

    /// A press that began on it has not ended.
    pub(crate) fn is_held(&self) -> bool {
        self.ivars().is_pressed.get()
    }

    /// The closure may take the view out of its window, so it is held until that ended.
    fn feels(&self, touch: Touch) {
        let held = self.retain();
        (held.ivars().feels)(touch);
    }

    fn holds(&self, event: &NSEvent) -> bool {
        let at = self.convertPoint_fromView(event.locationInWindow(), None);
        let takes = self.ivars().takes.get();
        let NSRect { origin, size } = takes.unwrap_or_else(|| self.bounds());
        (origin.x..origin.x + size.width).contains(&at.x)
            && (origin.y..origin.y + size.height).contains(&at.y)
    }

    pub(crate) fn is_read(&self, read_as: ReadAs, words: &str, help: Option<&str>) {
        // SAFETY: AppKit's own constants, there for as long as the app runs.
        let role = unsafe {
            match read_as {
                ReadAs::Text => NSAccessibilityStaticTextRole,
                ReadAs::Group => NSAccessibilityGroupRole,
                ReadAs::Button => NSAccessibilityButtonRole,
                ReadAs::Switch { .. } => NSAccessibilityCheckBoxRole,
                ReadAs::Disclosure { .. } => NSAccessibilityDisclosureTriangleRole,
            }
        };
        // SAFETY: as above.
        let switch = unsafe { NSAccessibilitySwitchSubrole };
        let part = matches!(read_as, ReadAs::Switch { .. }).then_some(switch);
        self.setAccessibilityElement(true);
        self.setAccessibilityRole(Some(role));
        self.setAccessibilitySubrole(part);
        self.setAccessibilityHelp(help.map(NSString::from_str).as_deref());
        let words = NSString::from_str(words);
        let value: Option<Retained<AnyObject>> = match read_as {
            ReadAs::Text => Some(words.clone().into()),
            ReadAs::Button | ReadAs::Group => None,
            ReadAs::Switch { is_on: is } | ReadAs::Disclosure { is_unfolded: is } => {
                Some(NSNumber::new_bool(is).into())
            }
        };
        // SAFETY: a text's value is a string and that of a switch or a disclosure a number, as their roles ask.
        unsafe { self.setAccessibilityValue(value.as_deref()) };
        self.setAccessibilityLabel(Some(&words));
    }

    /// macOS shows it once the pointer rests there.
    pub(crate) fn says_beside_the_pointer(&self, words: Option<&str>) {
        self.setToolTip(words.map(NSString::from_str).as_deref());
    }

    /// Reads what it holds in this order, which is not the one in which it came.
    pub(crate) fn is_read_as(&self, held: &[Retained<Self>]) {
        let held: Vec<Retained<AnyObject>> = held
            .iter()
            .map(|one| Retained::into_super(one.clone()).into())
            .collect();
        // SAFETY: each is a view, which AppKit reads aloud.
        unsafe { self.setAccessibilityChildren(Some(&NSArray::from_retained_slice(&held))) };
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Key {
    Tab,
    BackTab,
    Down,
    Up,
    Return,
    Space,
    Unfold,
    Fold,
    Escape,
}

impl Key {
    /// By the place of the key, which no keyboard layout moves.
    fn of(event: &NSEvent) -> Option<Self> {
        let shift = event.modifierFlags().contains(NSEventModifierFlags::Shift);
        let is_held = event.isARepeat();
        Some(match event.keyCode() {
            // Held from before, it would press what came under it since.
            36 | 49 | 76 if is_held => return None,
            48 if shift => Self::BackTab,
            48 => Self::Tab,
            125 => Self::Down,
            126 => Self::Up,
            36 | 76 => Self::Return,
            49 => Self::Space,
            124 => Self::Unfold,
            123 => Self::Fold,
            53 => Self::Escape,
            _ => return None,
        })
    }
}

pub(crate) struct WindowActs {
    hears: Box<dyn Fn(Key)>,
    loses_keyboard: Box<dyn Fn()>,
    takes_keyboard: Cell<bool>,
}

define_class!(
    // SAFETY: NSPanel asks nothing of a subclass beyond the main thread, and nothing is done on drop.
    #[unsafe(super(NSPanel, NSWindow))]
    #[thread_kind = MainThreadOnly]
    #[name = "AtlasMenuBarPanel"]
    #[ivars = WindowActs]
    pub(crate) struct KeyPanel;

    impl KeyPanel {
        /// A window without a frame takes no key by itself.
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_become_key(&self) -> bool {
            self.ivars().takes_keyboard.get()
        }

        #[unsafe(method(sendEvent:))]
        fn send_event(&self, event: &NSEvent) {
            // A press in it can close it, while this runs.
            let held = self.retain();
            if event.r#type() == NSEventType::KeyDown {
                if let Some(key) = Key::of(event) {
                    (held.ivars().hears)(key);
                }
                return;
            }
            // SAFETY: the superclass has this method and takes the same event.
            unsafe { msg_send![super(self), sendEvent: event] }
        }

        #[unsafe(method(resignKeyWindow))]
        fn resign_key(&self) {
            // SAFETY: the superclass has this method, with no argument and no answer.
            let () = unsafe { msg_send![super(self), resignKeyWindow] };
            let held = self.retain();
            (held.ivars().loses_keyboard)();
        }
    }
);

impl KeyPanel {
    /// Without a frame, taking the keyboard while the app in front stays in front.
    pub(crate) fn new(
        mtm: MainThreadMarker,
        size: NSSize,
        hears: impl Fn(Key) + 'static,
        loses_keyboard: impl Fn() + 'static,
    ) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(WindowActs {
            hears: Box::new(hears),
            loses_keyboard: Box::new(loses_keyboard),
            takes_keyboard: Cell::new(true),
        });
        let style = NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel;
        // SAFETY: NSPanel's own initializer. AppKit is told not to release the window as it closes,
        // since the answer here holds it.
        unsafe {
            let this: Retained<Self> = msg_send![
                super(this),
                initWithContentRect: NSRect::new(NSPoint::ZERO, size),
                styleMask: style,
                backing: NSBackingStoreType::Buffered,
                defer: false,
            ];
            this.setReleasedWhenClosed(false);
            this
        }
    }

    /// It answers the pointer alone, and whoever types elsewhere goes on typing there.
    pub(crate) fn never_takes_keyboard(&self) {
        self.ivars().takes_keyboard.set(false);
    }

    /// The person's own setting, whatever this app's windows are drawn in.
    pub(crate) fn looks_like_the_mac(&self) {
        // SAFETY: AppKit's own constants, there for as long as the app runs.
        let name = unsafe {
            if is_mac_dark() {
                NSAppearanceNameDarkAqua
            } else {
                NSAppearanceNameAqua
            }
        };
        self.setAppearance(NSAppearance::appearanceNamed(name).as_deref());
    }
}

pub(crate) fn is_mac_dark() -> bool {
    let defaults = NSUserDefaults::standardUserDefaults();
    let style = defaults.stringForKey(&NSString::from_str("AppleInterfaceStyle"));
    style.is_some_and(|style| style.to_string() == "Dark")
}

define_class!(
    // SAFETY: NSObject asks nothing of a subclass, and nothing is done on drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "AtlasMenuBarPress"]
    #[ivars = Box<dyn Fn()>]
    pub(crate) struct PressTarget;

    impl PressTarget {
        #[unsafe(method(pressed:))]
        fn pressed(&self, _sender: Option<&AnyObject>) {
            (self.ivars())();
        }
    }
);

/// Has `acts` called where a button is pressed without a pointer, as VoiceOver does. The button does
/// not hold what is answered here.
pub(crate) fn when_pressed(
    mtm: MainThreadMarker,
    button: &NSButton,
    acts: impl Fn() + 'static,
) -> Retained<PressTarget> {
    let this = PressTarget::alloc(mtm).set_ivars(Box::new(acts) as Box<dyn Fn()>);
    // SAFETY: NSObject's own initializer; the target answers the message that is set beside it, and the
    // button lets go of a target that is gone, since it holds it weakly.
    unsafe {
        let target: Retained<PressTarget> = msg_send![super(this), init];
        button.setTarget(Some(&target));
        button.setAction(Some(sel!(pressed:)));
        target
    }
}

pub(crate) fn system_font(size: f64, is_bold: bool, has_even_figures: bool) -> Retained<NSFont> {
    // SAFETY: AppKit's own constants, there for as long as the app runs.
    let weight = unsafe {
        if is_bold {
            NSFontWeightSemibold
        } else {
            NSFontWeightRegular
        }
    };
    if has_even_figures {
        NSFont::monospacedDigitSystemFontOfSize_weight(size, weight)
    } else {
        NSFont::systemFontOfSize_weight(size, weight)
    }
}

/// Every letter as wide.
pub(crate) fn even_font(size: f64) -> Retained<NSFont> {
    // SAFETY: AppKit's own constant, there for as long as the app runs.
    let weight = unsafe { NSFontWeightRegular };
    NSFont::monospacedSystemFontOfSize_weight(size, weight)
}

fn attributes(
    font: &NSFont,
    colour: &NSColor,
) -> Retained<NSDictionary<NSAttributedStringKey, AnyObject>> {
    // SAFETY: AppKit's own constants, there for as long as the app runs.
    let keys = unsafe { [NSFontAttributeName, NSForegroundColorAttributeName] };
    let values: [&AnyObject; 2] = [font, colour];
    NSDictionary::from_slices(&keys, &values)
}

pub(crate) fn words_size(words: &str, font: &NSFont) -> NSSize {
    let attributes = attributes(font, &NSColor::blackColor());
    // SAFETY: each key stands beside a value of the type AppKit asks for it.
    unsafe { NSString::from_str(words).sizeWithAttributes(Some(&attributes)) }
}

/// Into the view that draws itself now, on one line in the middle of the height of `frame`.
pub(crate) fn draw_words(words: &str, frame: NSRect, font: &NSFont, colour: &NSColor) {
    let high = words_size(words, font).height;
    let mut line = frame;
    line.origin.y += (frame.size.height - high) / 2.0;
    line.size.height = high;
    // Rounded widths may leave the last letter no room, and it would go to a second line.
    line.size.width += 1.0;
    let attributes = attributes(font, colour);
    // SAFETY: each key stands beside a value of the type AppKit asks for it.
    unsafe { NSString::from_str(words).drawInRect_withAttributes(line, Some(&attributes)) };
}

/// `part` of an image, measured from its lower left corner, into the view that draws itself now.
pub(crate) fn draw_part(image: &NSImage, frame: NSRect, part: NSRect) {
    // SAFETY: AppKit's own method with arguments of its types, and no hint is given.
    unsafe {
        image.drawInRect_fromRect_operation_fraction_respectFlipped_hints(
            frame,
            part,
            NSCompositingOperation::SourceOver,
            1.0,
            true,
            None,
        );
    }
}

/// Read aloud once what is said now has ended.
pub(crate) fn announce(mtm: MainThreadMarker, words: &str) {
    let app = NSApplication::sharedApplication(mtm);
    let priority = NSNumber::new_isize(NSAccessibilityPriorityLevel::Medium.0);
    let words = NSString::from_str(words);
    // SAFETY: AppKit's own constants, each beside a value of the type AppKit asks for it, and the app
    // object is one that posts notifications.
    unsafe {
        let keys = [NSAccessibilityAnnouncementKey, NSAccessibilityPriorityKey];
        let values: [&AnyObject; 2] = [&words, &priority];
        NSAccessibilityPostNotificationWithUserInfo(
            &app,
            NSAccessibilityAnnouncementRequestedNotification,
            Some(&NSDictionary::from_slices(&keys, &values)),
        );
    }
}

/// Ends when dropped, also from its own closure.
pub(crate) struct Timer(Retained<NSTimer>);

impl Timer {
    pub(crate) fn every(_: MainThreadMarker, seconds: f64, acts: fn()) -> Self {
        let block = RcBlock::new(move |_: NonNull<NSTimer>| acts());
        // SAFETY: the timer runs on the run loop of this thread, the main one, and the block holds
        // nothing but a function.
        Self(unsafe {
            NSTimer::scheduledTimerWithTimeInterval_repeats_block(seconds, true, &block)
        })
    }
}

impl Drop for Timer {
    fn drop(&mut self) {
        self.0.invalidate();
    }
}

/// Tells of a press in another program, and of a change of Space or the Mac going to sleep.
pub(crate) struct LooksAway {
    presses: Option<Retained<AnyObject>>,
    center: Retained<NSNotificationCenter>,
    tellers: Vec<Retained<ProtocolObject<dyn NSObjectProtocol>>>,
}

impl LooksAway {
    pub(crate) fn watch(_: MainThreadMarker, presses: fn(), leaves: fn()) -> Self {
        let buttons =
            NSEventMask::LeftMouseDown | NSEventMask::RightMouseDown | NSEventMask::OtherMouseDown;
        let block = RcBlock::new(move |_: NonNull<NSEvent>| presses());
        let presses = NSEvent::addGlobalMonitorForEventsMatchingMask_handler(buttons, &block);
        let center = NSWorkspace::sharedWorkspace().notificationCenter();
        // SAFETY: AppKit's own constants, there for as long as the app runs.
        let names: [&NSNotificationName; 2] = unsafe {
            [
                NSWorkspaceActiveSpaceDidChangeNotification,
                NSWorkspaceWillSleepNotification,
            ]
        };
        let tellers = names.map(|name| {
            let block = RcBlock::new(move |_: NonNull<NSNotification>| leaves());
            // SAFETY: the block holds nothing but a function, and the workspace tells of both on the
            // main thread.
            unsafe {
                center.addObserverForName_object_queue_usingBlock(Some(name), None, None, &block)
            }
        });
        Self {
            presses,
            center,
            tellers: tellers.into(),
        }
    }
}

impl Drop for LooksAway {
    fn drop(&mut self) {
        // SAFETY: each is what its own `add` answered, and is taken away once.
        unsafe {
            if let Some(presses) = &self.presses {
                NSEvent::removeMonitor(presses);
            }
            for teller in &self.tellers {
                self.center.removeObserver(teller.as_ref());
            }
        }
    }
}

/// Tells when the screens, the Dock or the Space changed or another app came to the front, and when the
/// person set how the Mac is to be drawn.
pub(crate) struct Arrangement(Vec<Told>);

struct Told {
    center: Retained<NSNotificationCenter>,
    teller: Retained<ProtocolObject<dyn NSObjectProtocol>>,
}

impl Told {
    fn of(
        center: &Retained<NSNotificationCenter>,
        name: &NSNotificationName,
        of: Option<&AnyObject>,
        tells: fn(),
    ) -> Self {
        let block = RcBlock::new(move |_: NonNull<NSNotification>| tells());
        // SAFETY: the block holds nothing but a function, and AppKit tells of each on the main thread.
        let teller = unsafe {
            center.addObserverForName_object_queue_usingBlock(Some(name), of, None, &block)
        };
        Self {
            center: center.clone(),
            teller,
        }
    }
}

impl Arrangement {
    pub(crate) fn watch(_: MainThreadMarker, moves: fn(), looks: fn()) -> Self {
        let own = NSNotificationCenter::defaultCenter();
        let of_the_mac = NSWorkspace::sharedWorkspace().notificationCenter();
        // SAFETY: AppKit's own constants, there for as long as the app runs.
        let (screens, space, front, look) = unsafe {
            (
                NSApplicationDidChangeScreenParametersNotification,
                NSWorkspaceActiveSpaceDidChangeNotification,
                NSWorkspaceDidActivateApplicationNotification,
                NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification,
            )
        };
        let all = [
            (&own, screens, moves),
            (&of_the_mac, space, moves),
            (&of_the_mac, front, moves),
            (&of_the_mac, look, looks),
        ];
        Self(
            all.map(|(center, name, tells)| Told::of(center, name, None, tells))
                .into(),
        )
    }

    /// Tells too when a window comes into sight, or anything hides it.
    pub(crate) fn and_whether_it_is_seen(mut self, window: &NSWindow, tells: fn()) -> Self {
        let own = NSNotificationCenter::defaultCenter();
        // SAFETY: AppKit's own constant, there for as long as the app runs.
        let name = unsafe { NSWindowDidChangeOcclusionStateNotification };
        self.0.push(Told::of(&own, name, Some(window), tells));
        self
    }
}

impl Drop for Arrangement {
    fn drop(&mut self) {
        for Told { center, teller } in &self.0 {
            // SAFETY: it is what its own `add` answered, and is taken away once.
            unsafe { center.removeObserver(teller.as_ref()) };
        }
    }
}

/// Tells each time what a view shows is scrolled.
pub(crate) struct Scrolled {
    center: Retained<NSNotificationCenter>,
    teller: Retained<ProtocolObject<dyn NSObjectProtocol>>,
}

impl Scrolled {
    pub(crate) fn watch(_: MainThreadMarker, view: &NSScrollView, tells: fn()) -> Self {
        let clip = view.contentView();
        clip.setPostsBoundsChangedNotifications(true);
        let center = NSNotificationCenter::defaultCenter();
        let block = RcBlock::new(move |_: NonNull<NSNotification>| tells());
        // SAFETY: AppKit's own constant, the block holds nothing but a function, and a view tells of its
        // bounds on the main thread.
        let teller = unsafe {
            center.addObserverForName_object_queue_usingBlock(
                Some(NSViewBoundsDidChangeNotification),
                Some(&clip),
                None,
                &block,
            )
        };
        Self { center, teller }
    }
}

impl Drop for Scrolled {
    fn drop(&mut self) {
        // SAFETY: it is what its own `add` answered, and is taken away once.
        unsafe { self.center.removeObserver(self.teller.as_ref()) };
    }
}

/// Whether macOS draws with glass, which came with version 26.
pub(crate) fn has_glass() -> bool {
    objc2::runtime::AnyClass::get(c"NSGlassEffectView").is_some()
}

/// Views drawn into a picture, for a test that a person runs alone.
#[cfg(test)]
pub(crate) fn as_if_on_the_main_thread<Answer>(
    draws: impl FnOnce(MainThreadMarker) -> Answer,
) -> Answer {
    // SAFETY: the test harness gives each test a thread of its own while the main one waits for it and runs
    // no event loop, so nothing else touches AppKit, and the views never enter a window.
    draws(unsafe { MainThreadMarker::new_unchecked() })
}
