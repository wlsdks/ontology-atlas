//! The small window at the edge of the screen that says whether agents may use this Mac's apps and what
//! they do in one, and turns that off. The desk of the hand says what it shows; `words` says it, `layout`
//! where everything in it is, `timing` what changes by the clock. It takes neither the keyboard nor the
//! front, and nothing in it runs while nothing changes. All of it is on the main thread.

mod drawing;
mod keys;
mod layout;
mod place;
#[cfg(test)]
mod rendered_tests;
mod timing;
mod words;

use std::cell::{Cell, RefCell};
use std::pin::pin;
use std::rc::Rc;
use std::time::{Duration, Instant, SystemTime};

use act_door::Door;
use futures_util::future::{Either, select};
use objc2::rc::Retained;
use objc2_app_kit::{NSAccessibility as _, NSAutoresizingMaskOptions, NSScreen};
use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSSize, NSString};
use tauri::{AppHandle, Manager as _, Runtime};

use self::layout::{Acts, HIGH, Layout, Press, Setting, layout};
use self::timing::{Now, now};
use self::words::Phrase;
use super::dark_panel::{Fade, Palette, draw_ground, floating_window, in_each_space, part_view};
use super::paint::wants_no_motion;
use super::system_calls::macos::panel::{Arrangement, KeyPanel, PartView, ReadAs, Timer, announce};
use super::system_calls::macos::window_list::Bounds;
use super::tray::{Language, language};
use crate::HandDesk;
use crate::hand_control::Shows;

const FRAME_S: f64 = 1.0 / 60.0;
const COMES: Duration = Duration::from_millis(180);
const GOES: Duration = Duration::from_millis(120);
const CHANGES: Duration = Duration::from_millis(120);
const TRAVELS: Duration = Duration::from_millis(240);
const RING_COMES: Duration = Duration::from_millis(360);
const DOT_COMES: Duration = Duration::from_millis(180);
/// The switch comes where the button that turns it off stood: the second press of a double one is not meant
/// for it.
const STAYS_OFF: Duration = Duration::from_millis(600);
/// A timer may fire a little early, and would then find the same.
const NOT_EARLY: Duration = Duration::from_millis(50);

/// Brings the person to a conversation, by the id its panel or terminal knows it by. The start of the app
/// lends it.
pub(crate) struct OpensTalk(pub(crate) Box<dyn Fn(&str) + Send + Sync>);

thread_local! {
    static STANDS: RefCell<Option<Control>> = const { RefCell::new(None) };
}

/// What the control needs of the app, whatever that runs in.
struct Host {
    desk: HandDesk,
    door: Door,
    opens_talk: Rc<dyn Fn(&str)>,
    hears_keys: Box<dyn Fn(bool)>,
}

/// Has the control on the screen for as long as the desk has something for it to show.
pub(crate) fn stands_by<R: Runtime>(app: &AppHandle<R>, desk: &HandDesk) {
    let (app, desk) = (app.clone(), desk.clone());
    let (mut controls, mut guides) = (desk.controls(), desk.guides());
    tauri::async_runtime::spawn(async move {
        loop {
            let (there, desk) = (app.clone(), desk.clone());
            controls.mark_unchanged();
            guides.mark_unchanged();
            let (shows, guide) = (controls.clone(), guides.clone());
            // Read as it is drawn: the desk may have said several things in one go. It fails only once the
            // event loop has ended.
            let follows = move || {
                let shows = shows.borrow().clone();
                let is_guide_open = guide.borrow().is_some();
                follows(&there, desk, shows, is_guide_open);
            };
            if app.run_on_main_thread(follows).is_err() {
                return;
            }
            let has_ended = match select(pin!(controls.changed()), pin!(guides.changed())).await {
                Either::Left((changed, _)) | Either::Right((changed, _)) => changed.is_err(),
            };
            if has_ended {
                return;
            }
        }
    });
}

fn follows<R: Runtime>(
    app: &AppHandle<R>,
    desk: HandDesk,
    shows: Option<Shows>,
    is_guide_open: bool,
) {
    let Some(shows) = shows else {
        with_control(Control::leaves);
        return;
    };
    if STANDS.with_borrow(Option::is_none)
        && let Some(mtm) = MainThreadMarker::new()
    {
        let control = Control::new(mtm, host(app, desk), shows.clone());
        STANDS.set(Some(control));
    }
    with_control(|control| control.follows(shows, is_guide_open));
}

fn host<R: Runtime>(app: &AppHandle<R>, desk: HandDesk) -> Host {
    let (opens, keys, told) = (app.clone(), app.clone(), desk.clone());
    Host {
        desk,
        door: app.state::<Door>().inner().clone(),
        opens_talk: Rc::new(move |conversation| {
            if let Some(opens) = opens.try_state::<OpensTalk>() {
                (opens.0)(conversation);
            }
        }),
        hears_keys: Box::new(move |hears| {
            if hears {
                told.control_has_keys(keys::are_heard(&keys, turns_by_keys));
            } else {
                keys::are_heard_no_more(&keys);
                told.control_has_keys(false);
            }
        }),
    }
}

/// Where it stands, for another window of Atlas to stand clear of: what that has left of `screen`.
pub(super) fn leaves_of(mtm: MainThreadMarker, screen: Bounds) -> Bounds {
    let stands = STANDS.with_borrow(|stands| {
        let control = stands.as_ref()?;
        let NSRect { origin, size } = control.stands_at;
        let high = NSScreen::screens(mtm).iter().next()?.frame().size.height;
        Some(Bounds {
            left: origin.x,
            top: high - origin.y - size.height,
            width: size.width,
            height: size.height,
        })
    });
    place::left_by(stands, screen)
}

fn with_control(does: impl FnOnce(&mut Control)) {
    STANDS.with_borrow_mut(|stands| {
        if let Some(control) = stands {
            does(control);
        }
    });
}

fn the_clock_went_on() {
    with_control(Control::says_what_is_now);
}

fn the_screen_changed() {
    with_control(Control::stands_where_it_belongs);
}

fn the_look_was_set() {
    with_control(Control::looks_as_the_person_set_it);
}

fn frame_passes() {
    let mut is_gone = false;
    with_control(|control| is_gone = control.moves());
    if is_gone {
        drop(STANDS.take());
    }
}

fn is_pressed(press: Press) {
    let opens = STANDS.with_borrow(|stands| {
        let control = stands.as_ref()?;
        let Host {
            desk,
            door,
            opens_talk,
            ..
        } = &control.host;
        match press {
            Press::TurnOff => desk.person_turns_off(door),
            Press::TurnOn => {
                if may_turn_on(control.off_since.map(|since| since.elapsed())) {
                    desk.person_turns_on(door);
                }
            }
            Press::AskPermission => desk.person_asks_for_permission(door),
            Press::OpenTalk => {
                return Some((Rc::clone(opens_talk), control.asking_conversation()?));
            }
        }
        None
    });
    // Once the control is free again: Atlas comes to the front, of which macOS tells it.
    if let Some((opens, conversation)) = opens {
        opens(&conversation);
    }
}

fn turns_by_keys() {
    let is_off = STANDS.with_borrow(|stands| {
        let shows = stands.as_ref().map(|control| &control.shows);
        shows.map(Shows::is_off)
    });
    match is_off {
        Some(true) => is_pressed(Press::TurnOn),
        Some(false) => is_pressed(Press::TurnOff),
        None => {}
    }
}

/// From one width to another, the right edge still.
struct Travel {
    fade: Fade,
    from: f64,
}

struct Control {
    mtm: MainThreadMarker,
    window: Retained<KeyPanel>,
    ground: Retained<PartView>,
    host: Host,
    language: Language,
    palette: Palette,
    shows: Shows,
    is_guide_open: bool,
    told_at: Instant,
    /// When it turned off in front of the person.
    off_since: Option<Instant>,
    layout: Layout,
    drawn: Drawn,
    /// What it said before, on its way out.
    before: Option<Drawn>,
    /// Where it stands once nothing travels.
    stands_at: NSRect,
    is_in_full_screen: bool,
    is_leaving: bool,
    window_fades: Option<Fade>,
    words_fade: Option<Fade>,
    ring_fades: Option<Fade>,
    dot_fades: Option<Fade>,
    knob_turns: Option<Fade>,
    travels: Option<Travel>,
    frames: Option<Timer>,
    /// Until what it says by the clock is another thing.
    next: Option<Timer>,
    _arrangement: Arrangement,
}

impl Control {
    fn new(mtm: MainThreadMarker, host: Host, shows: Shows) -> Self {
        let palette = Palette::of_the_person();
        let language = language();
        let window = floating_window(mtm);
        let ground = PartView::new(
            mtm,
            NSRect::ZERO,
            move |bounds| draw_ground(bounds, palette),
            |_| {},
        );
        window.setContentView(Some(&ground));
        window.setAllowsToolTipsWhenApplicationIsInactive(true);
        let name = NSString::from_str(Phrase::Control.in_(language));
        window.setTitle(&name);
        window.setAccessibilityLabel(Some(&name));
        let layout = laid_out(&shows, Now::default(), language);
        let drawn = drawn(mtm, &layout, palette, language, is_pressed);
        ground.addSubview(&drawn.holds);
        (host.hears_keys)(true);
        let is_in_full_screen = is_busy(&shows);
        window.setCollectionBehavior(in_each_space(is_in_full_screen));
        let mut control = Self {
            mtm,
            window,
            ground,
            host,
            language,
            palette,
            shows,
            is_guide_open: false,
            told_at: Instant::now(),
            off_since: None,
            layout,
            drawn,
            before: None,
            stands_at: NSRect::ZERO,
            is_in_full_screen,
            is_leaving: false,
            window_fades: None,
            words_fade: None,
            ring_fades: None,
            dot_fades: None,
            knob_turns: None,
            travels: None,
            frames: None,
            next: None,
            _arrangement: Arrangement::watch(mtm, the_screen_changed, the_look_was_set),
        };
        control.stands_where_it_belongs();
        control.window.orderFrontRegardless();
        control.fades_window(COMES);
        control
    }

    fn follows(&mut self, shows: Shows, is_guide_open: bool) {
        if self.is_leaving {
            self.is_leaving = false;
            (self.host.hears_keys)(true);
            self.fades_window(COMES);
        }
        self.is_guide_open = is_guide_open;
        if self.shows == shows {
            self.says_what_is_now();
        } else {
            let says_more = is_told_aloud(&self.shows, &shows);
            let was_off = std::mem::replace(&mut self.shows, shows).is_off();
            if !was_off && self.shows.is_off() {
                self.off_since = Some(Instant::now());
            }
            self.told_at = Instant::now();
            self.joins_full_screen(is_busy(&self.shows));
            self.says_what_is_now();
            if says_more {
                announce(self.mtm, &self.layout.spoken);
            }
        }
    }

    fn says_what_is_now(&mut self) {
        let shown_for = self.told_at.elapsed();
        let (now, holds) = now(&self.shows, shown_for, now_ms(), self.is_guide_open);
        self.next = holds.map(|holds| {
            let after = (holds + NOT_EARLY).as_secs_f64();
            Timer::every(self.mtm, after, the_clock_went_on)
        });
        let layout = laid_out(&self.shows, now, self.language);
        if layout != self.layout {
            self.becomes(layout);
        }
    }

    /// Words of a new step change at once; what is another thing moves.
    fn becomes(&mut self, layout: Layout) {
        let was = std::mem::replace(&mut self.layout, layout);
        let new = drawn(
            self.mtm,
            &self.layout,
            self.palette,
            self.language,
            is_pressed,
        );
        self.ground.addSubview(&new.holds);
        let before = std::mem::replace(&mut self.drawn, new);
        if let Some(older) = self.before.take() {
            older.holds.removeFromSuperview();
        }
        let is_the_same_thing = was.lead == self.layout.lead
            && was.ring == self.layout.ring
            && was.dot == self.layout.dot
            && was.acts == self.layout.acts;
        if is_the_same_thing {
            before.holds.removeFromSuperview();
        } else {
            self.before = Some(before);
            self.words_fade = Some(Fade::begins(CHANGES));
        }
        let is_still = wants_no_motion();
        let turns = matches!(self.layout.acts, Acts::Switch { .. }) && was.acts != self.layout.acts;
        self.knob_turns = (turns && !is_still).then(|| Fade::begins(CHANGES));
        let gets = |is_new: bool, lasts| {
            let lasts = if is_still { CHANGES } else { lasts };
            is_new.then(|| Fade::begins(lasts))
        };
        self.ring_fades = gets(was.ring.is_none() && self.layout.ring.is_some(), RING_COMES);
        self.dot_fades = gets(was.dot.is_none() && self.layout.dot.is_some(), DOT_COMES);
        let from = self.window.frame().size.width;
        let is_as_wide = from.to_bits() == self.layout.width.to_bits();
        self.travels = (!is_as_wide && !is_still).then(|| Travel {
            fade: Fade::begins(TRAVELS),
            from,
        });
        self.stands_where_it_belongs();
        self.frames = Some(Timer::every(self.mtm, FRAME_S, frame_passes));
        self.moves();
    }

    /// On the screen whose menu bar the person uses.
    fn stands_where_it_belongs(&mut self) {
        let screen = NSScreen::mainScreen(self.mtm);
        let Some(screen) = screen.or_else(|| NSScreen::screens(self.mtm).iter().next()) else {
            return;
        };
        self.stands_at = place::frame(screen.visibleFrame(), self.layout.width);
        self.is_as_wide_as_now();
    }

    fn is_as_wide_as_now(&self) {
        let width = self.travels.as_ref().map_or(self.layout.width, |travel| {
            let share = settles(travel.fade.share());
            (self.layout.width - travel.from).mul_add(share, travel.from)
        });
        let mut frame = self.stands_at;
        frame.origin.x += frame.size.width - width;
        frame.size.width = width;
        if self.window.frame() != frame {
            self.window.setFrame_display(frame, false);
            self.ground.setNeedsDisplay(true);
            self.window.invalidateShadow();
        }
        let shown = [Some(&self.drawn), self.before.as_ref()];
        for drawn in shown.into_iter().flatten() {
            let its = drawn.holds.frame().size.width;
            drawn.holds.setFrameOrigin(NSPoint::new(width - its, 0.0));
        }
    }

    /// `true` once it is gone for good.
    fn moves(&mut self) -> bool {
        let share = |fade: &mut Option<Fade>| {
            let share = fade.as_ref().map_or(1.0, Fade::share);
            fade.take_if(|_| share >= 1.0);
            share
        };
        let comes = share(&mut self.words_fade);
        self.drawn.holds.setAlphaValue(comes);
        if comes >= 1.0 {
            if let Some(before) = self.before.take() {
                before.holds.removeFromSuperview();
            }
        } else if let Some(before) = &self.before {
            before.holds.setAlphaValue(1.0 - comes);
        }
        let (ring, dot) = (share(&mut self.ring_fades), share(&mut self.dot_fades));
        for (part, seen) in [(&self.drawn.ring, ring), (&self.drawn.dot, dot)] {
            if let Some(part) = part {
                part.setAlphaValue(seen);
            }
        }
        let turned = share(&mut self.knob_turns);
        if self.drawn.turned.replace(turned).to_bits() != turned.to_bits() {
            self.drawn.acts.setNeedsDisplay(true);
        }
        self.is_as_wide_as_now();
        self.travels.take_if(|travel| travel.fade.share() >= 1.0);
        let seen = share(&mut self.window_fades);
        self.window
            .setAlphaValue(if self.is_leaving { 1.0 - seen } else { seen });
        let fades = [
            &self.words_fade,
            &self.ring_fades,
            &self.dot_fades,
            &self.knob_turns,
            &self.window_fades,
        ];
        if self.travels.is_some() || fades.iter().any(|fade| fade.is_some()) {
            return false;
        }
        self.frames = None;
        self.is_as_wide_as_now();
        if self.is_leaving {
            self.window.orderOut(None);
        }
        self.is_leaving
    }

    fn fades_window(&mut self, lasts: Duration) {
        self.window_fades = Some(Fade::begins(lasts));
        self.frames = Some(Timer::every(self.mtm, FRAME_S, frame_passes));
    }

    fn leaves(&mut self) {
        if !std::mem::replace(&mut self.is_leaving, true) {
            self.next = None;
            (self.host.hears_keys)(false);
            self.fades_window(GOES);
        }
    }

    /// Over an app in full screen it is only there while an agent works or waits.
    fn joins_full_screen(&mut self, joins: bool) {
        if std::mem::replace(&mut self.is_in_full_screen, joins) == joins {
            return;
        }
        // macOS sorts a window into its Spaces as it comes on the screen.
        self.window.orderOut(None);
        self.window.setCollectionBehavior(in_each_space(joins));
        self.window.orderFrontRegardless();
    }

    fn looks_as_the_person_set_it(&mut self) {
        let palette = Palette::of_the_person();
        if palette == self.palette {
            return;
        }
        self.palette = palette;
        let ground = PartView::new(
            self.mtm,
            NSRect::ZERO,
            move |bounds| draw_ground(bounds, palette),
            |_| {},
        );
        self.window.setContentView(Some(&ground));
        self.ground = ground;
        self.before = None;
        self.drawn = drawn(self.mtm, &self.layout, palette, self.language, is_pressed);
        self.ground.addSubview(&self.drawn.holds);
        self.moves();
    }

    fn asking_conversation(&self) -> Option<String> {
        match &self.shows {
            Shows::Asks { conversation, .. } => Some(conversation.clone()),
            _ => None,
        }
    }
}

fn laid_out(shows: &Shows, now: Now, language: Language) -> Layout {
    let setting = Setting {
        language,
        width: &drawing::width,
        now,
    };
    layout(shows, &setting)
}

/// An agent works in an app or waits to.
const fn is_busy(shows: &Shows) -> bool {
    match shows {
        Shows::AtRest | Shows::Off { .. } => false,
        Shows::NeedsPermission { is_waited_for } => *is_waited_for,
        Shows::Works { .. }
        | Shows::Stops { .. }
        | Shows::WaitsForFront { .. }
        | Shows::Asks { .. } => true,
    }
}

/// Whoever does not see it hears that it was turned, and what waits for them; not each step.
fn is_told_aloud(before: &Shows, now: &Shows) -> bool {
    let is_another = std::mem::discriminant(before) != std::mem::discriminant(now);
    let was_off = before.is_off();
    let waits = |shows: &Shows| match shows {
        Shows::Works { waits, .. } => *waits,
        _ => None,
    };
    let waits_now = waits(now).is_some() && waits(now) != waits(before);
    waits_now
        || is_another
            && match now {
                Shows::Off { .. } | Shows::Asks { .. } | Shows::NeedsPermission { .. } => true,
                _ => was_off,
            }
}

fn may_turn_on(off_for: Option<Duration>) -> bool {
    off_for.is_none_or(|off_for| off_for >= STAYS_OFF)
}

/// Fast at first, then it settles.
fn settles(share: f64) -> f64 {
    1.0 - (1.0 - share).powi(3)
}

fn now_ms() -> i64 {
    let since = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH);
    since.map_or(0, |since| {
        i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
    })
}

/// What moves by itself in what stands there.
struct Drawn {
    holds: Retained<PartView>,
    ring: Option<Retained<PartView>>,
    dot: Option<Retained<PartView>>,
    acts: Retained<PartView>,
    /// How far the knob of the switch is on its way.
    turned: Rc<Cell<f64>>,
}

/// A view for each part, read in the order in which they stand.
fn drawn(
    mtm: MainThreadMarker,
    layout: &Layout,
    palette: Palette,
    language: Language,
    presses: fn(Press),
) -> Drawn {
    let whole = NSRect::new(NSPoint::ZERO, NSSize::new(layout.width, HIGH));
    let holds = PartView::new(mtm, whole, |_| {}, |_| {});
    holds.setAutoresizingMask(NSAutoresizingMaskOptions::empty());
    // The light of the ring goes out beyond the icon, so each part has the whole to draw in.
    let ring = layout.ring.map(|frame| {
        let ring = PartView::new(mtm, whole, move |_| drawing::draw_ring(frame), |_| {});
        holds.addSubview(&ring);
        ring
    });
    let (row_frame, row_presses) = match layout.row {
        Some((frame, press)) => (
            frame,
            Some(Box::new(move || presses(press)) as Box<dyn Fn()>),
        ),
        None => (whole, None),
    };
    let read_as = if row_presses.is_some() {
        ReadAs::Button
    } else {
        ReadAs::Text
    };
    let (lead, words, is_row) = (layout.lead.clone(), layout.words.clone(), layout.row);
    let draws = move |touched| {
        if let Some((frame, _)) = is_row {
            drawing::draw_row(frame, touched);
        }
        drawing::draw_lead(&lead, palette);
        for words in &words {
            drawing::draw_words_of(words, palette);
        }
    };
    let row = part_view(mtm, row_frame, draws, row_presses);
    let help = layout.row.map(|_| Phrase::OpensTalk.in_(language));
    row.is_read(read_as, &layout.spoken, help);
    holds.addSubview(&row);
    let dot = layout.dot.map(|frame| {
        let dot = PartView::new(mtm, whole, move |_| drawing::draw_dot(frame), |_| {});
        holds.addSubview(&dot);
        dot
    });
    let turned = Rc::new(Cell::new(1.0));
    let (shares, kind, frame) = (Rc::clone(&turned), layout.acts.clone(), layout.acts_frame);
    let press = layout.presses;
    let acts = part_view(
        mtm,
        frame,
        move |touched| drawing::draw_acts(&kind, frame, shares.get(), touched, palette),
        Some(Box::new(move || presses(press))),
    );
    let hint = (press == Press::TurnOff).then(|| Phrase::StopsAll.in_(language));
    match &layout.acts {
        Acts::Switch { is_on } => {
            let name = Phrase::Control.in_(language);
            acts.is_read(ReadAs::Switch { is_on: *is_on }, name, hint);
        }
        Acts::Button { words, .. } => acts.is_read(ReadAs::Button, words, hint),
    }
    acts.says_beside_the_pointer(hint);
    holds.addSubview(&acts);
    holds.is_read_as(&[row, acts.clone()]);
    Drawn {
        holds,
        ring,
        dot,
        acts,
        turned,
    }
}

#[cfg(test)]
mod tests {
    use super::rendered_tests::app;
    use super::*;
    use crate::hand_control::Waits;

    #[test]
    fn what_waits_and_each_turn_is_read_aloud_and_a_step_is_not() {
        let notes = app("Notes", "/Notes.app");
        let works_while = |last_act_ms, waits| Shows::Works {
            app: notes.clone(),
            others: Vec::new(),
            did: crate::hand_control::Did::Nothing,
            last_act_ms,
            waits,
        };
        let works = |last_act_ms| works_while(last_act_ms, None);
        let one_asks = |last_act_ms| works_while(last_act_ms, Some(Waits::Answer));
        let asks = Shows::Asks {
            app: notes.clone(),
            conversation: String::new(),
        };
        let off = |is_kept| Shows::Off {
            is_kept,
            stopped: None,
            did_not_turn_on: false,
        };
        assert!(is_told_aloud(&works(0), &asks));
        assert!(is_told_aloud(&works(0), &off(None)));
        assert!(is_told_aloud(&off(None), &Shows::AtRest));
        assert!(!is_told_aloud(&off(None), &off(Some(true))));
        assert!(!is_told_aloud(&works(0), &works(1)));
        assert!(!is_told_aloud(&Shows::AtRest, &works(0)));
        assert!(is_told_aloud(&works(0), &one_asks(0)));
        assert!(!is_told_aloud(&one_asks(0), &one_asks(1)));
    }

    #[test]
    fn over_an_app_in_full_screen_it_is_there_only_for_an_agent() {
        assert!(!is_busy(&Shows::AtRest));
        for is_waited_for in [false, true] {
            let needs = Shows::NeedsPermission { is_waited_for };
            assert_eq!(is_busy(&needs), is_waited_for);
        }
    }

    #[test]
    fn the_second_press_of_a_double_one_does_not_turn_it_on_again() {
        assert!(!may_turn_on(Some(Duration::from_millis(250))));
        assert!(may_turn_on(Some(STAYS_OFF)));
        assert!(may_turn_on(None), "it was off before the control came");
    }
}
