//! The small window that stands beside System Settings while macOS wants Atlas Hand allowed, and shows what to
//! press there. It presses nothing itself, takes neither the keyboard nor the front, and goes by itself. The
//! desk of the hand says when one stands and what it says; `layout` says where everything in it is, `place`
//! where it stands, `watched` what a look at the screen makes of it. All of it is on the main thread.

mod drawing;
mod layout;
mod lines;
mod place;
#[cfg(test)]
mod rendered_tests;
mod settings_window;
mod watched;
mod words;

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::time::{Duration, Instant};

use crate::HandDesk;
use crate::hand_permission::{Says, Told};
use objc2::rc::Retained;
use objc2_app_kit::{
    NSAccessibility as _, NSAutoresizingMaskOptions, NSColor, NSEvent, NSFloatingWindowLevel,
    NSScreen, NSWindowCollectionBehavior,
};
use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSSize, NSString};
use tauri::{AppHandle, Runtime};

use self::drawing::{Palette, Touched};
use self::layout::{Layout, Part, Setting, layout};
use self::place::Stands;
use self::watched::{Look, Next, Watched};
use super::paint::wants_no_motion;
use super::system_calls::macos::panel::{KeyPanel, PartView, ReadAs, Timer, Touch, announce};
use super::system_calls::macos::window_list::Bounds;
use super::tray::{Language, language};

const FRAME_S: f64 = 1.0 / 60.0;
const COMES: Duration = Duration::from_millis(180);
const GOES: Duration = Duration::from_millis(120);
const CHANGES: Duration = Duration::from_millis(120);

thread_local! {
    static STANDS: RefCell<Option<Guide>> = const { RefCell::new(None) };
}

/// Shows the guide each time the desk has one stand, for as long as Atlas runs.
pub(crate) fn stands_by<R: Runtime>(app: &AppHandle<R>, desk: &HandDesk) {
    let (app, desk) = (app.clone(), desk.clone());
    let mut guides = desk.guides();
    tauri::async_runtime::spawn(async move {
        while guides.changed().await.is_ok() {
            let told = *guides.borrow_and_update();
            let desk = desk.clone();
            // It fails only once the event loop has ended.
            if app.run_on_main_thread(move || follows(told, desk)).is_err() {
                return;
            }
        }
    });
}

fn follows(told: Option<Told>, desk: HandDesk) {
    let Some(told) = told else {
        with_guide(Guide::leaves);
        return;
    };
    let stands = STANDS.with_borrow_mut(|stands| {
        let guide = stands.as_mut()?;
        guide.follows(told);
        Some(())
    });
    if stands.is_none()
        && let Some(mtm) = MainThreadMarker::new()
    {
        STANDS.set(Some(Guide::new(mtm, told, desk)));
    }
    looks();
}

fn with_guide(does: impl FnOnce(&mut Guide)) {
    STANDS.with_borrow_mut(|stands| {
        if let Some(guide) = stands {
            does(guide);
        }
    });
}

fn looks() {
    with_guide(Guide::looks);
}

fn frame_passes() {
    let mut is_gone = false;
    with_guide(|guide| is_gone = guide.fades());
    if is_gone {
        drop(STANDS.take());
    }
}

fn is_pressed() {
    with_guide(|guide| guide.desk.guide_is_over(guide.told.press));
}

/// How much of a thing is seen, on its way from none to all or back.
struct Fade {
    began: Instant,
    lasts: Duration,
}

impl Fade {
    fn begins(lasts: Duration) -> Self {
        Self {
            began: Instant::now(),
            lasts,
        }
    }

    fn share(&self) -> f64 {
        let share = self.began.elapsed().div_duration_f64(self.lasts);
        share.min(1.0)
    }
}

struct Guide {
    mtm: MainThreadMarker,
    window: Retained<KeyPanel>,
    ground: Retained<PartView>,
    holds: Retained<PartView>,
    told: Told,
    language: Language,
    /// The height it was laid out for.
    room: f64,
    palette: Palette,
    watched: Watched,
    pace: Duration,
    looks: Option<Timer>,
    is_in_sight: bool,
    /// As the desk was told last.
    told_in_sight: Option<bool>,
    /// Whoever does not see it hears each thing it says once.
    is_announced: bool,
    /// Once it is out of sight it is gone.
    is_leaving: bool,
    window_fades: Option<Fade>,
    contents_fade: Option<Fade>,
    frames: Option<Timer>,
    desk: HandDesk,
}

impl Guide {
    fn new(mtm: MainThreadMarker, told: Told, desk: HandDesk) -> Self {
        let window = KeyPanel::new(mtm, NSSize::new(1.0, 1.0), |_| {}, || {});
        window.never_takes_keyboard();
        window.setLevel(NSFloatingWindowLevel);
        window.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::FullScreenAuxiliary
                | NSWindowCollectionBehavior::IgnoresCycle,
        );
        window.setOpaque(false);
        window.setBackgroundColor(Some(&NSColor::clearColor()));
        window.setHasShadow(true);
        window.setHidesOnDeactivate(false);
        // Hidden with Atlas it would be shown only by showing all of Atlas over System Settings.
        window.setCanHide(false);
        window.setAlphaValue(0.0);
        let palette = Palette::of_the_person();
        let ground = PartView::new(
            mtm,
            NSRect::ZERO,
            move |bounds| drawing::draw_ground(bounds, palette),
            |_| {},
        );
        window.setContentView(Some(&ground));
        let mut guide = Self {
            mtm,
            window,
            ground,
            holds: empty(mtm),
            told,
            language: language(),
            room: lowest_room(&screens(mtm)),
            palette,
            watched: Watched::begins(Instant::now()),
            pace: Duration::ZERO,
            looks: None,
            is_in_sight: false,
            told_in_sight: None,
            is_announced: false,
            is_leaving: false,
            window_fades: None,
            contents_fade: None,
            frames: None,
            desk,
        };
        guide.is_laid_out();
        guide.hears_allowed();
        guide
    }

    fn hears_allowed(&mut self) {
        if let Says::Allowed(_) = self.told.says {
            self.watched.is_allowed(Instant::now());
        }
    }

    fn follows(&mut self, told: Told) {
        let is_new = told.press != self.told.press;
        if is_new {
            self.watched = Watched::begins(Instant::now());
            self.told_in_sight = None;
        }
        self.is_leaving = false;
        let changes = told.says != self.told.says;
        self.told = told;
        if changes {
            self.is_laid_out();
            self.is_announced = false;
            if self.is_in_sight {
                self.announces();
            }
        }
        if changes || is_new {
            self.hears_allowed();
        }
    }

    fn laid_out(&self) -> Layout {
        let setting = Setting {
            language: self.language,
            width: &drawing::width,
            room: self.room,
        };
        layout(self.told.says, &setting)
    }

    fn is_laid_out(&mut self) {
        let Layout { size, parts } = self.laid_out();
        self.holds.removeFromSuperview();
        self.holds = holds(self.mtm, size, parts, self.palette);
        let top = self.window.frame();
        let left_top = NSPoint::new(top.origin.x, top.origin.y + top.size.height);
        self.window.setContentSize(size);
        self.window.setFrameTopLeftPoint(left_top);
        self.ground.addSubview(&self.holds);
        self.ground.setNeedsDisplay(true);
        self.window.invalidateShadow();
        let name = title(self.told.says, self.language);
        self.window.setTitle(&NSString::from_str(name));
        self.window
            .setAccessibilityLabel(Some(&NSString::from_str(name)));
        if self.is_in_sight && !wants_no_motion() {
            self.holds.setAlphaValue(0.0);
            self.contents_fade = Some(Fade::begins(CHANGES));
            self.has_frames();
        }
    }

    fn looks(&mut self) {
        if self.is_leaving {
            return;
        }
        if self.is_in_sight && !self.window.isVisible() {
            // Something else took it off the screen.
            self.is_in_sight = false;
        }
        let now = Instant::now();
        let runs = settings_window::runs();
        let is_in_front = settings_window::is_in_front(&runs);
        let bounds = is_in_front.then(|| settings_window::bounds(&runs));
        let next = self.watched.sees(Look {
            at: now,
            is_running: !runs.is_empty(),
            bounds: bounds.flatten(),
            is_in_front,
            is_pointed_at: self.is_in_sight && holds_pointer(self.window.frame()),
        });
        match next {
            Next::Unseen => self.goes_out_of_sight(),
            Next::Beside(settings) => {
                self.stands_beside(settings);
                self.comes_in_sight();
            }
            Next::SettingsQuit => {
                // It stays where it was for the answer, which may be that the hand is allowed.
                self.looks = None;
                self.goes_out_of_sight();
                self.desk.settings_have_quit(self.told.press);
                return;
            }
            Next::Over => {
                self.desk.guide_is_over(self.told.press);
                return;
            }
        }
        if self.told_in_sight != Some(self.is_in_sight) {
            self.told_in_sight = Some(self.is_in_sight);
            self.desk
                .guide_is_in_sight(self.told.press, self.is_in_sight);
        }
        let pace = self.watched.looks_again_in(now);
        if self.looks.is_none() || self.pace != pace {
            self.pace = pace;
            self.looks = Some(Timer::every(self.mtm, pace.as_secs_f64(), looks));
        }
    }

    fn stands_beside(&mut self, settings: Option<Bounds>) {
        let Some(first) = NSScreen::screens(self.mtm).iter().next() else {
            return;
        };
        let screens = screens(self.mtm);
        // One that is too tall for the screen it comes to stand on says less.
        let mut size = self.window.frame().size;
        let Some(Stands { mut at, screen }) = place::beside(settings, &screens, size) else {
            return;
        };
        if screen.height.to_bits() != self.room.to_bits() {
            self.room = screen.height;
            if self.laid_out().size != size {
                self.is_laid_out();
                size = self.window.frame().size;
                at = place::beside(settings, &screens, size).map_or(at, |stands| stands.at);
            }
        }
        let top = first.frame().size.height - at.1;
        let frame = self.window.frame();
        let stands = NSPoint::new(frame.origin.x, frame.origin.y + frame.size.height);
        let to = NSPoint::new(at.0, top);
        if stands != to {
            self.window.setFrameTopLeftPoint(to);
        }
    }

    fn comes_in_sight(&mut self) {
        if self.is_in_sight {
            return;
        }
        self.is_in_sight = true;
        // Never key, so whoever types in System Settings goes on typing there.
        self.window.orderFrontRegardless();
        self.fades_window(COMES);
        self.announces();
    }

    fn goes_out_of_sight(&mut self) {
        if !self.is_in_sight {
            return;
        }
        self.is_in_sight = false;
        self.fades_window(GOES);
    }

    /// Nothing is looked at from here on, and it is gone once it is out of sight.
    fn leaves(&mut self) {
        self.is_leaving = true;
        self.looks = None;
        self.goes_out_of_sight();
        self.has_frames();
    }

    fn fades_window(&mut self, lasts: Duration) {
        let lasts = if wants_no_motion() {
            Duration::ZERO
        } else {
            lasts
        };
        self.window_fades = Some(Fade::begins(lasts));
        self.has_frames();
    }

    fn has_frames(&mut self) {
        if self.frames.is_none() {
            self.frames = Some(Timer::every(self.mtm, FRAME_S, frame_passes));
        }
    }

    /// `true` once it is gone for good.
    fn fades(&mut self) -> bool {
        if let Some(fade) = &self.contents_fade {
            let share = fade.share();
            self.holds.setAlphaValue(share);
            self.contents_fade.take_if(|_| share >= 1.0);
        }
        if let Some(fade) = &self.window_fades {
            let share = fade.share();
            let seen = if self.is_in_sight { share } else { 1.0 - share };
            self.window.setAlphaValue(seen);
            if share >= 1.0 {
                self.window_fades = None;
                if !self.is_in_sight {
                    self.window.orderOut(None);
                }
            }
        }
        if self.window_fades.is_none() && self.contents_fade.is_none() {
            self.frames = None;
            return self.is_leaving;
        }
        false
    }

    fn announces(&mut self) {
        if std::mem::replace(&mut self.is_announced, true) {
            return;
        }
        let parts = self.laid_out().parts;
        let says = parts.iter().filter(|part| part.press.is_none());
        let says: Vec<_> = says.map(|part| part.spoken.as_str()).collect();
        let says = match self.told.says {
            Says::Allowed(_) => says.join(" "),
            _ => title(self.told.says, self.language).to_owned(),
        };
        announce(self.mtm, &says);
    }
}

const fn title(says: Says, language: Language) -> &'static str {
    use self::words::Phrase;
    let phrase = match says {
        Says::Add => Phrase::ThreeSteps,
        Says::SwitchOn => Phrase::Once,
        Says::OnlyChosenApps => Phrase::OnlyChosenApps,
        Says::Allowed(_) => Phrase::Allowed,
    };
    phrase.in_(language)
}

fn empty(mtm: MainThreadMarker) -> Retained<PartView> {
    PartView::new(mtm, NSRect::ZERO, |_| {}, |_| {})
}

/// A view for each part, read in the order in which they stand.
fn holds(
    mtm: MainThreadMarker,
    size: NSSize,
    parts: Vec<Part>,
    palette: Palette,
) -> Retained<PartView> {
    let holds = PartView::new(mtm, NSRect::new(NSPoint::ZERO, size), |_| {}, |_| {});
    holds.setAutoresizingMask(NSAutoresizingMaskOptions::empty());
    let mut read = Vec::new();
    for part in parts {
        let is_read = !part.spoken.is_empty();
        let view = view(mtm, part, palette);
        holds.addSubview(&view);
        if is_read {
            read.push(view);
        }
    }
    holds.is_read_as(&read);
    holds
}

fn view(mtm: MainThreadMarker, part: Part, palette: Palette) -> Retained<PartView> {
    let (frame, spoken) = (part.frame, part.spoken.clone());
    let presses = part.press.is_some();
    let touched = Rc::new(Cell::new(Touched::default()));
    let drawn = Rc::clone(&touched);
    let own: Rc<RefCell<Option<objc2::rc::Weak<PartView>>>> = Rc::default();
    let itself = Rc::clone(&own);
    let view = PartView::new(
        mtm,
        frame,
        move |_| drawing::draw(&part, drawn.get(), palette),
        move |touch| {
            if !presses {
                return;
            }
            let mut now = touched.get();
            match touch {
                Touch::Over { is_inside } => now.is_over = is_inside,
                Touch::Held { is_inside } => now.is_held = is_inside,
                Touch::Began => {}
                Touch::Pressed => is_pressed(),
            }
            if touched.replace(now) != now {
                let view = itself.borrow().as_ref().and_then(objc2::rc::Weak::load);
                if let Some(view) = view {
                    view.setNeedsDisplay(true);
                }
            }
        },
    );
    own.replace(Some(objc2::rc::Weak::from_retained(&view)));
    // Each part is drawn in the measure of the whole.
    view.setBoundsOrigin(frame.origin);
    if !spoken.is_empty() {
        let read_as = if presses {
            ReadAs::Button
        } else {
            ReadAs::Text
        };
        view.is_read(read_as, &spoken, None);
    }
    view
}

fn holds_pointer(frame: NSRect) -> bool {
    let at = NSEvent::mouseLocation();
    let NSRect { origin, size } = frame;
    (origin.x..origin.x + size.width).contains(&at.x)
        && (origin.y..origin.y + size.height).contains(&at.y)
}

/// What each screen has free, measured as the list of windows is: from the top left of the first.
fn screens(mtm: MainThreadMarker) -> Vec<Bounds> {
    let screens = NSScreen::screens(mtm);
    let first = screens.iter().next();
    let high = first.map_or(0.0, |screen| screen.frame().size.height);
    let free = screens.iter().map(|screen| {
        let NSRect { origin, size } = screen.visibleFrame();
        Bounds {
            left: origin.x,
            top: high - origin.y - size.height,
            width: size.width,
            height: size.height,
        }
    });
    free.collect()
}

fn lowest_room(screens: &[Bounds]) -> f64 {
    let heights = screens.iter().map(|screen| screen.height);
    heights.reduce(f64::min).unwrap_or(f64::MAX)
}
