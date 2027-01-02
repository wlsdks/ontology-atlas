//! Whether an organization is too large for its map to name every unit at a glance, and its units
//! as one sheet when it is (`map_layout::unit_sheet`).

use map_layout::unit_sheet::{SheetUnit, UnitSheet, lay_out_sheet};

/// The ground the map has in a window of 1280x832, a 13-inch laptop's, without the rail and the bars.
const GROUND_PX: (f64, f64) = (1220.0, 752.0);
/// The names that may lie over another before the map gives way to the sheet: one in ten. Up to
/// there a person frees a name with one step of zoom.
const ONE_COVERED_IN: usize = 10;
/// A name on the fitted map: as small as the map draws one.
const NAME_LINE_PX: f64 = 16.0;

/// A unit where the map stands it, its name under its mark.
pub(crate) struct NamedUnit<'a> {
    pub slug: &'a str,
    pub parent: Option<&'a str>,
    pub x: f64,
    /// Where the name begins, under the mark.
    pub top: f64,
    /// The name at the least size the map draws.
    pub name_width_px: f64,
}

/// Whether too many names lie over each other with the whole map in view. Judged in one window and
/// not in the one of the moment, so a folder has one map. O(U²).
fn names_cover_each_other(units: &[NamedUnit], width: f64, height: f64) -> bool {
    let scale = (GROUND_PX.0 / width.max(1.0))
        .min(GROUND_PX.1 / height.max(1.0))
        .min(1.0);
    let covers = |a: &NamedUnit, b: &NamedUnit| {
        (a.x - b.x).abs() * scale < f64::midpoint(a.name_width_px, b.name_width_px)
            && (a.top - b.top).abs() * scale < NAME_LINE_PX
    };
    let covered = units
        .iter()
        .enumerate()
        .filter(|(at, a)| {
            units
                .iter()
                .enumerate()
                .any(|(other, b)| other != *at && covers(a, b))
        })
        .count();
    covered * ONE_COVERED_IN > units.len()
}

pub(crate) fn sheet_of(units: &[NamedUnit], width: f64, height: f64) -> Option<UnitSheet> {
    if !names_cover_each_other(units, width, height) {
        return None;
    }
    let units: Vec<SheetUnit> = units
        .iter()
        .map(|unit| SheetUnit {
            id: unit.slug.to_string(),
            parent: unit.parent.map(str::to_string),
        })
        .collect();
    lay_out_sheet(&units)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Twenty units in a row, the first `covered` of them under each other.
    fn row(covered: usize, gap: f64) -> Vec<NamedUnit<'static>> {
        let slugs = "a b c d e f g h i j k l m n o p q r s t".split(' ');
        let places = std::iter::successors(Some(0.0), |x| Some(x + gap));
        slugs
            .zip(places)
            .enumerate()
            .map(|(at, (slug, x))| NamedUnit {
                slug,
                parent: None,
                x: if at < covered { 0.0 } else { x },
                top: 0.0,
                name_width_px: 50.0,
            })
            .collect()
    }

    #[test]
    fn a_map_that_names_nine_units_in_ten_has_no_sheet() {
        assert!(sheet_of(&row(0, 60.0), 1200.0, 600.0).is_none());
        assert!(sheet_of(&row(2, 60.0), 1200.0, 600.0).is_none());
        assert!(sheet_of(&row(3, 60.0), 1200.0, 600.0).is_some());
    }

    #[test]
    fn a_wide_map_is_judged_at_the_scale_that_fits_it() {
        assert!(sheet_of(&row(0, 60.0), 12000.0, 600.0).is_some());
    }
}
