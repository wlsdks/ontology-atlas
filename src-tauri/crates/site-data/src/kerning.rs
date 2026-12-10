//! The space a browser adds or takes between two neighbouring characters: the pair adjustments of
//! the face's `kern` feature, at the face's current weight. Only pair positioning is read; a title
//! is one line of plain text, so marks, contexts and cursive joins do not move its width.

use ttf_parser::gpos::{Device, PairAdjustment, PositioningSubtable, ValueRecord};
use ttf_parser::{Face, GlyphId, Tag};

const KERN_FEATURE: Tag = Tag::from_bytes(b"kern");

/// The most lookup indices the face's `kern` features may name, counted before duplicates go, and
/// the most subtables their lookups may hold. Pretendard names 4 and holds 10; a face past either
/// is refused, so a crafted file cannot make one pair cost more than this many subtable reads.
const KERN_INDICES_MAX: usize = 4_096;
const KERN_SUBTABLES_MAX: usize = 512;

/// One bit per possible lookup index.
const LOOKUP_BITS: usize = 1 << 16;

/// The lookup indices of every `kern` feature of the face, whatever its script, in the order a
/// shaper applies them (ascending index), each once. O(feature records + indices named), in a
/// fixed 8 KiB bitset.
pub(crate) fn kern_lookups(face: &Face<'_>) -> Result<Vec<u16>, String> {
    let Some(gpos) = face.tables().gpos else {
        return Ok(Vec::new());
    };
    let mut named = 0usize;
    let mut seen = [0u64; LOOKUP_BITS / 64];
    for feature in gpos
        .features
        .into_iter()
        .filter(|feature| feature.tag == KERN_FEATURE)
    {
        named += usize::from(feature.lookup_indices.len());
        if named > KERN_INDICES_MAX {
            return Err(format!(
                "the font's kern features name more than {KERN_INDICES_MAX} lookups"
            ));
        }
        for index in feature.lookup_indices {
            if let Some(word) = seen.get_mut(usize::from(index) / 64) {
                *word |= 1 << (index % 64);
            }
        }
    }
    let lookups: Vec<u16> = (0..=u16::MAX)
        .filter(|index| {
            seen.get(usize::from(*index) / 64)
                .is_some_and(|word| word & (1 << (index % 64)) != 0)
        })
        .collect();
    let subtables: usize = lookups
        .iter()
        .filter_map(|&index| gpos.lookups.get(index))
        .map(|lookup| usize::from(lookup.subtables.len()))
        .sum();
    if subtables > KERN_SUBTABLES_MAX {
        return Err(format!(
            "the font's kern lookups hold more than {KERN_SUBTABLES_MAX} subtables"
        ));
    }
    Ok(lookups)
}

/// The advance `left` gains in front of `right`, in font units, at the face's current variation.
/// Each lookup adds the first of its subtables that holds the pair, as a shaper does. O(lookups ·
/// subtables · log pairs).
pub(crate) fn pair_units(face: &Face<'_>, lookups: &[u16], left: GlyphId, right: GlyphId) -> f64 {
    let Some(gpos) = face.tables().gpos else {
        return 0.0;
    };
    lookups
        .iter()
        .filter_map(|&index| gpos.lookups.get(index))
        .filter_map(|lookup| {
            lookup
                .subtables
                .into_iter::<PositioningSubtable>()
                .find_map(|subtable| match subtable {
                    PositioningSubtable::Pair(pair) => first_value(&pair, left, right),
                    _ => None,
                })
        })
        .map(|value| advance_units(face, &value))
        .sum()
}

/// The first glyph's value record when this subtable holds the pair.
fn first_value<'a>(
    pair: &PairAdjustment<'a>,
    left: GlyphId,
    right: GlyphId,
) -> Option<ValueRecord<'a>> {
    let covered = pair.coverage().get(left)?;
    match pair {
        PairAdjustment::Format1 { sets, .. } => {
            sets.get(covered)?.get(right).map(|(first, _)| first)
        }
        PairAdjustment::Format2 {
            classes, matrix, ..
        } => matrix
            .get((classes.0.get(left), classes.1.get(right)))
            .map(|(first, _)| first),
    }
}

/// A value record's horizontal advance with its variation delta at the face's coordinates.
fn advance_units(face: &Face<'_>, value: &ValueRecord<'_>) -> f64 {
    let delta = match value.x_advance_device {
        Some(Device::Variation(device)) => face
            .tables()
            .gdef
            .and_then(|gdef| {
                gdef.glyph_variation_delta(
                    device.outer_index,
                    device.inner_index,
                    face.variation_coordinates(),
                )
            })
            .map_or(0.0, f64::from),
        _ => 0.0,
    };
    f64::from(value.x_advance) + delta
}
