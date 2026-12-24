//! The picture a failed layout falls back to: every concept where the layout starts it before any
//! force runs. Domains sit on the seed ring round the project at their estimated footprints, members
//! on their golden-angle spiral, elements on their fan and orphans in the roomiest corner. Closed
//! form, so it costs O(D + C log C + E + orphans · D) and runs no ForceAtlas2, separation or fit.

use std::collections::HashMap;

use crate::cluster::{LocalCluster, estimate_footprint, item_reach, ranked_members, spiral_seed};
use crate::domains::circular_seed;
use crate::fit::{
    aspect_of, assemble, dependency_degree, domains_in_order, fallback_title, outward_of,
};
use crate::projects::seeded_projects;
use crate::stop::Stop;
use crate::{Bounds, DialModel, FlatLayout, Frame, LayoutTokens, Point};

/// Places every concept the settled layout would place, in the same order, at its starting place.
/// Titles are reserved at one world unit per px, since no fit ran; the result carries no fitted
/// scales, so a later request never refits to it.
pub fn seeded_flat_layout(
    model: &DialModel,
    order: &[String],
    tokens: &LayoutTokens,
    frame: Option<&Frame>,
) -> FlatLayout {
    if !model.grounds.is_empty() {
        return seeded_projects(model, tokens, frame);
    }
    let aspect = aspect_of(frame.and_then(|f| f.area_px), tokens);
    let (ids, items) = domains_in_order(model, order);
    let degree = dependency_degree(model);
    let estimates: HashMap<&str, f64> = ids
        .iter()
        .zip(&items)
        .map(|(&id, items)| (id, estimate_footprint(items, tokens)))
        .collect();
    let mut centres = circular_seed(&ids, &estimates, tokens);
    for at in centres.values_mut() {
        at.x *= aspect;
    }
    let origin = Point { x: 0.0, y: 0.0 };
    let locals: Vec<LocalCluster> = ids
        .iter()
        .zip(&items)
        .map(|(&id, items)| {
            let estimate = estimates.get(id).copied().unwrap_or(0.0);
            let outward = outward_of(model, id, centres.get(id).copied().unwrap_or(origin));
            let ranked = ranked_members(items, &degree);
            let count = ranked.len();
            LocalCluster {
                offsets: ranked
                    .iter()
                    .enumerate()
                    .map(|(k, item)| {
                        let at = spiral_seed(k, count, estimate, outward, &item.id, tokens);
                        (item.id.clone(), at)
                    })
                    .collect(),
                reach: items
                    .iter()
                    .map(|item| (item.id.clone(), item_reach(item, tokens)))
                    .collect(),
                footprint: estimate,
            }
        })
        .collect();
    let title_of = |id: &str| {
        let t = frame
            .and_then(|f| f.titles.get(id))
            .copied()
            .unwrap_or_else(|| fallback_title(tokens));
        Bounds {
            min_x: -t.half_width_px,
            max_x: t.half_width_px,
            min_y: t.top_px,
            max_y: t.bottom_px,
        }
    };
    let placed = ids
        .iter()
        .zip(&items)
        .zip(&locals)
        .map(|((&id, items), local)| (id, items.as_slice(), local));
    assemble(
        model,
        placed,
        &centres,
        title_of,
        &HashMap::new(),
        tokens,
        &Stop::never(),
    )
}
