//! The small window at the edge of the screen that says whether agents may use this Mac's apps and what
//! they do in one, and turns that off. The desk of the hand says what it shows; `words` says it, `layout`
//! where everything in it is.

mod drawing;
mod layout;
#[cfg(test)]
mod rendered_tests;
mod words;

use std::cell::Cell;
use std::rc::Rc;

use objc2::rc::Retained;
use objc2_app_kit::NSAutoresizingMaskOptions;
use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSSize};

use self::layout::{Acts, HIGH, Layout, Press};
use self::words::Phrase;
use super::dark_panel::{Palette, part_view};
use super::system_calls::macos::panel::{PartView, ReadAs};
use super::tray::Language;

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
