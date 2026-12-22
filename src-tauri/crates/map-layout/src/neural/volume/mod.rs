//! A place for every cluster: discs packed in the plane the camera looks at, each with room for its
//! title, then set at depths that differ between neighbours, so clusters read apart at rest and
//! still turn as one volume.
#![expect(
    clippy::indexing_slicing,
    reason = "every place is a cluster's own, and each list here is as long as the clusters"
)]

mod pack;
mod turn;

use super::{FIT_RADIUS, FOCAL, Point3, REST_PITCH, REST_YAW, length};
use pack::{Footprint, Pack, pack_discs, pack_pair_over_loose, reads_poorly};

/// A cluster's radius in cloud units: room for its domain plus the square root of its members.
const RADIUS_BASE: f64 = 12.0;
const RADIUS_GAIN: f64 = 15.0;
/// The empty band left between two neighbouring clusters, in cloud units.
const CLUSTER_GAP: f64 = 20.0;
/// A title's height as a share of the cloud's rest-pose height: its 65 px of the 708 a 1440 by 900
/// window leaves free.
const TITLE_SHARE: f64 = 0.092;
/// A title box is about this many times as wide as it is tall: a domain name over its counts.
const TITLE_ASPECT: f64 = 2.4;
/// The title band, the pack's height and the lens settle in this many passes. Packing is discrete,
/// so later passes, never narrowing the band, stop at the first whose height leaves it whole.
const SETTLE_PASSES: usize = 3;
const SETTLE_PASSES_MAX: usize = 6;
/// Past about forty clusters the rows' titles outgrow the window and the band would grow without
/// end, so it stops at this many largest-cluster radii; titles that then collide give way when drawn.
const TITLE_BAND_CAP: f64 = 1.5;
/// The lens a pack is drawn with and the one its normalisation implies settle in this many passes.
const LENS_PASSES: usize = 3;
/// A little wider than tall, as the free area is: at 1.7 four titled clusters fall into one flat
/// row, and rounder than 1.4 the title band no longer settles clear at 30 clusters.
const ASPECT_WIDE: f64 = 1.4;
/// Like clusters packed wide can stand in one row, or three over one with a quarter of the pack
/// bare. Packed round, four stand two by two; three leave their row only once the pack is taller
/// than wide.
const ASPECT_RETRIES: [f64; 2] = [1.0, 0.8];
/// Past this many clusters the first pack stands: the retries cost a pack each, and their share of
/// the picture falls as clusters grow many.
const REPACK_MAX_CLUSTERS: usize = 100;
/// Depth spans this share of the pack's drawn height: deep enough that turning shows parallax,
/// shallow enough that far clusters stay legible.
const DEPTH_SHARE: f64 = 0.8;
/// The fit holds a whole turn on the canvas, so a wide or deep pack is drawn smaller at rest. One
/// drawn below this share of what its rest pose alone would allow is packed again.
const TURN_KEPT_SHARE: f64 = 0.9;
/// The packs tried then, the deeper first: the same pack shallower, or a little rounder, since
/// packing is discrete.
const TURN_DEPTH_SHARES: [f64; 2] = [0.4, 0.2];
const TURN_ASPECTS: [f64; 2] = [ASPECT_WIDE, 1.2];
const DEPTH_LEVELS: usize = 7;
const MIDDLE_LEVEL: usize = (DEPTH_LEVELS - 1) / 2;
/// Neighbours this many levels apart already read as near and far, so the other levels get used.
const DEPTH_APART_ENOUGH: usize = 2;
/// Clusters whose drawn centres lie within this many pair distances are screen neighbours and
/// stand at different depths.
const NEIGHBOUR_REACH: f64 = 1.6;

/// How far from its centre a cluster of `members` reaches.
pub(super) fn cluster_radius(members: usize) -> f64 {
    RADIUS_BASE + RADIUS_GAIN * libm::sqrt(members as f64)
}

/// The clusters to place: their radii in the domains' order, then the radius of the group no
/// domain holds when there is one, which stands at the centre.
struct Clusters {
    radii: Vec<f64>,
    loose: Option<usize>,
    /// The loose group first, then the domains from the widest.
    order: Vec<usize>,
}

/// One pack with its depths, back-projected through the rest pose.
struct Arranged {
    points: Vec<Point3>,
    /// Each centre as the rest pose draws it, y up, and its lens scale.
    drawn: Vec<[f64; 3]>,
    height: f64,
    /// The lens in cloud units; the cloud is brought to [`FIT_RADIUS`] only once it is settled.
    focal: Option<f64>,
    pack: Pack,
}

/// Each domain's cluster centre and the centre of the concepts no domain holds. A small pack that
/// reads poorly is packed again rounder, and one a turn would shrink is packed shallower.
/// O(k² · directions) a pass.
pub(super) fn cluster_anchors(radii: &[f64], loose_radius: Option<f64>) -> (Vec<Point3>, Point3) {
    if radii.is_empty() {
        return (Vec::new(), [0.0; 3]);
    }
    let mut by_size: Vec<usize> = (0..radii.len()).collect();
    by_size.sort_by(|&a, &b| radii[b].total_cmp(&radii[a]).then(a.cmp(&b)));
    let loose = loose_radius.map(|_| radii.len());
    let clusters = Clusters {
        radii: radii.iter().copied().chain(loose_radius).collect(),
        loose,
        order: loose.into_iter().chain(by_size).collect(),
    };
    let band_cap = TITLE_BAND_CAP * radii.iter().copied().fold(0.0, f64::max);
    let settle = |aspect, depth_share| clusters.settle(aspect, depth_share, band_cap);

    let mut placed = settle(ASPECT_WIDE, DEPTH_SHARE);
    if radii.len() <= REPACK_MAX_CLUSTERS {
        let mut read = reads_poorly(&placed.pack);
        for aspect in ASPECT_RETRIES {
            if !read.poorly {
                break;
            }
            let again = settle(aspect, DEPTH_SHARE);
            let again_read = reads_poorly(&again.pack);
            if !again_read.poorly || again_read.barest_quarter > read.barest_quarter {
                placed = again;
                read = again_read;
            }
        }
        placed = clusters.kept_through_a_turn(placed, settle);
    }
    let centre = loose.map_or([0.0; 3], |at| placed.points[at]);
    placed.points.truncate(radii.len());
    (placed.points, centre)
}

impl Clusters {
    /// Packs until the title band, the pack's height and the lens agree.
    fn settle(&self, aspect: f64, depth_share: f64, band_cap: f64) -> Arranged {
        let mut settled = self.arrange(0.0, 0.0, None, aspect);
        let mut band = 0.0_f64;
        for pass in 0..SETTLE_PASSES_MAX {
            band = band.max(TITLE_SHARE * settled.height).min(band_cap);
            let depth_half = (depth_share * settled.height) / 2.0;
            settled = self.arrange(band, depth_half, settled.focal, aspect);
            let whole = TITLE_SHARE * settled.height <= band || band >= band_cap;
            if pass + 1 >= SETTLE_PASSES && whole {
                break;
            }
        }
        settled
    }

    /// One pass: packs, gives depths, centres the drawn box and back-projects it.
    fn arrange(&self, band: f64, depth_half: f64, focal: Option<f64>, aspect: f64) -> Arranged {
        let grown = |towards: f64| focal.map_or(1.0, |f| f / (f + towards));
        let (near, far) = (grown(-depth_half), grown(depth_half));
        let title_half = (TITLE_ASPECT * band) / 2.0;
        let shape = |(i, &radius): (usize, &f64)| {
            let reach = radius * near;
            Footprint {
                reach,
                half_title: (Some(i) != self.loose).then(|| reach.max(title_half)),
                title_base: radius * far,
            }
        };
        let shapes: Vec<Footprint> = self.radii.iter().enumerate().map(shape).collect();
        let at = if self.radii.len() == 3 && self.loose.is_some() {
            pack_pair_over_loose(&shapes, &self.order, CLUSTER_GAP, band)
        } else {
            pack_discs(&shapes, &self.order, CLUSTER_GAP, band, aspect)
        };
        let depth: Vec<f64> = self
            .depth_levels(&shapes, &at)
            .into_iter()
            .map(|level| depth_half * (level as f64 / MIDDLE_LEVEL as f64 - 1.0))
            .collect();
        let mut drawn = self.back_project(&at, &depth, focal);
        for _ in 0..LENS_PASSES {
            drawn = self.back_project(&at, &depth, Some(drawn.lens));
        }
        Arranged {
            points: drawn.points,
            drawn: drawn.drawn,
            height: drawn.height,
            focal: Some(drawn.lens),
            pack: Pack { shapes, at },
        }
    }

    /// Depth levels in placement order: each cluster takes a level at least
    /// [`DEPTH_APART_ENOUGH`] from its screen neighbours' (else the farthest), then the least used,
    /// then the one keeping the depths' sum nearest zero, then the nearer. O(k²).
    fn depth_levels(&self, shapes: &[Footprint], at: &[[f64; 2]]) -> Vec<usize> {
        let mut level = vec![0_usize; shapes.len()];
        let mut used = [0_usize; DEPTH_LEVELS];
        // How far the levels so far lean from the middle one, counted from below it.
        let mut lean = 0_isize;
        let off_middle = |level: usize| level.cast_signed() - MIDDLE_LEVEL.cast_signed();
        let first_domain = usize::from(self.loose.is_some());
        for (k, &cluster) in self.order.iter().enumerate() {
            let chosen = if Some(cluster) == self.loose {
                MIDDLE_LEVEL
            } else if k == first_domain {
                1
            } else {
                let beside = |&&q: &&usize| {
                    let (dx, dy) = (at[cluster][0] - at[q][0], at[cluster][1] - at[q][1]);
                    let near =
                        NEIGHBOUR_REACH * (shapes[cluster].reach + shapes[q].reach + CLUSTER_GAP);
                    dx * dx + dy * dy < near * near
                };
                let mut apart = [DEPTH_APART_ENOUGH; DEPTH_LEVELS];
                for &q in self.order[..k].iter().filter(beside) {
                    for (l, apart) in apart.iter_mut().enumerate() {
                        *apart = (*apart).min(l.abs_diff(level[q]));
                    }
                }
                let worth = |l: usize| {
                    let balance = (lean + off_middle(l)).unsigned_abs();
                    (std::cmp::Reverse(apart[l]), used[l], balance, l)
                };
                (0..DEPTH_LEVELS).min_by_key(|&l| worth(l)).unwrap_or(0)
            };
            level[cluster] = chosen;
            used[chosen] += 1;
            if Some(cluster) != self.loose {
                lean += off_middle(chosen);
            }
        }
        level
    }

    /// World points drawn at `at` and camera depth `depth` through the rest pose with lens `focal`
    /// (`None`: no perspective), the domains' drawn box centred on the spin axis. O(k).
    fn back_project(&self, at: &[[f64; 2]], depth: &[f64], focal: Option<f64>) -> Projected {
        let scale: Vec<f64> = depth
            .iter()
            .map(|z| focal.map_or(1.0, |f| f / (f + z)))
            .collect();
        let (mut low, mut high) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
        for (i, radius) in self.radii.iter().enumerate() {
            if Some(i) == self.loose {
                continue;
            }
            for axis in 0..2 {
                low[axis] = low[axis].min(at[i][axis] - radius * scale[i]);
                high[axis] = high[axis].max(at[i][axis] + radius * scale[i]);
            }
        }
        let mid = [
            f64::midpoint(low[0], high[0]),
            f64::midpoint(low[1], high[1]),
        ];
        let (cy, sy) = (libm::cos(REST_YAW), libm::sin(REST_YAW));
        let (cp, sp) = (libm::cos(REST_PITCH), libm::sin(REST_PITCH));
        let mut farthest = 0.0_f64;
        let mut points = Vec::with_capacity(self.radii.len());
        for (i, radius) in self.radii.iter().enumerate() {
            let x = (at[i][0] - mid[0]) / scale[i];
            let y = (at[i][1] - mid[1]) / scale[i];
            let z = depth[i];
            let ahead = y * sp + z * cp;
            let point = [x * cy + ahead * sy, y * cp - z * sp, -x * sy + ahead * cy];
            farthest = farthest.max(length(point) + radius);
            points.push(point);
        }
        let drawn = (0..self.radii.len())
            .map(|i| [at[i][0] - mid[0], at[i][1] - mid[1], scale[i]])
            .collect();
        Projected {
            points,
            drawn,
            height: high[1] - low[1],
            lens: (FOCAL * farthest) / FIT_RADIUS,
        }
    }

    /// `placed`, or when a whole turn costs it more than [`TURN_KEPT_SHARE`] allows, the first pack
    /// tried that gives the size back, else the one drawn largest.
    fn kept_through_a_turn(
        &self,
        placed: Arranged,
        settle: impl Fn(f64, f64) -> Arranged,
    ) -> Arranged {
        let zooms = self.zooms(&placed);
        let wanted = zooms.rest * TURN_KEPT_SHARE;
        let mut best = placed;
        let mut best_held = zooms.held;
        for depth_share in TURN_DEPTH_SHARES {
            for aspect in TURN_ASPECTS {
                if best_held >= wanted {
                    return best;
                }
                let again = settle(aspect, depth_share);
                let held = self.zooms(&again).held;
                if held > best_held && !reads_poorly(&again.pack).poorly {
                    best = again;
                    best_held = held;
                }
            }
        }
        best
    }

    /// The fit holds concepts' centres, so a lone concept takes no room. O(k).
    fn zooms(&self, arranged: &Arranged) -> turn::Zooms {
        let alone = cluster_radius(1);
        let reach = |radius: &f64| if *radius > alone { *radius } else { 0.0 };
        let reaches: Vec<f64> = self.radii.iter().map(reach).collect();
        let lens = arranged.focal.unwrap_or(FOCAL);
        turn::zooms(&arranged.points, &arranged.drawn, &reaches, lens)
    }
}

struct Projected {
    points: Vec<Point3>,
    drawn: Vec<[f64; 3]>,
    height: f64,
    /// The lens the points' own normalisation implies.
    lens: f64,
}

#[cfg(test)]
mod tests;
