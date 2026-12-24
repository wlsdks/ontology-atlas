//! Where the domains sit around the project: a ForceAtlas2 of domain discs, then a spread that
//! keeps every cluster's footprint apart and stretches the picture to the area's aspect.

use std::collections::HashMap;
use std::f64::consts::PI;

use crate::force_atlas2::{Spring, run_force_atlas2};
use crate::seed::{by_id, hypot};
use crate::separate::{Body, separate_unless_stopped};
use crate::stop::Stop;
use crate::{Bounds, DialModel, LayoutTokens, Pins, Point, grow};

pub(crate) const HUB_ID: &str = "\u{0}hub";
const PUSH_ROUNDS: u32 = 80;
const COMPACT_ROUNDS: u32 = 40;
const COMPACT_PULL: f64 = 0.04;
const COMPACT_SEPARATIONS: u32 = 6;
const MAX_STRETCH: f64 = 2.0;

pub(crate) fn circular_seed(
    order: &[&str],
    radii: &HashMap<&str, f64>,
    tokens: &LayoutTokens,
) -> HashMap<String, Point> {
    let radius_of = |id: &str| radii.get(id).copied().unwrap_or(0.0);
    let total = order
        .iter()
        .fold(0.0, |s, id| s + 2.0 * radius_of(id) + tokens.cluster_gap);
    let max_r = order.iter().fold(0.0_f64, |m, id| m.max(radius_of(id)));
    let ring = (tokens.hub_clearance + max_r).max(total / (PI * 2.0));
    let count = order.len().max(1) as f64;
    order
        .iter()
        .enumerate()
        .map(|(k, id)| {
            let angle = -PI / 2.0 + (PI * 2.0 * k as f64) / count;
            (
                id.to_string(),
                Point {
                    x: libm::cos(angle) * ring,
                    y: libm::sin(angle) * ring,
                },
            )
        })
        .collect()
}

/// Domain centres from a ForceAtlas2 around the hub, squeezed by `aspect` on x so the picture
/// comes out at the area's shape. O(iterations · D²).
pub(crate) fn place_domains(
    model: &DialModel,
    order: &[&str],
    radii: &HashMap<&str, f64>,
    pins: Option<&Pins>,
    tokens: &LayoutTokens,
    aspect: f64,
    stop: &Stop<'_>,
) -> HashMap<String, Point> {
    let no_pins = HashMap::new();
    let pinned = pins.map_or(&no_pins, |p| &p.positions);
    let mut seeds = circular_seed(order, radii, tokens);
    if let Some(pins) = pins {
        for (id, at) in &pins.seeds {
            if let Some(seed) = seeds.get_mut(id) {
                *seed = Point {
                    x: at.x / aspect,
                    y: at.y,
                };
            }
        }
    }
    let seed_of = |id: &str| seeds.get(id).copied().unwrap_or(Point { x: 0.0, y: 0.0 });
    let has_hub = model.project_id.is_some();
    let mut bodies: Vec<Body> = order
        .iter()
        .map(|&id| {
            let r = radii.get(id).copied().unwrap_or(0.0);
            if let Some(pin) = pinned.get(id) {
                Body {
                    id: id.to_string(),
                    x: pin.x / aspect,
                    y: pin.y,
                    r,
                    fixed: true,
                }
            } else {
                let at = seed_of(id);
                Body {
                    id: id.to_string(),
                    x: at.x,
                    y: at.y,
                    r,
                    fixed: false,
                }
            }
        })
        .collect();
    if has_hub {
        bodies.push(Body {
            id: HUB_ID.to_string(),
            x: 0.0,
            y: 0.0,
            r: tokens.hub_clearance,
            fixed: true,
        });
    }
    let mut springs: Vec<Spring> = if has_hub {
        order
            .iter()
            .map(|id| Spring {
                a: HUB_ID.to_string(),
                b: id.to_string(),
                weight: 1.0,
            })
            .collect()
    } else {
        Vec::new()
    };
    for f in &model.flows {
        springs.push(Spring {
            a: f.a.clone(),
            b: f.b.clone(),
            weight: tokens.flow_weight * libm::log1p(f.total),
        });
    }
    let placed = if order.len() > 1 || has_hub {
        Some(run_force_atlas2(
            &bodies,
            &springs,
            tokens.domain_iterations,
            stop,
        ))
    } else {
        None
    };
    order
        .iter()
        .enumerate()
        .map(|(k, &id)| {
            if let Some(pin) = pinned.get(id) {
                return (id.to_string(), *pin);
            }
            let at = placed
                .as_ref()
                .and_then(|p| p.get(k))
                .copied()
                .unwrap_or_else(|| seed_of(id));
            (
                id.to_string(),
                Point {
                    x: at.x * aspect,
                    y: at.y,
                },
            )
        })
        .collect()
}

pub(crate) struct Spread<'a> {
    pub footprints: &'a HashMap<String, f64>,
    pub pinned: &'a HashMap<String, Point>,
    pub has_hub: bool,
    pub hub_clearance: f64,
    pub aspect: f64,
}

/// Scales the centres until no two footprints (nor a footprint and the hub) overlap, pulls them
/// back in, separates them and stretches the picture to `aspect`. O(D² + rounds · D²), asking
/// `stop` once a domain in the pair scale; a stopped spread leaves the centres unusable.
pub(crate) fn spread_domains(
    centres: &mut HashMap<String, Point>,
    spread: &Spread<'_>,
    tokens: &LayoutTokens,
    stop: &Stop<'_>,
) {
    if stop.seen() {
        return;
    }
    let mut ids: Vec<String> = centres.keys().cloned().collect();
    ids.sort_by(|a, b| by_id(a, b));
    let any_pinned = ids.iter().any(|id| spread.pinned.contains_key(id));
    let footprint_of = |id: &str| spread.footprints.get(id).copied().unwrap_or(0.0);
    let centre_of = |centres: &HashMap<String, Point>, id: &str| {
        centres.get(id).copied().unwrap_or(Point { x: 0.0, y: 0.0 })
    };
    if !any_pinned {
        let mut s: f64 = 0.0;
        for (i, id) in ids.iter().enumerate() {
            // Once a domain, so the O(D) pairs between two checks bound how long a stop waits.
            if stop.now() {
                return;
            }
            let p = centre_of(centres, id);
            let fp = footprint_of(id);
            if spread.has_hub {
                s = s.max((fp + spread.hub_clearance) / hypot(p.x, p.y).max(1e-6));
            }
            for other in ids.iter().skip(i + 1) {
                let q = centre_of(centres, other);
                s = s.max(
                    (fp + footprint_of(other) + tokens.cluster_gap)
                        / hypot(q.x - p.x, q.y - p.y).max(1e-6),
                );
            }
        }
        if s > 0.0 && s.is_finite() {
            for p in centres.values_mut() {
                p.x *= s;
                p.y *= s;
            }
        }
    }
    let mut bodies: Vec<Body> = ids
        .iter()
        .map(|id| {
            let at = centre_of(centres, id);
            Body {
                id: id.clone(),
                x: at.x,
                y: at.y,
                r: footprint_of(id),
                fixed: spread.pinned.contains_key(id),
            }
        })
        .collect();
    if spread.has_hub {
        bodies.push(Body {
            id: HUB_ID.to_string(),
            x: 0.0,
            y: 0.0,
            r: spread.hub_clearance,
            fixed: true,
        });
    }
    if !any_pinned {
        for _ in 0..COMPACT_ROUNDS {
            if stop.seen() {
                break;
            }
            for b in bodies.iter_mut().filter(|b| !b.fixed) {
                b.x *= 1.0 - COMPACT_PULL;
                b.y *= 1.0 - COMPACT_PULL * spread.aspect;
            }
            separate_unless_stopped(&mut bodies, tokens.cluster_gap, COMPACT_SEPARATIONS, stop);
        }
    }
    separate_unless_stopped(&mut bodies, tokens.cluster_gap, PUSH_ROUNDS, stop);
    let domain_count = ids.len();
    if !any_pinned && let Some(domains) = bodies.get_mut(..domain_count) {
        stretch_to_aspect(domains, spread.aspect);
    }
    for b in bodies.iter().take(domain_count) {
        centres.insert(b.id.clone(), Point { x: b.x, y: b.y });
    }
}

/// Spreads cluster centres about the hub along the short axis until the footprint box has the
/// overview's aspect, so the fit fills the free canvas. Stretching only lengthens every distance,
/// so separation holds. O(n).
fn stretch_to_aspect(bodies: &mut [Body], aspect: f64) {
    if bodies.len() < 2 {
        return;
    }
    let empty = Bounds {
        min_x: f64::INFINITY,
        min_y: f64::INFINITY,
        max_x: f64::NEG_INFINITY,
        max_y: f64::NEG_INFINITY,
    };
    let (mut footprint, mut span) = (empty, empty);
    for b in bodies.iter() {
        grow(&mut footprint, Point { x: b.x, y: b.y }, b.r);
        grow(&mut span, Point { x: b.x, y: b.y }, 0.0);
    }
    let w = footprint.max_x - footprint.min_x;
    let h = footprint.max_y - footprint.min_y;
    let span_x = span.max_x - span.min_x;
    let span_y = span.max_y - span.min_y;
    let fx = if w < aspect * h && span_x > 1e-6 {
        MAX_STRETCH.min(1.0 + (aspect * h - w) / span_x)
    } else {
        1.0
    };
    let fy = if w > aspect * h && span_y > 1e-6 {
        MAX_STRETCH.min(1.0 + (w / aspect - h) / span_y)
    } else {
        1.0
    };
    for b in bodies.iter_mut() {
        b.x *= fx;
        b.y *= fy;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tokens() -> LayoutTokens {
        LayoutTokens {
            cap_spacing: 36.0,
            domain_clearance: 58.0,
            cluster_gap: 56.0,
            hub_clearance: 110.0,
            aspect: 1.6,
            element_pitch: 13.0,
            element_hole: 22.0,
            orphan_pitch: 22.0,
            flow_weight: 0.6,
            anchor_weight: 0.12,
            anchor_reach: 3.0,
            domain_iterations: 400,
            capability_iterations: 240,
            relax_rounds: 60,
            title_drop_px: 46.0,
            title_half_px: 84.0,
            project_channel_px: 96.0,
            project_block_air_px: 56.0,
            project_held_px: 64.0,
        }
    }

    fn spread_with(stop: &Stop<'_>) -> HashMap<String, Point> {
        let mut centres: HashMap<String, Point> = [("a", 10.0), ("b", -10.0)]
            .into_iter()
            .map(|(id, x)| (id.to_string(), Point { x, y: 0.0 }))
            .collect();
        let footprints: HashMap<String, f64> =
            [("a".to_string(), 80.0), ("b".to_string(), 80.0)].into();
        let pinned = HashMap::new();
        let spread = Spread {
            footprints: &footprints,
            pinned: &pinned,
            has_hub: true,
            hub_clearance: 110.0,
            aspect: 1.6,
        };
        spread_domains(&mut centres, &spread, &tokens(), stop);
        centres
    }

    /// The pair scale asks once a domain, so on 2,000 domains a stop waits O(D) pairs: a stop that
    /// answers yes at the 1,000th check ends the spread inside the pair scale, before any centre
    /// moves. Without that check the first checks come from the separation, after the scale.
    #[test]
    fn the_pair_scale_asks_once_a_domain() {
        let count = 2_000;
        let mut centres: HashMap<String, Point> = (0..count)
            .map(|k| {
                let angle = k as f64 * 0.1;
                let at = Point {
                    x: libm::cos(angle) * (1.0 + k as f64),
                    y: libm::sin(angle) * (1.0 + k as f64),
                };
                (format!("d{k}"), at)
            })
            .collect();
        let footprints: HashMap<String, f64> =
            centres.keys().map(|id| (id.clone(), 40.0)).collect();
        let pinned = HashMap::new();
        let spread = Spread {
            footprints: &footprints,
            pinned: &pinned,
            has_hub: true,
            hub_clearance: 110.0,
            aspect: 1.6,
        };
        let before = centres.clone();
        let after = crate::stop::tests::After::new(count / 2);
        let asked = || after.ask();
        spread_domains(&mut centres, &spread, &tokens(), &Stop::new(&asked));
        assert_eq!(after.calls(), count / 2);
        assert!(
            centres == before,
            "a centre moved before the stop was asked"
        );
    }

    #[test]
    fn a_stopped_layout_leaves_the_domains_where_they_were() {
        let yes = || true;
        let stopped = Stop::new(&yes);
        assert!(stopped.now());
        let before = spread_with(&Stop::new(&|| false));
        assert_ne!(before.get("a"), Some(&Point { x: 10.0, y: 0.0 }));
        let after = spread_with(&stopped);
        assert_eq!(after.get("a"), Some(&Point { x: 10.0, y: 0.0 }));
        assert_eq!(after.get("b"), Some(&Point { x: -10.0, y: 0.0 }));
    }
}
