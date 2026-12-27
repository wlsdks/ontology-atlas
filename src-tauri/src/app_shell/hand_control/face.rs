//! The views of the control on their ground, and how one state becomes the next. The button is a view of its
//! own beside the rest and stays while it is the same button: a press on it that began before the words
//! around it changed still ends on it.

use std::cell::Cell;
use std::rc::Rc;
use std::time::{Duration, Instant};

use objc2::rc::Retained;
use objc2_app_kit::{NSAutoresizingMaskOptions, NSWindowOrderingMode};
use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSSize};

use super::drawing;
use super::layout::{Acts, HIGH, Layout, Press};
use super::words::Phrase;
use crate::app_shell::dark_panel::{Fade, Palette, draw_ground, part_view};
use crate::app_shell::paint::wants_no_motion;
use crate::app_shell::system_calls::macos::panel::{PartView, ReadAs};
use crate::app_shell::tray::Language;

const CHANGES: Duration = Duration::from_millis(120);
const RING_COMES: Duration = Duration::from_millis(360);
const DOT_COMES: Duration = Duration::from_millis(180);
/// The end of a press may never be told, as where the window leaves the screen meanwhile.
const HELD_AT_MOST: Duration = Duration::from_secs(10);

pub(super) struct Face {
    mtm: MainThreadMarker,
    language: Language,
    palette: Palette,
    presses: fn(Press),
    pub(super) ground: Retained<PartView>,
    layout: Layout,
    around: Around,
    button: Button,
    /// What it said before, on its way out, and the button if that is another now.
    before: Option<(Around, Option<Button>)>,
    /// Buttons that are others by now and still held, unseen, since when: a press ends as what it began on.
    held: Vec<(Button, Instant)>,
    words_fade: Option<Fade>,
    button_fades: Option<Fade>,
    ring_fades: Option<Fade>,
    dot_fades: Option<Fade>,
    knob_turns: Option<Fade>,
}

/// The icon and the words.
struct Around {
    holds: Retained<PartView>,
    row: Retained<PartView>,
    ring: Option<Retained<PartView>>,
    dot: Option<Retained<PartView>>,
}

struct Button {
    view: Retained<PartView>,
    from_the_right: f64,
    /// How far the knob of the switch is on its way.
    turned: Rc<Cell<f64>>,
}

impl Face {
    pub(super) fn new(
        mtm: MainThreadMarker,
        layout: Layout,
        palette: Palette,
        language: Language,
        presses: fn(Press),
    ) -> Self {
        let ground = PartView::new(
            mtm,
            NSRect::ZERO,
            move |bounds| draw_ground(bounds, palette),
            |_| {},
        );
        let around = around(mtm, &layout, palette, language, presses);
        let button = button(mtm, &layout, palette, language, presses);
        ground.addSubview(&around.holds);
        ground.addSubview(&button.view);
        let face = Self {
            mtm,
            language,
            palette,
            presses,
            ground,
            layout,
            around,
            button,
            before: None,
            held: Vec::new(),
            words_fade: None,
            button_fades: None,
            ring_fades: None,
            dot_fades: None,
            knob_turns: None,
        };
        face.is_read();
        face
    }

    pub(super) const fn layout(&self) -> &Layout {
        &self.layout
    }

    /// Words of a new step change at once; what is another thing moves.
    pub(super) fn becomes(&mut self, layout: Layout) {
        let was = std::mem::replace(&mut self.layout, layout);
        self.lets_go_of_what_was_before();
        let now = &self.layout;
        let (mtm, palette) = (self.mtm, self.palette);
        let around = around(mtm, now, palette, self.language, self.presses);
        let before = std::mem::replace(&mut self.around, around);
        let is_same_button = was.acts == now.acts && was.presses == now.presses;
        let other_button = if is_same_button {
            self.ground.addSubview_positioned_relativeTo(
                &self.around.holds,
                NSWindowOrderingMode::Below,
                Some(&self.button.view),
            );
            None
        } else {
            let button = button(mtm, now, palette, self.language, self.presses);
            self.ground.addSubview(&self.around.holds);
            self.ground.addSubview(&button.view);
            self.button_fades = Some(Fade::begins(CHANGES));
            Some(std::mem::replace(&mut self.button, button))
        };
        let is_the_same_thing =
            is_same_button && was.lead == now.lead && was.ring == now.ring && was.dot == now.dot;
        if is_the_same_thing {
            before.holds.removeFromSuperview();
        } else {
            self.before = Some((before, other_button));
            self.words_fade = Some(Fade::begins(CHANGES));
        }
        let is_still = wants_no_motion();
        let turns = matches!(now.acts, Acts::Switch { .. }) && was.acts != now.acts;
        self.knob_turns = (turns && !is_still).then(|| Fade::begins(CHANGES));
        let gets = |is_new: bool, lasts| {
            let lasts = if is_still { CHANGES } else { lasts };
            is_new.then(|| Fade::begins(lasts))
        };
        self.ring_fades = gets(was.ring.is_none() && now.ring.is_some(), RING_COMES);
        self.dot_fades = gets(was.dot.is_none() && now.dot.is_some(), DOT_COMES);
        self.is_read();
    }

    /// Everything keeps its distance from the right edge of a window `width` wide.
    pub(super) fn stands_in(&self, width: f64) {
        let before = self.before.iter().map(|(around, _)| around);
        for Around { holds, .. } in std::iter::once(&self.around).chain(before) {
            holds.setFrameOrigin(NSPoint::new(width - holds.frame().size.width, 0.0));
        }
        let before = self.before.iter().filter_map(|(_, button)| button.as_ref());
        let before = before.chain(self.held.iter().map(|(button, _)| button));
        for button in std::iter::once(&self.button).chain(before) {
            let top = button.view.frame().origin.y;
            let left = width - button.from_the_right;
            button.view.setFrameOrigin(NSPoint::new(left, top));
        }
    }

    /// One frame of what is on its way. `true` while anything is.
    pub(super) fn moves(&mut self) -> bool {
        let comes = share(&mut self.words_fade);
        let button_comes = share(&mut self.button_fades);
        self.around.holds.setAlphaValue(comes);
        self.button.view.setAlphaValue(button_comes);
        if let Some((around, button)) = &self.before {
            around.holds.setAlphaValue(1.0 - comes);
            if let Some(button) = button {
                button.view.setAlphaValue(1.0 - button_comes);
            }
        }
        if comes >= 1.0 {
            self.lets_go_of_what_was_before();
        }
        let is_over = |held: &mut (Button, Instant)| {
            !held.0.view.is_held() || held.1.elapsed() >= HELD_AT_MOST
        };
        for (button, _) in self.held.extract_if(.., is_over) {
            button.view.removeFromSuperview();
        }
        let (ring, dot) = (share(&mut self.ring_fades), share(&mut self.dot_fades));
        for (part, seen) in [(&self.around.ring, ring), (&self.around.dot, dot)] {
            if let Some(part) = part {
                part.setAlphaValue(seen);
            }
        }
        let turned = share(&mut self.knob_turns);
        if self.button.turned.replace(turned).to_bits() != turned.to_bits() {
            self.button.view.setNeedsDisplay(true);
        }
        let fades = [
            &self.words_fade,
            &self.button_fades,
            &self.ring_fades,
            &self.dot_fades,
            &self.knob_turns,
        ];
        !self.held.is_empty() || fades.iter().any(|fade| fade.is_some())
    }

    fn lets_go_of_what_was_before(&mut self) {
        let Some((around, button)) = self.before.take() else {
            return;
        };
        around.holds.removeFromSuperview();
        let Some(button) = button else {
            return;
        };
        if button.view.is_held() {
            button.view.setAlphaValue(0.0);
            self.held.push((button, Instant::now()));
        } else {
            button.view.removeFromSuperview();
        }
    }

    fn is_read(&self) {
        let parts = [self.around.row.clone(), self.button.view.clone()];
        self.ground.is_read_as(&parts);
    }
}

/// How far it is, and gone once it is there.
pub(super) fn share(fade: &mut Option<Fade>) -> f64 {
    let share = fade.as_ref().map_or(1.0, Fade::share);
    fade.take_if(|_| share >= 1.0);
    share
}

/// A view for each part, so that each moves by itself.
fn around(
    mtm: MainThreadMarker,
    layout: &Layout,
    palette: Palette,
    language: Language,
    presses: fn(Press),
) -> Around {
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
    Around {
        holds,
        row,
        ring,
        dot,
    }
}

fn button(
    mtm: MainThreadMarker,
    layout: &Layout,
    palette: Palette,
    language: Language,
    presses: fn(Press),
) -> Button {
    let turned = Rc::new(Cell::new(1.0));
    let (shares, kind, frame) = (Rc::clone(&turned), layout.acts.clone(), layout.acts_frame);
    let press = layout.presses;
    let view = part_view(
        mtm,
        frame,
        move |touched| drawing::draw_acts(&kind, frame, shares.get(), touched, palette),
        Some(Box::new(move || presses(press))),
    );
    let hint = (press == Press::TurnOff).then(|| Phrase::StopsAll.in_(language));
    match &layout.acts {
        Acts::Switch { is_on } => {
            let name = Phrase::Control.in_(language);
            view.is_read(ReadAs::Switch { is_on: *is_on }, name, hint);
        }
        Acts::Button { words, .. } => view.is_read(ReadAs::Button, words, hint),
    }
    view.says_beside_the_pointer(hint);
    Button {
        view,
        from_the_right: layout.width - frame.origin.x,
        turned,
    }
}

#[cfg(test)]
mod tests {
    use objc2_app_kit::{NSEvent, NSEventModifierFlags, NSEventType, NSView};

    use super::super::laid_out;
    use super::super::rendered_tests::app;
    use super::super::timing::Now;
    use super::*;
    use crate::app_shell::system_calls::macos::panel::as_if_on_the_main_thread;
    use crate::hand_control::{Act, Did, Shows, Step, Waits};

    thread_local! {
        static PRESSED: Cell<Option<Press>> = const { Cell::new(None) };
    }

    fn step(on: &str, waits: Option<Waits>) -> Layout {
        let shows = Shows::Works {
            app: app("Notes", "/System/Applications/Notes.app"),
            others: Vec::new(),
            did: Did::Step(Step {
                act: Act::Press,
                on: on.to_owned(),
            }),
            last_act_ms: 0,
            waits,
        };
        laid_out(&shows, Now::default(), Language::English)
    }

    fn pointer(kind: NSEventType, at: NSPoint) -> Retained<NSEvent> {
        let none = NSEventModifierFlags::empty();
        NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
            kind, at, none, 0.0, 0, None, 0, 1, 1.0,
        )
        .expect("an event")
    }

    #[test]
    fn a_press_on_off_that_began_before_a_new_step_still_turns_it_off() {
        as_if_on_the_main_thread(|mtm| {
            let palette = Palette::of(false);
            let presses = |press| PRESSED.set(Some(press));
            let first = step("Send", None);
            let size = NSSize::new(first.width, HIGH);
            let mut face = Face::new(mtm, first, palette, Language::English, presses);
            face.ground.setFrameSize(size);
            face.stands_in(size.width);
            let NSRect { origin, size: wide } = face.layout.acts_frame;
            let middle = NSPoint::new(origin.x + wide.width / 2.0, origin.y + wide.height / 2.0);
            let at = face.ground.convertPoint_toView(middle, None);
            let under = |face: &Face| -> Retained<NSView> {
                face.ground.hitTest(at).expect("something is there")
            };
            let held = under(&face);
            held.mouseDown(&pointer(NSEventType::LeftMouseDown, at));
            // Another step, and an agent that asks: the words and the icon change, the button does not.
            for next in [step("Save", None), step("Save", Some(Waits::Answer))] {
                face.becomes(next);
                face.moves();
                face.stands_in(size.width);
                assert_eq!(under(&face), held, "it is still the one under the pointer");
            }
            assert_eq!(PRESSED.get(), None);
            held.mouseUp(&pointer(NSEventType::LeftMouseUp, at));
            assert_eq!(PRESSED.take(), Some(Press::TurnOff));
        });
    }

    #[test]
    fn a_press_on_the_switch_while_it_was_on_is_off_though_a_button_took_its_place() {
        as_if_on_the_main_thread(|mtm| {
            let palette = Palette::of(false);
            let presses = |press| PRESSED.set(Some(press));
            let rest = laid_out(&Shows::AtRest, Now::default(), Language::English);
            let narrow = rest.width;
            let mut face = Face::new(mtm, rest, palette, Language::English, presses);
            face.ground.setFrameSize(NSSize::new(narrow, HIGH));
            face.stands_in(narrow);
            let NSRect { origin, size } = face.layout.acts_frame;
            let mut at = NSPoint::new(origin.x + size.width / 2.0, origin.y + size.height / 2.0);
            let held = face.ground.hitTest(at).expect("the switch");
            held.mouseDown(&pointer(NSEventType::LeftMouseDown, at));

            let works = step("Send", None);
            let wide = works.width;
            face.becomes(works);
            face.ground.setFrameSize(NSSize::new(wide, HIGH));
            // The window grew to the left.
            at.x += wide - narrow;
            std::thread::sleep(CHANGES + Duration::from_millis(20));
            assert!(face.moves(), "it is still held");
            face.stands_in(wide);
            assert!(face.ground.subviews().containsObject(&held));
            assert_ne!(face.ground.hitTest(at).expect("the button"), held);
            held.mouseUp(&pointer(NSEventType::LeftMouseUp, at));
            assert_eq!(PRESSED.take(), Some(Press::TurnOff));
            face.moves();
            assert!(!face.ground.subviews().containsObject(&held));
        });
    }
}
