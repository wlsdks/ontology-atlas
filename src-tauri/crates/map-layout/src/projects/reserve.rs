//! How much room a save keeps for names: the scale a map of the folder's concepts needs, read from
//! what the folder holds and the window, never from how wide the map stands. Names have a fixed size
//! on screen, so room kept at the scale the map shows would widen the map, which then shows smaller,
//! keeps more room at the next save and widens again, without end.

use std::collections::HashMap;
use std::f64::consts::PI;

use super::arrange::{joined, moved, shown_in};
use super::{Grounds, Loose, PASSES_MOST, Pass, SCALE_MARGIN};
use crate::Pins;
use crate::cluster::footprint_of;
use crate::fit::FitFrame;
use crate::seed::hypot;

/// The share of the window that domains and their names cover once each has its room.
const COVERED: f64 = 0.65;
/// The names get room for at most this many times what the members cover. Past that no scale gives
/// every name its room, and a larger one only shows the map smaller, its marks over one another.
const NAMES_MOST: f64 = 1.5;
/// The share of the window past which a grown map's names keep their captions no longer. Most folders
/// open with them at rest from about there on.
const CAPTIONS_REST: f64 = 0.5;

fn circle(r: f64) -> f64 {
    PI * r * r
}

impl Grounds<'_> {
    /// The window's area in px, `None` without one.
    fn window(&self) -> Option<f64> {
        let area = self.input.frame.and_then(|f| f.area_px)?;
        Some(area.width * area.height)
    }

    /// The px every domain's name in `frame` covers, a circle round each. O(domains).
    fn names(&self, frame: FitFrame<'_>) -> f64 {
        let domains = self.input.model.domains.iter();
        domains
            .map(|domain| {
                let title = self.title(frame, &domain.id);
                let (half, down) = (title.half_width_px, title.bottom_px.max(-title.top_px));
                circle(hypot(half, down))
            })
            .sum()
    }

    /// The world units every domain covers with its members and the gap round it.
    /// O(domains + capabilities).
    fn members(&self) -> f64 {
        let (model, tokens) = (self.input.model, self.input.tokens);
        let fans: HashMap<&str, usize> = (model.capabilities.iter())
            .map(|c| (c.id.as_str(), c.element_ids.len()))
            .collect();
        let domains = model.domains.iter().map(|domain| {
            let direct = Some(domain.direct_element_ids.len()).filter(|&count| count > 0);
            let held = (domain.capability_ids.iter())
                .map(|id| fans.get(id.as_str()).copied().unwrap_or(0))
                .chain(direct);
            circle(footprint_of(held, tokens) + tokens.cluster_gap / 2.0)
        });
        domains.sum()
    }

    /// World units per px that `frame`'s names get room at in a map no wider than its concepts need:
    /// where members and names together cover `COVERED` of the window. 1 without a window, and never
    /// less. O(domains + capabilities).
    pub(super) fn reserve(&self, frame: FitFrame<'_>) -> f64 {
        let Some(window) = self.window() else {
            return 1.0;
        };
        let names = self.names(frame);
        let left = (window * COVERED - names).max(names / NAMES_MOST);
        libm::sqrt(self.members() / left).max(1.0)
    }

    /// Whether a save on the map `pins` hold brings a domain whose name, with the names and captions
    /// of `full`, takes too much of the window, so the captions rest. A folder can open with captions
    /// past that share: a save that brings no domain leaves them. O(domains).
    pub(super) fn captions_outgrow(&self, full: FitFrame<'_>, pins: &Pins) -> bool {
        let mut domains = self.input.model.domains.iter();
        domains.any(|domain| !pins.positions.contains_key(&domain.id))
            && (self.window()).is_some_and(|window| self.names(full) >= window * CAPTIONS_REST)
    }

    /// `pass` with the box round it, and the scale that shows the box, read at the size its names
    /// are drawn at rather than the one they got room at: a name at the edge reaches past what kept
    /// it clear. `at` is that scale where it is known already. O(concepts).
    pub(super) fn framed(&self, mut pass: Pass, frame: FitFrame<'_>, at: Option<f64>) -> Pass {
        let area = self.input.frame.and_then(|f| f.area_px);
        let loose: Loose = pass.loose.iter().cloned().collect();
        let loose = self.loose_box(&loose);
        let boxed = |names: f64| {
            (self.parts.iter().zip(&pass.pieces))
                .map(|(part, (piece, at))| {
                    moved(self.ground_of(part, &piece.layout, frame, names), *at)
                })
                .chain(loose)
                .reduce(joined)
        };
        let mut names = at.unwrap_or(1.0);
        for _ in 0..PASSES_MOST {
            let Some(extent) = boxed(names) else { break };
            pass.extent = extent;
            pass.shown = area.map_or(1.0, |area| shown_in(area, extent).max(1.0));
            if at.is_some() || pass.shown <= names {
                break;
            }
            names = pass.shown * SCALE_MARGIN;
        }
        pass.scale.names = names;
        pass
    }
}
