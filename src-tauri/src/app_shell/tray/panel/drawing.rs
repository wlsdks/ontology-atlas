//! One part of the panel drawn into its view. The colours are the panel's own: it lies over whatever the
//! person has on their screen, in the Mac's light or dark, where no colour of the app's windows holds.

use objc2::AnyThread as _;
use objc2::rc::Retained;
use objc2_app_kit::{
    NSBezierPath, NSFont, NSGraphicsContext, NSImage, NSImageInterpolation, NSLineCapStyle,
    NSLineJoinStyle,
};
use objc2_foundation::{NSData, NSPoint, NSRect, NSSize};

use super::layout::{Bar, Compass, Ground, Ink, Part, RING_AROUND, Shape, Style, Text};
use super::moru::{self, Cell, Clip};
use crate::app_shell::paint::{Colour, black, fill, inset, rect, rounded, stroke, white};
use crate::app_shell::system_calls::macos::panel::{
    draw_words, even_font, system_font, words_size,
};

pub(super) const CORNER: f64 = 22.0;
const EDGE: f64 = 0.5;
const RAISED_CORNER: f64 = 14.0;
const FLAT_CORNER: f64 = 8.0;
const BUTTON_CORNER: f64 = 14.0;
const BAR_CORNER: f64 = 2.0;
/// Between a row within the sunken ground and its edge.
const WITHIN_WELL: f64 = 4.0;
const SEAM: f64 = 1.0;
const RING: f64 = 2.0;
const CHEVRON: f64 = 1.6;
const MARK: f64 = 1.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Palette {
    tint: Colour,
    raised: Colour,
    /// Under a command, on either ground.
    sunken: Colour,
    first: Colour,
    second: Colour,
    third: Colour,
    dot: Colour,
    alarm: Colour,
    /// In a bar: who is named, all others, what is free, and between two cells.
    named: Colour,
    others: Colour,
    track: Colour,
    seam: Colour,
    line: Colour,
    edge: Colour,
    /// A button at rest, under the pointer and held.
    button: [Colour; 3],
    flat: [Colour; 2],
    ring: Colour,
}

const DARK: Palette = Palette {
    tint: Colour(0x2B, 0x2B, 0x29, 0.9),
    raised: white(0.09),
    sunken: black(0.26),
    first: Colour(0xF3, 0xF2, 0xEE, 1.0),
    second: Colour(0xCB, 0xC9, 0xC2, 1.0),
    third: Colour(0xAE, 0xAC, 0xA5, 1.0),
    dot: Colour(0xF4, 0xB7, 0x31, 1.0),
    alarm: Colour(0xF4, 0xB7, 0x31, 1.0),
    named: Colour(0xE4, 0xE2, 0xDB, 1.0),
    others: Colour(0x84, 0x82, 0x7B, 1.0),
    track: white(0.1),
    seam: Colour(0x1F, 0x1F, 0x1E, 1.0),
    line: white(0.12),
    edge: white(0.16),
    button: [white(0.12), white(0.16), white(0.24)],
    flat: [white(0.07), white(0.12)],
    ring: Colour(0x7F, 0xA0, 0xE0, 1.0),
};

const LIGHT: Palette = Palette {
    tint: Colour(0xF0, 0xEF, 0xEB, 0.9),
    raised: white(0.88),
    sunken: black(0.05),
    first: Colour(0x1F, 0x1F, 0x1D, 1.0),
    second: Colour(0x4D, 0x4B, 0x46, 1.0),
    third: Colour(0x56, 0x54, 0x4E, 1.0),
    dot: Colour(0xC2, 0x6A, 0x00, 1.0),
    alarm: Colour(0x76, 0x3E, 0x00, 1.0),
    named: Colour(0x1F, 0x1F, 0x1D, 1.0),
    others: Colour(0x72, 0x6F, 0x67, 1.0),
    track: black(0.07),
    seam: Colour(0xE4, 0xE3, 0xDF, 1.0),
    line: black(0.12),
    edge: white(0.7),
    button: [black(0.09), black(0.17), black(0.23)],
    flat: [black(0.05), black(0.09)],
    ring: Colour(0x41, 0x68, 0xB8, 1.0),
};

/// What the person chose for their whole Mac.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Wishes {
    pub(super) is_dark: bool,
    pub(super) no_transparency: bool,
    pub(super) more_contrast: bool,
}

impl Palette {
    pub(super) const fn of(wishes: Wishes) -> Self {
        let mut palette = if wishes.is_dark { DARK } else { LIGHT };
        if wishes.no_transparency {
            palette.tint = if wishes.is_dark {
                Colour(0x2B, 0x2B, 0x29, 1.0)
            } else {
                Colour(0xEE, 0xED, 0xE9, 1.0)
            };
        }
        if wishes.more_contrast {
            palette.edge = palette.second;
            palette.line = palette.second;
            palette.third = palette.second;
        }
        palette
    }
}

/// What the pointer, the keyboard and a press under way make of a part.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each is one independent fact of a control"
)]
pub(super) struct Touched {
    pub(super) is_over: bool,
    pub(super) is_held: bool,
    pub(super) is_focused: bool,
    /// What it asked for is under way.
    pub(super) is_busy: bool,
    /// It came to its place just now and takes no press yet.
    pub(super) is_asleep: bool,
}

pub(super) fn width(words: &str, style: Style) -> f64 {
    words_size(words, &font(style)).width
}

fn font(style: Style) -> Retained<NSFont> {
    match style {
        Style::Name => system_font(14.0, true, false),
        Style::Worktree => system_font(14.0, false, false),
        Style::Line => system_font(12.0, false, false),
        Style::Figures => system_font(12.0, false, true),
        Style::Button => system_font(12.0, true, false),
        Style::Command => even_font(12.0),
    }
}

/// The panel itself, under every row.
pub(super) fn draw_ground(bounds: NSRect, palette: &Palette) {
    fill(bounds, CORNER, palette.tint);
    let edge = inset(bounds, EDGE / 2.0);
    stroke(&rounded(edge, CORNER - EDGE / 2.0), EDGE, palette.edge);
}

/// `view` is as large as the part stands now, on its way from one size to another.
pub(super) fn draw(
    part: &Part,
    view: NSRect,
    touched: Touched,
    palette: &Palette,
    cell: Option<Cell>,
) {
    if part.shape == Shape::Well {
        fill(view, RAISED_CORNER, palette.sunken);
        return;
    }
    let mut bounds = NSRect::new(NSPoint::ZERO, part.frame.size);
    let row = bounds;
    if part.shape == Shape::Sunk {
        bounds = rect(
            WITHIN_WELL,
            0.0,
            bounds.size.width - 2.0 * WITHIN_WELL,
            bounds.size.height,
        );
    }
    let presses = part.press.is_some();
    let mut palette = *palette;
    if matches!(part.shape, Shape::Flat | Shape::Sunk)
        && presses
        && (touched.is_over || touched.is_held)
    {
        // Its ground is lighter now, on which the third ink is hard to read.
        palette.third = palette.second;
    }
    let palette = &palette;
    let corner = match part.shape {
        Shape::Hairline => {
            fill(bounds, 0.0, palette.line);
            return;
        }
        Shape::Raised => {
            fill(bounds, RAISED_CORNER, palette.raised);
            RAISED_CORNER
        }
        Shape::Ground { is_raised } => {
            if is_raised {
                fill(bounds, RAISED_CORNER, palette.raised);
            }
            RAISED_CORNER
        }
        Shape::Box => {
            fill(bounds, FLAT_CORNER, palette.sunken);
            FLAT_CORNER
        }
        Shape::Plain => RAISED_CORNER,
        // Its ring goes around its button.
        Shape::Card | Shape::Bare => BUTTON_CORNER + RING_AROUND,
        Shape::Flat | Shape::Sunk | Shape::Well => {
            match touched {
                Touched { is_held: true, .. } if presses => {
                    fill(bounds, FLAT_CORNER, palette.flat[1]);
                }
                Touched { is_over: true, .. } if presses => {
                    fill(bounds, FLAT_CORNER, palette.flat[0]);
                }
                _ => {}
            }
            FLAT_CORNER
        }
    };
    if let Some((compass, frame)) = part.compass {
        draw_compass(compass, frame, palette);
    }
    if let Some((pose, frame)) = part.moru {
        draw_moru(cell.unwrap_or_else(|| pose.held()), frame);
    }
    for text in &part.texts {
        draw_text(text, palette, 1.0);
    }
    for (square, ground) in &part.squares {
        fill(*square, BAR_CORNER, ground_of(*ground, palette));
    }
    for bar in &part.bars {
        draw_bar(bar, palette);
    }
    if let Some(alarm) = part.alarm {
        draw_alarm(alarm, palette);
    }
    for mark in &part.marks {
        draw_mark(*mark, palette);
    }
    if let Some(button) = &part.button {
        let touched = Touched {
            is_held: part.is_held || (touched.is_held && presses && !touched.is_asleep),
            is_over: touched.is_over && presses && !touched.is_asleep,
            ..touched
        };
        draw_button(button, touched, palette);
    }
    if let Some(is_unfolded) = part.unfolds {
        draw_chevron(row, is_unfolded, palette);
    }
    if touched.is_focused {
        let ring = inset(bounds, RING / 2.0);
        stroke(&rounded(ring, corner - RING / 2.0), RING, palette.ring);
    }
}

fn draw_text(text: &Text, palette: &Palette, share: f64) {
    let Colour(red, green, blue, _) = match text.ink {
        Ink::First => palette.first,
        Ink::Second => palette.second,
        Ink::Third => palette.third,
        Ink::Alarm => palette.alarm,
    };
    let colour = Colour(red, green, blue, share);
    draw_words(&text.words, text.frame, &font(text.style), &colour.shown());
}

const fn ground_of(ground: Ground, palette: &Palette) -> Colour {
    match ground {
        Ground::Named => palette.named,
        Ground::Others => palette.others,
    }
}

fn draw_bar(bar: &Bar, palette: &Palette) {
    let NSRect { origin, size } = bar.frame;
    let named = bar.named * size.width;
    let used = (bar.named + bar.others) * size.width;
    let share = |from: f64, to: f64| rect(origin.x + from, origin.y, to - from, size.height);
    NSGraphicsContext::saveGraphicsState_class();
    rounded(bar.frame, BAR_CORNER).addClip();
    fill(bar.frame, 0.0, palette.track);
    let ground = if bar.is_alarm {
        palette.alarm
    } else {
        palette.named
    };
    fill(share(0.0, named), 0.0, ground);
    fill(share(named, used), 0.0, palette.others);
    for cell in 1..bar.cells {
        // On half a point, which is a whole pixel of a Mac's own screen.
        let at = (f64::from(cell) / f64::from(bar.cells) * size.width * 2.0).round() / 2.0;
        fill(share(at - SEAM / 2.0, at + SEAM / 2.0), 0.0, palette.seam);
    }
    NSGraphicsContext::restoreGraphicsState_class();
}

/// A filled triangle with an exclamation mark cut into it.
fn draw_alarm(frame: NSRect, palette: &Palette) {
    let NSRect { origin, size } = frame;
    let at = |x: f64, y: f64| {
        NSPoint::new(
            size.width.mul_add(x, origin.x),
            size.height.mul_add(y, origin.y),
        )
    };
    let path = NSBezierPath::new();
    path.moveToPoint(at(0.5, 0.12));
    path.lineToPoint(at(0.93, 0.88));
    path.lineToPoint(at(0.07, 0.88));
    path.closePath();
    path.setLineJoinStyle(NSLineJoinStyle::Round);
    palette.dot.shown().set();
    path.fill();
    stroke(&path, 1.5, palette.dot);
    let mark = at(0.5, 0.36);
    fill(rect(mark.x - 0.6, mark.y, 1.2, 3.0), 0.6, palette.seam);
    fill(
        rect(mark.x - 0.6, mark.y + 3.9, 1.2, 1.2),
        0.6,
        palette.seam,
    );
}

fn draw_button(button: &Text, touched: Touched, palette: &Palette) {
    let [rests, under_pointer, held] = palette.button;
    let (ground, share) = match touched {
        Touched { is_busy: true, .. } => (Colour(rests.0, rests.1, rests.2, rests.3 / 2.0), 0.5),
        Touched { is_held: true, .. } => (held, 1.0),
        Touched { is_over: true, .. } => (under_pointer, 1.0),
        _ => (rests, 1.0),
    };
    fill(button.frame, button.frame.size.height / 2.0, ground);
    let word = width(&button.words, button.style).ceil();
    let mut text = button.clone();
    text.frame.origin.x += (button.frame.size.width - word) / 2.0;
    text.frame.size.width = word;
    draw_text(&text, palette, share);
}

/// The compass of the menu bar, from the same drawing, with its dot in a colour.
fn draw_compass(compass: Compass, frame: NSRect, palette: &Palette) {
    let Some(image) = compass_image(compass, palette) else {
        return;
    };
    let size = image.size();
    let left = frame.origin.x + (frame.size.width - size.width) / 2.0;
    let top = frame.origin.y + (frame.size.height - size.height) / 2.0;
    image.drawInRect(rect(left, top, size.width, size.height));
}

fn compass_image(compass: Compass, palette: &Palette) -> Option<Retained<NSImage>> {
    let drawing = match compass {
        Compass::NeedsYou => include_str!("../../../../../assets/brand/menu-bar/needs-you.svg"),
        Compass::Trouble => include_str!("../../../../../assets/brand/menu-bar/trouble.svg"),
        Compass::NothingKnown => {
            include_str!("../../../../../assets/brand/menu-bar/nothing-known.svg")
        }
        Compass::Quiet => include_str!("../../../../../assets/brand/menu-bar/quiet.svg"),
    };
    let coloured = coloured(drawing, compass, palette);
    NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(coloured.as_bytes()))
}

/// One unit of the drawing is a point, each with hard edges.
fn draw_moru(cell: Cell, frame: NSRect) {
    let (Some(sheet), Some(_)) = (sheet_of(cell.clip), NSGraphicsContext::currentContext()) else {
        return;
    };
    let NSSize { width, height } = sheet.size();
    let left = f64::from(cell.at).mul_add(-moru::WIDE, frame.origin.x);
    let foot = frame.origin.y + frame.size.height;
    NSGraphicsContext::saveGraphicsState_class();
    NSBezierPath::clipRect(frame);
    if let Some(context) = NSGraphicsContext::currentContext() {
        context.setImageInterpolation(NSImageInterpolation::None);
    }
    sheet.drawInRect(rect(left, foot - height, width, height));
    NSGraphicsContext::restoreGraphicsState_class();
}

/// A cell is as many points as it has units, whatever size the file names.
fn sheet_of(clip: Clip) -> Option<Retained<NSImage>> {
    let sheet = NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(clip.sheet()))?;
    let NSSize { width, height } = sheet.size();
    sheet.setSize(NSSize::new(width * moru::WIDE / height, moru::WIDE));
    Some(sheet)
}

/// The empty edge around the compass is cut away, and one unit of the drawing is a point and a half.
fn coloured(drawing: &str, compass: Compass, palette: &Palette) -> String {
    let dot = (r#"r="3.1" fill="currentColor""#, palette.dot);
    let mut drawing = drawing.replace(
        r#"width="22" height="22" viewBox="0 0 22 22""#,
        r#"width="28.5" height="30" viewBox="1.5 0 19 20""#,
    );
    if compass == Compass::NeedsYou {
        drawing = drawing.replace(dot.0, &format!(r#"r="3.1" fill="{}""#, dot.1.hex()));
    }
    drawing.replace("currentColor", &palette.first.hex())
}

fn draw_chevron(bounds: NSRect, is_unfolded: bool, palette: &Palette) {
    let right = bounds.size.width - 10.0;
    let middle = bounds.size.height / 2.0;
    let points = if is_unfolded {
        [(-9.0, -2.5), (-5.0, 2.5), (-1.0, -2.5)]
    } else {
        [(-6.0, -4.0), (-1.0, 0.0), (-6.0, 4.0)]
    };
    let [from, turn, to] = points.map(|(x, y)| NSPoint::new(right + x, middle + y));
    let path = NSBezierPath::new();
    path.moveToPoint(from);
    path.lineToPoint(turn);
    path.lineToPoint(to);
    path.setLineCapStyle(NSLineCapStyle::Round);
    path.setLineJoinStyle(NSLineJoinStyle::Round);
    stroke(&path, CHEVRON, palette.third);
}

/// The hooked arrow at the end of a row, whose word goes on in the next. `at` is the middle of its left
/// edge.
fn draw_mark(at: NSPoint, palette: &Palette) {
    let lines = [
        [(7.5, -3.5), (7.5, 1.0), (0.5, 1.0)],
        [(3.0, -1.5), (0.5, 1.0), (3.0, 3.5)],
    ];
    for line in lines {
        let [from, turn, to] = line.map(|(x, y)| NSPoint::new(at.x + x, at.y + y));
        let path = NSBezierPath::new();
        path.moveToPoint(from);
        path.lineToPoint(turn);
        path.lineToPoint(to);
        path.setLineCapStyle(NSLineCapStyle::Round);
        path.setLineJoinStyle(NSLineJoinStyle::Round);
        stroke(&path, MARK, palette.third);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const WISHES: Wishes = Wishes {
        is_dark: true,
        no_transparency: false,
        more_contrast: false,
    };

    /// A drawing that changed its writing would lose its colours or its size without a word.
    #[test]
    fn a_cell_of_moru_is_as_large_as_the_panel_takes_it_for() {
        for clip in [
            Clip::Blink,
            Clip::HeadsUp,
            Clip::CutOff,
            Clip::DeskType,
            Clip::ReplyReady,
            Clip::NodOff,
        ] {
            let NSSize { width, height } = sheet_of(clip).expect("macOS reads the drawing").size();
            assert!((height - 64.0).abs() < f64::EPSILON, "{clip:?} {height}");
            assert!(
                (width / moru::WIDE - (width / moru::WIDE).round()).abs() < 1e-6,
                "{clip:?} {width}"
            );
        }
    }

    #[test]
    fn each_compass_takes_the_panels_colours_and_size() {
        let palette = Palette::of(WISHES);
        for compass in [
            Compass::NeedsYou,
            Compass::Trouble,
            Compass::NothingKnown,
            Compass::Quiet,
        ] {
            let image = compass_image(compass, &palette).expect("macOS reads the drawing");
            assert_eq!(
                (image.size().width, image.size().height),
                (28.5, 30.0),
                "{compass:?}"
            );
        }
        let drawing = include_str!("../../../../../assets/brand/menu-bar/needs-you.svg");
        let waits = coloured(drawing, Compass::NeedsYou, &palette);
        assert_eq!(waits.matches(&palette.dot.hex()).count(), 1);
        assert!(!waits.contains("currentColor"));
    }

    /// Red, green and blue of `over` seen on `below`, from 0 to 1.
    fn seen(over: Colour, below: [f64; 3]) -> [f64; 3] {
        let parts = [over.0, over.1, over.2].map(|part| f64::from(part) / 255.0);
        [0, 1, 2].map(|at| parts[at] * over.3 + below[at] * (1.0 - over.3))
    }

    fn contrast(one: [f64; 3], other: [f64; 3]) -> f64 {
        let light = |colour: [f64; 3]| {
            let [red, green, blue] = colour.map(|part| {
                if part <= 0.040_45 {
                    part / 12.92
                } else {
                    ((part + 0.055) / 1.055).powf(2.4)
                }
            });
            0.2126 * red + 0.7152 * green + 0.0722 * blue
        };
        let (one, other) = (light(one), light(other));
        (one.max(other) + 0.05) / (one.min(other) + 0.05)
    }

    #[test]
    fn every_word_is_read_over_a_white_page_and_a_black_one() {
        for is_dark in [true, false] {
            for no_transparency in [true, false] {
                let palette = Palette::of(Wishes {
                    is_dark,
                    no_transparency,
                    more_contrast: false,
                });
                for page in [[0.0; 3], [1.0; 3]] {
                    let panel = seen(palette.tint, page);
                    let raised = seen(palette.raised, panel);
                    let sunken = seen(palette.sunken, raised);
                    let settled = seen(palette.sunken, panel);
                    for (ink, ground, least) in [
                        (palette.first, raised, 4.5),
                        (palette.second, raised, 4.5),
                        (palette.first, seen(palette.button[1], raised), 4.5),
                        // Held for a moment, by someone who has read the word.
                        (palette.first, seen(palette.button[2], raised), 3.0),
                        (palette.first, panel, 4.5),
                        (palette.second, panel, 4.5),
                        (palette.third, panel, 4.5),
                        (palette.second, seen(palette.flat[0], panel), 4.5),
                        (palette.second, seen(palette.flat[1], panel), 3.0),
                        (palette.first, sunken, 4.5),
                        (palette.second, sunken, 4.5),
                        (palette.third, sunken, 4.5),
                        (palette.second, settled, 4.5),
                        (palette.third, settled, 4.5),
                        (palette.first, settled, 4.5),
                        (palette.alarm, settled, 4.5),
                        (palette.second, seen(palette.flat[0], settled), 4.5),
                        (palette.alarm, seen(palette.flat[0], settled), 4.5),
                        (palette.ring, settled, 3.0),
                        (palette.ring, raised, 3.0),
                        (palette.dot, raised, 3.0),
                        (palette.ring, panel, 3.0),
                    ] {
                        let contrast = contrast(seen(ink, ground), ground);
                        assert!(
                            contrast >= least,
                            "{ink:?} on {ground:?}: {contrast:.2}, dark {is_dark}"
                        );
                    }
                }
            }
        }
    }
}
