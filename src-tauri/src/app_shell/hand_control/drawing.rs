//! One part of the control drawn into its view, in the measure of the whole.

use std::path::Path;

use objc2::rc::Retained;
use objc2_app_kit::{NSFont, NSImage, NSWorkspace};
use objc2_foundation::{NSRect, NSString};

use super::layout::{Acts, Ink, Lead, Words};
use crate::app_shell::dark_panel::{
    FIRST, FOURTH, GROUND, IVORY, ON_IVORY, Palette, SECOND, Touched, image, wash,
};
use crate::app_shell::paint::{Colour, black, fill, inset, rect, rounded, stroke, white};
use crate::app_shell::system_calls::macos::panel::{draw_words, system_font, words_size};

const SIZE: f64 = 13.0;
const BUTTON_CORNER: f64 = 6.0;
const ROW_CORNER: f64 = 9.0;
const KNOB: f64 = 18.0;
const KNOB_INSET: f64 = 3.0;
const AMBER: Colour = Colour(0xF4, 0xB7, 0x31, 1.0);
/// The hand's own violet, as the light round the app it works in.
const DEEP: Colour = Colour(87, 31, 230, 1.0);
const VIOLET: Colour = Colour(140, 84, 255, 1.0);
const LIGHT: Colour = Colour(186, 148, 255, 1.0);
/// Thin rings, each wider and fainter than the one before: the light goes out over ten points.
const GLOWS: u8 = 8;

pub(super) fn width(words: &str, is_strong: bool) -> f64 {
    words_size(words, &font(is_strong)).width
}

fn font(is_strong: bool) -> Retained<NSFont> {
    // Even figures: a time that counts on does not push the words after it.
    system_font(SIZE, is_strong, true)
}

/// Under the icon and the words where they are one place to press.
pub(super) fn draw_row(frame: NSRect, touched: Touched) {
    fill(frame, ROW_CORNER, wash(touched));
}

pub(super) fn draw_lead(lead: &Lead, palette: Palette) {
    match lead {
        Lead::Pointer { frame, ink } => {
            if let Some(pointer) = pointer(colour(*ink, palette)) {
                pointer.drawInRect(*frame);
            }
        }
        Lead::App { frame, place } => icon(place).drawInRect(*frame),
    }
}

fn icon(place: &Path) -> Retained<NSImage> {
    NSWorkspace::sharedWorkspace().iconForFile(&NSString::from_str(&place.to_string_lossy()))
}

/// The pointer the hand moves, as it is drawn on the screen.
fn pointer(colour: Colour) -> Option<Retained<NSImage>> {
    let svg = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="{}" stroke-width="1.5" stroke-linejoin="round"><path d="M5 3.2 15.8 12.4c.7.6.3 1.5-.6 1.6l-3.6.3c-.6 0-1.1.3-1.5.8l-2.2 2.5c-.6.6-1.6.3-1.6-.6L4 4c0-.9.4-1.3 1-.8Z"/></svg>"#,
        colour.hex()
    );
    image(svg.as_bytes())
}

pub(super) fn draw_ring(frame: NSRect) {
    let corner = frame.size.width * 0.28;
    for step in 0..GLOWS {
        let by = f64::from(step) + 0.5;
        let left = 1.0 - by / f64::from(GLOWS);
        let Colour(red, green, blue, _) = VIOLET;
        let glow = Colour(red, green, blue, 0.26 * left * left);
        stroke(&rounded(inset(frame, -by), corner + by), 1.0, glow);
    }
    if let Some(ring) = ring() {
        ring.drawInRect(frame);
    }
}

fn ring() -> Option<Retained<NSImage>> {
    let (deep, violet, light) = (DEEP.hex(), VIOLET.hex(), LIGHT.hex());
    let svg = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{deep}"/><stop offset=".45" stop-color="{violet}"/><stop offset="1" stop-color="{light}"/></linearGradient></defs><rect x="1" y="1" width="30" height="30" rx="7.96" fill="none" stroke="url(#g)" stroke-width="2"/></svg>"#
    );
    image(svg.as_bytes())
}

pub(super) fn draw_dot(frame: NSRect) {
    let round = frame.size.width / 2.0;
    fill(frame, round, GROUND);
    fill(inset(frame, 2.0), round - 2.0, AMBER);
}

pub(super) fn draw_words_of(words: &Words, palette: Palette) {
    let ink = colour(words.ink, palette).shown();
    draw_words(&words.text, words.frame, &font(words.is_strong), &ink);
}

/// `turned` is how far the knob is on its way to where it belongs.
pub(super) fn draw_acts(
    acts: &Acts,
    frame: NSRect,
    turned: f64,
    touched: Touched,
    palette: Palette,
) {
    match acts {
        Acts::Switch { is_on } => {
            let round = frame.size.height / 2.0;
            let on = if *is_on { turned } else { 1.0 - turned };
            fill(frame, round, white(0.14));
            let Colour(red, green, blue, _) = IVORY;
            fill(frame, round, Colour(red, green, blue, on));
            let travels = 2.0f64.mul_add(-KNOB_INSET, frame.size.width) - KNOB;
            let left = travels.mul_add(on, frame.origin.x + KNOB_INSET);
            let knob = rect(left, frame.origin.y + KNOB_INSET, KNOB, KNOB);
            fill(knob, KNOB / 2.0, palette.third);
            let Colour(red, green, blue, _) = ON_IVORY;
            fill(knob, KNOB / 2.0, Colour(red, green, blue, on));
            fill(frame, round, over(*is_on, touched));
            if palette.has_edges {
                stroke(&rounded(inset(frame, 0.5), round - 0.5), 1.0, palette.edge);
            }
        }
        Acts::Button { words, is_filled } => {
            if *is_filled {
                fill(frame, BUTTON_CORNER, IVORY);
            } else {
                let edge = rounded(inset(frame, 0.5), BUTTON_CORNER - 0.5);
                stroke(&edge, 1.0, palette.edge);
            }
            fill(frame, BUTTON_CORNER, over(*is_filled, touched));
            let ink = if *is_filled { ON_IVORY } else { FIRST };
            let wide = width(words, true);
            let mut middle = frame;
            middle.origin.x += (frame.size.width - wide) / 2.0;
            middle.size.width = wide;
            draw_words(words, middle, &font(true), &ink.shown());
        }
    }
}

/// What lies light on dark gets darker under the pointer, not lighter.
fn over(is_light: bool, touched: Touched) -> Colour {
    let Colour(_, _, _, share) = wash(touched);
    if is_light {
        black(share)
    } else {
        wash(touched)
    }
}

const fn colour(ink: Ink, palette: Palette) -> Colour {
    match ink {
        Ink::First => FIRST,
        Ink::Second => SECOND,
        Ink::Third => palette.third,
        Ink::Fourth if palette.has_edges => palette.third,
        Ink::Fourth => FOURTH,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn macos_reads_every_drawing() {
        assert!(pointer(crate::app_shell::dark_panel::THIRD).is_some());
        assert!(ring().is_some());
    }
}
