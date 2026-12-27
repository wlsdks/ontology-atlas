//! One part of the guide drawn into its view. Its ground is the app's own dark one, and holds no light of the
//! Mac's: the pictures in it are light, as System Settings beside it.

use objc2::AnyThread as _;
use objc2::rc::Retained;
use objc2_app_kit::{NSFont, NSImage, NSWorkspace};
use objc2_foundation::{NSData, NSRect};

use super::layout::{BUTTON_CORNER, Drawn, Glyph, Ink, Part, Press, Style, VIOLET};
use crate::app_shell::paint::{Colour, fill, inset, rect, rounded, stroke, white};
use crate::app_shell::system_calls::macos::panel::{draw_words, system_font, words_size};

const CORNER: f64 = 12.0;
const TILE_CORNER: f64 = 6.0;
const GROUND: Colour = Colour(0x12, 0x12, 0x11, 1.0);
const TILE: Colour = Colour(0x1B, 0x1B, 0x19, 1.0);
const FIRST: Colour = Colour(0xF3, 0xF2, 0xEE, 1.0);
const SECOND: Colour = Colour(0xD2, 0xD0, 0xC9, 1.0);
const THIRD: Colour = Colour(0xA4, 0xA2, 0x9B, 1.0);
const IVORY: Colour = Colour(0xE9, 0xE7, 0xE0, 1.0);
const ON_IVORY: Colour = Colour(0x14, 0x14, 0x13, 1.0);
const GREEN: Colour = Colour(0x32, 0xB9, 0x7D, 1.0);
const RING: f64 = 2.0;
const HALO: f64 = 3.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Palette {
    third: Colour,
    edge: Colour,
    line: Colour,
}

impl Palette {
    pub(super) fn of_the_person() -> Self {
        let workspace = NSWorkspace::sharedWorkspace();
        Self::of(workspace.accessibilityDisplayShouldIncreaseContrast())
    }

    pub(super) const fn of(more_contrast: bool) -> Self {
        if more_contrast {
            Self {
                third: SECOND,
                edge: SECOND,
                line: SECOND,
            }
        } else {
            Self {
                third: THIRD,
                edge: white(0.14),
                line: white(0.06),
            }
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) struct Touched {
    pub(super) is_over: bool,
    pub(super) is_held: bool,
}

pub(super) fn width(words: &str, style: Style) -> f64 {
    words_size(words, &font(style)).width
}

fn font(style: Style) -> Retained<NSFont> {
    system_font(style.size, style.is_strong, false)
}

pub(super) fn draw_ground(bounds: NSRect, palette: Palette) {
    fill(bounds, CORNER, GROUND);
    let edge = rounded(inset(bounds, 0.5), CORNER - 0.5);
    stroke(&edge, 1.0, palette.edge);
}

/// In the measure of the whole guide.
pub(super) fn draw(part: &Part, touched: Touched, palette: Palette) {
    if let Some(press) = part.press {
        let share = match touched {
            Touched { is_held: true, .. } => 0.16,
            Touched { is_over: true, .. } => 0.10,
            _ => 0.0,
        };
        fill(part.frame, BUTTON_CORNER, white(share));
        if press == Press::UseChosenApps {
            let edge = rounded(inset(part.frame, 0.5), BUTTON_CORNER - 0.5);
            stroke(&edge, 1.0, palette.edge);
        }
    }
    for drawn in &part.draws {
        draw_one(drawn, palette);
    }
}

fn draw_one(drawn: &Drawn, palette: Palette) {
    match drawn {
        Drawn::Words {
            words,
            frame,
            style,
            ink,
        } => {
            draw_words(words, *frame, &font(*style), &colour(*ink, palette).shown());
        }
        Drawn::Glyph { glyph, frame, ink } => {
            if let Some(image) = glyph_image(*glyph, colour(*ink, palette)) {
                image.drawInRect(*frame);
            }
        }
        Drawn::AppIcon(frame) => {
            if let Some(icon) = app_icon() {
                icon.drawInRect(*frame);
            }
        }
        Drawn::Filled {
            frame,
            corner,
            colour,
        } => fill(*frame, *corner, *colour),
        Drawn::Edged {
            frame,
            corner,
            colour,
        } => stroke(&rounded(inset(*frame, -0.25), *corner), 0.5, *colour),
        Drawn::Ringed { frame, corner } => {
            let around = |from: f64, wide: f64| {
                let by = from + wide / 2.0;
                rounded(inset(*frame, -by), corner + by)
            };
            let Colour(red, green, blue, _) = VIOLET;
            stroke(&around(RING, HALO), HALO, Colour(red, green, blue, 0.22));
            stroke(&around(0.0, RING), RING, VIOLET);
        }
        Drawn::Tile(frame) => {
            fill(*frame, TILE_CORNER, TILE);
            let edge = rounded(inset(*frame, 0.5), TILE_CORNER - 0.5);
            stroke(&edge, 1.0, palette.line);
        }
        Drawn::Switch(frame) => {
            let NSRect { origin, size } = *frame;
            fill(*frame, size.height / 2.0, IVORY);
            let knob = size.height - 4.0;
            let left = origin.x + size.width - 2.0 - knob;
            fill(rect(left, origin.y + 2.0, knob, knob), knob / 2.0, ON_IVORY);
        }
        Drawn::Hairline(frame) => fill(*frame, 0.0, palette.line),
    }
}

const fn colour(ink: Ink, palette: Palette) -> Colour {
    match ink {
        Ink::First => FIRST,
        Ink::Second => SECOND,
        Ink::Third => palette.third,
        Ink::Of(colour) => colour,
    }
}

fn app_icon() -> Option<Retained<NSImage>> {
    image(include_bytes!("../../../icons/128x128.png"))
}

fn glyph_image(glyph: Glyph, colour: Colour) -> Option<Retained<NSImage>> {
    let colour = if glyph == Glyph::Tick { GREEN } else { colour };
    image(svg(glyph).replace("currentColor", &colour.hex()).as_bytes())
}

fn image(bytes: &[u8]) -> Option<Retained<NSImage>> {
    NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(bytes))
}

fn svg(glyph: Glyph) -> String {
    let (wide, high, thick, path) = match glyph {
        Glyph::Plus => (16, 16, 1.6, "M8 3v10M3 8h10"),
        Glyph::Minus => (16, 16, 1.6, "M3 8h10"),
        Glyph::Close => (14, 14, 1.4, "M3 3l8 8M11 3l-8 8"),
        Glyph::Shield => (
            20,
            20,
            1.5,
            "M10 2.5 16 5v4.5c0 3.8-2.5 6.5-6 8-3.5-1.5-6-4.2-6-8V5l6-2.5ZM7.5 10l2 2 3.2-3.8",
        ),
        Glyph::Lock => (
            20,
            20,
            1.5,
            "M6.5 9h7a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2ZM7 9V6.5a3 3 0 0 1 6 0V9",
        ),
        Glyph::Tick => (
            20,
            20,
            1.8,
            "M2.5 10a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0-15 0M6.8 10.2l2.2 2.2 4.2-4.6",
        ),
        Glyph::Leads => (48, 24, 1.8, "M2 21C16 21 26 12 42 8M35 4l8 4-5 7"),
    };
    format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="{wide}" height="{high}" viewBox="0 0 {wide} {high}" fill="none" stroke="currentColor" stroke-width="{thick}" stroke-linecap="round" stroke-linejoin="round"><path d="{path}"/></svg>"#
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn macos_reads_every_drawing() {
        assert!(app_icon().is_some());
        for glyph in [
            Glyph::Plus,
            Glyph::Minus,
            Glyph::Shield,
            Glyph::Lock,
            Glyph::Tick,
            Glyph::Close,
            Glyph::Leads,
        ] {
            assert!(glyph_image(glyph, FIRST).is_some(), "{glyph:?}");
        }
    }
}
