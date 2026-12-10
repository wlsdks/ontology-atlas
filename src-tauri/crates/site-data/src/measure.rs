//! `measure`: how wide a title is drawn, from the font file the site ships, so the site build
//! lays out its maps with the widths a browser would measure.
//!
//! Question on stdin: `{"texts": [{"text": "Orders", "weight": 650, "px": 15}, …]}`, every text
//! in NFC (decomposed Hangul is refused, since a browser composes it). Answer on
//! stdout: `{"widths": [px, …]}` in the same order. A width is the sum of the characters' advances
//! at that weight and the kerning between neighbours, scaled to `px`; a character the face lacks
//! counts one em, because the page draws it in another face whose width is not known here.

use std::io::Read;
use std::path::Path;

use serde::{Deserialize, Serialize};
use ttf_parser::{Face, GlyphId, Tag};

use crate::kerning::{kern_lookups, pair_units};

/// The weight axis of a variable face.
const WEIGHT_AXIS: Tag = Tag::from_bytes(b"wght");

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Text {
    pub text: String,
    /// CSS font weight; clamped to the face's weight axis.
    pub weight: f64,
    /// Font size in CSS px.
    pub px: f64,
}

#[derive(Debug, Deserialize)]
struct Question {
    texts: Vec<Text>,
}

#[derive(Debug, Serialize)]
struct Answer {
    widths: Vec<f64>,
}

/// The widths of `texts` in px drawn in the face `font` holds. O(characters · kern subtables)
/// after the face is parsed once.
pub fn widths(font: &[u8], texts: &[Text]) -> Result<Vec<f64>, String> {
    let mut face =
        Face::parse(font, 0).map_err(|error| format!("the font file is not a font: {error}"))?;
    let units_per_em = f64::from(face.units_per_em());
    let weight_axis = face
        .variation_axes()
        .into_iter()
        .find(|axis| axis.tag == WEIGHT_AXIS);
    let kerning = kern_lookups(&face)?;
    texts
        .iter()
        .enumerate()
        .map(|(index, text)| {
            if !(text.px.is_finite() && text.px > 0.0 && text.weight.is_finite()) {
                return Err(format!(
                    "text {index} needs a finite weight and a px size above zero"
                ));
            }
            if text.text.chars().any(is_conjoining_jamo) {
                return Err(format!(
                    "text {index} holds decomposed Hangul; send titles in NFC"
                ));
            }
            if let Some(axis) = weight_axis {
                let weight = (text.weight as f32).clamp(axis.min_value, axis.max_value);
                face.set_variation(WEIGHT_AXIS, weight);
            }
            let width =
                text_units(&face, &kerning, units_per_em, &text.text) / units_per_em * text.px;
            if !width.is_finite() {
                return Err(format!(
                    "text {index} has no finite width at {} px",
                    text.px
                ));
            }
            Ok(width)
        })
        .collect()
}

/// A conjoining Hangul jamo: a syllable written decomposed (NFD), which a browser composes into
/// one glyph and a sum of advances would not.
fn is_conjoining_jamo(character: char) -> bool {
    matches!(
        character,
        '\u{1100}'..='\u{11FF}' | '\u{A960}'..='\u{A97F}' | '\u{D7B0}'..='\u{D7FF}'
    )
}

/// One line of `text` in font units: advances, a missing character as one em, and the kerning
/// between two neighbours the face holds. O(characters · kerning lookups).
fn text_units(face: &Face<'_>, kerning: &[u16], units_per_em: f64, text: &str) -> f64 {
    let mut units = 0.0;
    let mut previous: Option<GlyphId> = None;
    for character in text.chars() {
        let glyph = face.glyph_index(character);
        units += glyph
            .and_then(|glyph| face.glyph_hor_advance(glyph))
            .map_or(units_per_em, f64::from);
        if let (Some(left), Some(right)) = (previous, glyph) {
            units += pair_units(face, kerning, left, right);
        }
        previous = glyph;
    }
    units
}

/// The JSON answer to the JSON question on `input`, measured in `font`.
pub fn answer(input: &mut dyn Read, font: &[u8]) -> Result<Vec<u8>, String> {
    let question: Question = serde_json::from_reader(input)
        .map_err(|error| format!("the measure question is not the expected JSON: {error}"))?;
    let widths = widths(font, &question.texts)?;
    serde_json::to_vec(&Answer { widths })
        .map_err(|error| format!("could not write the widths: {error}"))
}

/// [`answer`] with the face read from the file at `font`.
pub(crate) fn answer_file(input: &mut dyn Read, font: &Path) -> Result<Vec<u8>, String> {
    let bytes = std::fs::read(font)
        .map_err(|error| format!("could not read the font file {}: {error}", font.display()))?;
    answer(input, &bytes)
}
