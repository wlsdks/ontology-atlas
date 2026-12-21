use super::{
    CLUSTER_GAP, NEIGHBOUR_REACH, TITLE_ASPECT, TITLE_SHARE, cluster_anchors, cluster_radius,
};
use crate::neural::{FIT_RADIUS, FOCAL, REST_PITCH, REST_YAW, length};

/// The settling passes hold the title band and the drawn scale to within this share.
const SETTLED: f64 = 0.01;

/// A cluster as the rest pose draws it, y up.
#[derive(Clone, Copy, Debug)]
struct Disc {
    x: f64,
    y: f64,
    r: f64,
    depth: f64,
}

struct Span {
    low: f64,
    high: f64,
}

impl Span {
    fn of(discs: &[Disc], at: impl Fn(&Disc) -> f64) -> Self {
        let low = discs
            .iter()
            .map(|d| at(d) - d.r)
            .fold(f64::INFINITY, f64::min);
        let high = discs
            .iter()
            .map(|d| at(d) + d.r)
            .fold(f64::NEG_INFINITY, f64::max);
        Self { low, high }
    }

    fn size(&self) -> f64 {
        self.high - self.low
    }

    fn middle(&self) -> f64 {
        f64::midpoint(self.low, self.high)
    }
}

struct Drawn {
    titled: Vec<Disc>,
    loose: Option<Disc>,
    gap: f64,
    band: f64,
}

impl Drawn {
    fn across(&self) -> Span {
        Span::of(&self.titled, |d| d.x)
    }

    fn up(&self) -> Span {
        Span::of(&self.titled, |d| d.y)
    }
}

/// The clusters of domains with so many `members`, once the cloud is brought to its size.
fn drawn(members: &[usize], loose_members: usize) -> Drawn {
    let mut radii: Vec<f64> = members.iter().map(|&count| cluster_radius(count)).collect();
    let loose = (loose_members > 0).then(|| cluster_radius(loose_members));
    let (mut points, centre) = cluster_anchors(&radii, loose);
    points.extend(loose.map(|_| centre));
    radii.extend(loose);
    let farthest = points.iter().zip(&radii).map(|(p, r)| length(*p) + r);
    let norm = FIT_RADIUS / farthest.fold(0.0, f64::max);
    let (cy, sy) = (REST_YAW.cos(), REST_YAW.sin());
    let (cp, sp) = (REST_PITCH.cos(), REST_PITCH.sin());
    let mut titled: Vec<Disc> = points
        .iter()
        .zip(&radii)
        .map(|(p, r)| {
            let [x, y, z] = p.map(|v| v * norm);
            let ahead = x * sy + z * cy;
            let depth = ahead * cp - y * sp;
            let scale = FOCAL / (FOCAL + depth);
            Disc {
                x: (x * cy - z * sy) * scale,
                y: (y * cp + ahead * sp) * scale,
                r: r * norm * scale,
                depth,
            }
        })
        .collect();
    let everyone = Span::of(&titled, |d| d.y);
    Drawn {
        loose: loose.and_then(|_| titled.pop()),
        titled,
        gap: CLUSTER_GAP * norm,
        band: TITLE_SHARE * everyone.size(),
    }
}

fn apart(a: &Disc, b: &Disc) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}

/// How much of the required room two clusters leave, 1 at exactly enough: `gap` between the discs,
/// between each title box (`band` tall, standing on its disc) and the other disc, and between the
/// titles.
fn clearance(a: &Disc, b: &Disc, gap: f64, band: f64, b_titled: bool) -> f64 {
    let half = |d: &Disc| d.r.max((TITLE_ASPECT * band) / 2.0);
    let title_to = |d: &Disc, other: &Disc| {
        let nx = other.x.clamp(d.x - half(d), d.x + half(d));
        let ny = other.y.clamp(d.y + d.r, d.y + d.r + band);
        (other.x - nx).hypot(other.y - ny) / (other.r + gap)
    };
    let mut room = (apart(a, b) / (a.r + b.r + gap)).min(title_to(a, b));
    if b_titled {
        let across = (a.x - b.x).abs() / (half(a) + half(b) + gap);
        let up = (a.y + a.r - b.y - b.r).abs() / (band + gap);
        room = room.min(title_to(b, a)).min(across.max(up));
    }
    room
}

fn mixed(count: usize) -> Vec<usize> {
    let sizes = [40, 3, 17, 1, 9, 26, 5, 12, 21, 7, 33, 14, 0];
    (0..count).map(|i| sizes[i % sizes.len()]).collect()
}

fn pairs(discs: &[Disc]) -> impl Iterator<Item = (&Disc, &Disc)> {
    let later = |i: usize| discs[i + 1..].iter();
    discs
        .iter()
        .enumerate()
        .flat_map(move |(i, a)| later(i).map(move |b| (a, b)))
}

#[test]
fn mixed_clusters_stand_a_gap_apart_with_their_titles() {
    for count in [2, 4, 9, 13, 30] {
        let Drawn {
            titled, gap, band, ..
        } = drawn(&mixed(count), 0);
        for (a, b) in pairs(&titled) {
            let room = clearance(a, b, gap, band, true);
            assert!(
                room >= 1.0 - SETTLED,
                "{count} clusters: {a:?} and {b:?} leave {room}"
            );
        }
    }
}

#[test]
fn two_hundred_clusters_stand_a_gap_apart_though_their_titles_outgrow_the_window() {
    let Drawn { titled, gap, .. } = drawn(&mixed(200), 0);
    for (a, b) in pairs(&titled) {
        assert!(apart(a, b) / (a.r + b.r + gap) >= 1.0 - SETTLED);
    }
}

#[test]
fn the_rest_pose_is_centred() {
    for count in [2, 9, 30] {
        let pack = drawn(&mixed(count), 0);
        for span in [pack.across(), pack.up()] {
            assert!(2.0 * span.middle().abs() / span.size() < SETTLED);
        }
    }
}

#[test]
fn like_clusters_round_a_loose_group_stand_in_more_than_one_row() {
    for count in [3, 4, 9, 13] {
        let pack = drawn(&vec![15; count], 1);
        let mut rows: Vec<i64> = pack
            .titled
            .iter()
            .map(|d| (d.y / d.r).round() as i64)
            .collect();
        rows.sort_unstable();
        rows.dedup();
        assert!(rows.len() > 1, "{count} clusters");
    }
    let near_equal: [&[usize]; 5] = [
        &[42, 42, 42],
        &[62, 47, 37],
        &[20, 20, 20, 20],
        &[30, 29, 28, 27],
        &[33, 31, 29, 28],
    ];
    for members in near_equal {
        let pack = drawn(members, 1);
        assert!(pack.across().size() / pack.up().size() < 2.0, "{members:?}");
    }
}

#[test]
fn four_like_clusters_take_a_quarter_of_the_pack_each() {
    let pack = drawn(&[24, 24, 18, 25], 1);
    let (across, up) = (pack.across().middle(), pack.up().middle());
    let mut quarters: Vec<_> = pack
        .titled
        .iter()
        .map(|d| (d.x > across, d.y > up))
        .collect();
    quarters.sort_unstable();
    quarters.dedup();
    assert_eq!(quarters.len(), 4);
}

#[test]
fn nine_equal_clusters_fill_their_middle_and_screen_neighbours_differ_in_depth() {
    let pack = drawn(&[15; 9], 0);
    let (across, up) = (pack.across().middle(), pack.up().middle());
    let middle = |d: &&Disc| (d.x - across).hypot(d.y - up) < 2.0 * d.r;
    assert!(pack.titled.iter().any(|d| middle(&d)));

    let mut depths: Vec<f64> = pack.titled.iter().map(|d| d.depth).collect();
    depths.sort_by(f64::total_cmp);
    let span = depths[8] - depths[0];
    depths.dedup_by(|a, b| (*a - *b).abs() < span * 1e-3);
    assert!(depths.len() >= 4);
    let mut neighbours = 0;
    for (a, b) in pairs(&pack.titled) {
        if apart(a, b) < NEIGHBOUR_REACH * (a.r + b.r + pack.gap) {
            neighbours += 1;
            assert!((a.depth - b.depth).abs() >= span * 1e-6, "{a:?} and {b:?}");
        }
    }
    assert!(neighbours > 0);
    let by_depth = |a: &&Disc, b: &&Disc| a.depth.total_cmp(&b.depth);
    let nearest = pack.titled.iter().min_by(by_depth).unwrap();
    let farthest = pack.titled.iter().max_by(by_depth).unwrap();
    assert!(nearest.r > farthest.r);
}

#[test]
fn a_loose_group_stands_at_the_centre_clear_of_every_cluster() {
    for count in [4, 13] {
        let pack = drawn(&mixed(count), 6);
        let loose = pack.loose.unwrap();
        let smallest = pack.titled.iter().map(|d| d.r).fold(loose.r, f64::min);
        let off = (loose.x - pack.across().middle()).hypot(loose.y - pack.up().middle());
        assert!(off < 2.0 * smallest + pack.gap, "{count} clusters");
        for cluster in &pack.titled {
            assert!(clearance(cluster, &loose, pack.gap, pack.band, false) >= 1.0 - SETTLED);
        }
    }
}

#[test]
fn two_clusters_stand_as_close_as_their_titles_allow_with_the_loose_group_under_them() {
    for members in [[6, 6], [20, 4]] {
        let pack = drawn(&members, 1);
        let (a, b, loose) = (pack.titled[0], pack.titled[1], pack.loose.unwrap());
        assert!(clearance(&a, &b, pack.gap, pack.band, true) < 1.05);
        assert!(loose.y < a.y.min(b.y));
        assert!(loose.x > a.x.min(b.x) && loose.x < a.x.max(b.x));
        for cluster in [a, b] {
            assert!(clearance(&cluster, &loose, pack.gap, pack.band, false) >= 1.0 - SETTLED);
        }
    }
}
