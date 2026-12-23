//! Room beside concepts a session already showed: the least straight move that takes a shape off
//! everything that keeps its place, for a member whose fan outgrew its gap and for a domain whose
//! star grew into its neighbour.

use std::f64::consts::PI;

use crate::seed::hypot;
use crate::stop::Stop;
use crate::{Bounds, LayoutTokens, Point, grow};

/// Bearings a move is tried on.
const BEARINGS: u32 = 72;
/// Blockers one bearing may leave behind before it is given up: a place so far out that adding a
/// step no longer changes it would otherwise never come clear.
const MAX_STEPS: u32 = 512;
/// Rounding a pair standing exactly at its distance may be out by.
const TOUCH: f64 = 1e-6;
/// Disc pairs two stars are compared by; larger ones are kept apart by their outer circles.
const MAX_DISC_PAIRS: usize = 16_384;

/// Two points that keep `keep` between them: `to` stays, `from` moves.
#[derive(Clone, Copy)]
pub(crate) struct Pair {
    pub from: Point,
    pub to: Point,
    pub keep: f64,
}

impl Pair {
    /// How far along the unit vector `along` a move that has gone `gone` must go for this pair to
    /// come clear, or `None` when it is clear there. O(1).
    fn clears_at(&self, along: Point, gone: f64) -> Option<f64> {
        let (dx, dy) = (self.to.x - self.from.x, self.to.y - self.from.y);
        let apart = hypot(dx - along.x * gone, dy - along.y * gone);
        if apart >= self.keep - TOUCH {
            return None;
        }
        let ahead = dx * along.x + dy * along.y;
        let aside = dx * along.y - dy * along.x;
        Some(ahead + libm::sqrt((self.keep * self.keep - aside * aside).max(0.0)))
    }
}

/// How far a box must go along the unit vector `along`, having gone `gone`, to leave `wall`; `None`
/// when it is off it there. O(1).
pub(crate) fn leaves_wall_at(shape: Bounds, wall: Bounds, along: Point, gone: f64) -> Option<f64> {
    // From where to where along the way the two overlap on one axis.
    let overlap = |lo: f64, hi: f64, from: f64, to: f64, along: f64| {
        if along.abs() < 1e-9 {
            let over = hi > from + TOUCH && lo < to - TOUCH;
            return over.then_some((f64::NEG_INFINITY, f64::INFINITY));
        }
        let (a, b) = ((from - hi) / along, (to - lo) / along);
        Some((a.min(b), a.max(b)))
    };
    let (from_x, to_x) = overlap(shape.min_x, shape.max_x, wall.min_x, wall.max_x, along.x)?;
    let (from_y, to_y) = overlap(shape.min_y, shape.max_y, wall.min_y, wall.max_y, along.y)?;
    let (from, to) = (from_x.max(from_y), to_x.min(to_y));
    (from < to - TOUCH && gone > from + TOUCH && gone < to - TOUCH).then_some(to)
}

/// The least straight move, of those on `BEARINGS`, after which `blocked` names no blocker.
/// `blocked` answers, for a unit vector and how far the move has gone, how far it must go to leave
/// the blockers it stands on. `None` when no bearing comes clear or `stop` answered yes; asked once
/// a bearing. O(BEARINGS · blockers left behind · blocked).
pub(crate) fn least_move(
    blocked: impl Fn(Point, f64) -> Option<f64>,
    stop: &Stop<'_>,
) -> Option<Point> {
    let mut best: Option<(f64, Point)> = None;
    for k in 0..BEARINGS {
        if stop.now() {
            return None;
        }
        let bearing = 2.0 * PI * f64::from(k) / f64::from(BEARINGS);
        let along = Point {
            x: libm::cos(bearing),
            y: libm::sin(bearing),
        };
        let shortest = best.map_or(f64::INFINITY, |(length, _)| length);
        let mut gone = 0.0;
        for _ in 0..MAX_STEPS {
            let Some(next) = blocked(along, gone) else {
                best = Some((gone, along));
                break;
            };
            gone = next;
            if gone >= shortest || !gone.is_finite() {
                break;
            }
        }
    }
    best.map(|(length, along)| Point {
        x: along.x * length,
        y: along.y * length,
    })
}

/// The farthest any of `pairs` still blocking must be left behind. O(pairs).
pub(crate) fn farthest(pairs: impl Iterator<Item = Pair>, along: Point, gone: f64) -> Option<f64> {
    pairs
        .filter_map(|pair| pair.clears_at(along, gone))
        .fold(None, |far: Option<f64>, at| {
            Some(far.map_or(at, |f| f.max(at)))
        })
}

/// A disc about a domain's centre.
#[derive(Clone, Copy)]
pub(crate) struct Disc {
    pub offset: Point,
    pub r: f64,
}

/// A domain with its members, as one shape.
pub(crate) struct Star {
    pub centre: Point,
    /// Whether this session showed every member where it stands: such a star never moves.
    pub settled: bool,
    members: Vec<Disc>,
    /// The domain's title, kept clear only by a star that has to move anyway.
    title: [Disc; 2],
    /// The circle its members end in, and the one its title ends in too.
    fan: f64,
    whole: f64,
    /// The box round all it draws, about its centre.
    bounds: Bounds,
}

impl Star {
    /// O(members).
    pub(crate) fn new(
        centre: Point,
        settled: bool,
        members: Vec<Disc>,
        title: [Disc; 2],
        tokens: &LayoutTokens,
    ) -> Self {
        let end = |disc: &Disc| hypot(disc.offset.x, disc.offset.y) + disc.r;
        let fan = members
            .iter()
            .fold(tokens.domain_clearance, |far, m| far.max(end(m)));
        let whole = title.iter().fold(fan, |far, t| far.max(end(t)));
        let mut bounds = Bounds {
            min_x: 0.0,
            min_y: 0.0,
            max_x: 0.0,
            max_y: 0.0,
        };
        grow(
            &mut bounds,
            Point { x: 0.0, y: 0.0 },
            tokens.domain_clearance / 2.0,
        );
        for disc in members.iter().chain(&title) {
            grow(&mut bounds, disc.offset, disc.r);
        }
        Self {
            centre,
            settled,
            members,
            title,
            fan,
            whole,
            bounds,
        }
    }

    /// Whether it would stand at `at` with a first layout's room from every settled star, the hub
    /// and the walls. O(stars + walls + disc pairs of the stars near it).
    pub(crate) fn is_clear_at(
        &self,
        at: Point,
        stars: &[Self],
        keep: Keep<'_>,
        tokens: &LayoutTokens,
    ) -> bool {
        let (dx, dy) = (at.x - self.centre.x, at.y - self.centre.y);
        let gone = hypot(dx, dy);
        let along = if gone > TOUCH {
            Point {
                x: dx / gone,
                y: dy / gone,
            }
        } else {
            Point { x: 1.0, y: 0.0 }
        };
        leaves_at(self, stars, keep, Room::Full, tokens, along, gone).is_none()
    }

    /// Whether nothing is drawn over it where it stands, and it reaches into no wall.
    pub(crate) fn is_bare(&self, stars: &[Self], keep: Keep<'_>, tokens: &LayoutTokens) -> bool {
        let still = Point { x: 1.0, y: 0.0 };
        leaves_at(self, stars, keep, Room::Bare, tokens, still, 0.0).is_none()
    }

    /// The least move that gives it a first layout's room; see `least_move`.
    pub(crate) fn least_clear(
        &self,
        stars: &[Self],
        keep: Keep<'_>,
        tokens: &LayoutTokens,
        stop: &Stop<'_>,
    ) -> Option<Point> {
        least_move(
            |along, gone| leaves_at(self, stars, keep, Room::Full, tokens, along, gone),
            stop,
        )
    }

    /// The box round all it draws.
    pub(crate) fn stands(&self) -> Bounds {
        Bounds {
            min_x: self.centre.x + self.bounds.min_x,
            min_y: self.centre.y + self.bounds.min_y,
            max_x: self.centre.x + self.bounds.max_x,
            max_y: self.centre.y + self.bounds.max_y,
        }
    }
}

/// What a moving star keeps off beside the stars that are settled.
#[derive(Clone, Copy, Default)]
pub(crate) struct Keep<'a> {
    /// The clearance of the project the stars stand about.
    pub hub: Option<f64>,
    /// Boxes nothing of it, title included, may reach into: what other projects draw.
    pub walls: &'a [Bounds],
}

/// How far two stars stand apart: enough that neither is drawn over the other, or the room a first
/// layout gives them, titles included.
#[derive(Clone, Copy, PartialEq)]
enum Room {
    Bare,
    Full,
}

/// Visits every pair `moving` keeps from `other`: member from member, and each domain's centre
/// from the other's members, which also stay outside a star they are not part of unless they are
/// nearer their own domain. Stars past `MAX_DISC_PAIRS` keep their outer circles apart instead.
/// Without a list, since a folder of large stars has millions of pairs.
/// O(members of both, multiplied), or O(1) for circles.
fn each_pair(
    moving: &Star,
    other: &Star,
    room: Room,
    tokens: &LayoutTokens,
    mut visit: impl FnMut(Pair),
) {
    let gap = if room == Room::Full {
        tokens.cluster_gap
    } else {
        0.0
    };
    if room == Room::Full && moving.members.len() * other.members.len() > MAX_DISC_PAIRS {
        visit(Pair {
            from: moving.centre,
            to: other.centre,
            keep: moving.whole + other.whole + gap,
        });
        return;
    }
    let at = |star: &Star, disc: &Disc| Point {
        x: star.centre.x + disc.offset.x,
        y: star.centre.y + disc.offset.y,
    };
    let title_of = |star: &'_ Star| -> Vec<Disc> {
        if room == Room::Full {
            star.title.to_vec()
        } else {
            Vec::new()
        }
    };
    let (my_title, their_title) = (title_of(moving), title_of(other));
    for a in moving.members.iter().chain(&my_title) {
        for b in other.members.iter().chain(&their_title) {
            visit(Pair {
                from: at(moving, a),
                to: at(other, b),
                keep: a.r + b.r + gap,
            });
        }
    }
    let clearance = tokens.domain_clearance;
    // A member nearer its own domain may stand inside the other's circle; any other keeps out.
    let from_centre = |member: &Disc, fan: f64| {
        (clearance + member.r + gap)
            .max(hypot(member.offset.x, member.offset.y).min(fan + member.r))
    };
    for a in &moving.members {
        visit(Pair {
            from: at(moving, a),
            to: other.centre,
            keep: from_centre(a, other.fan),
        });
    }
    for b in &other.members {
        visit(Pair {
            from: moving.centre,
            to: at(other, b),
            keep: from_centre(b, moving.fan),
        });
    }
    visit(Pair {
        from: moving.centre,
        to: other.centre,
        keep: 2.0 * clearance + gap,
    });
}

/// How far `moving`, `gone` along `along`, must go to leave every settled star, the project's disc
/// and every wall it stands on; `None` when it is clear there. Two stars whose circles stand apart
/// are clear, whatever their discs. O(stars + walls + disc pairs of the stars near it).
fn leaves_at(
    moving: &Star,
    stars: &[Star],
    keep: Keep<'_>,
    room: Room,
    tokens: &LayoutTokens,
    along: Point,
    gone: f64,
) -> Option<f64> {
    let mut far: Option<f64> = None;
    let mut leave = |pair: Pair| {
        if let Some(at) = pair.clears_at(along, gone) {
            far = Some(far.map_or(at, |f| f.max(at)));
        }
    };
    let circle = |star: &Star| match room {
        Room::Bare => star.fan,
        Room::Full => star.whole,
    };
    let gap = if room == Room::Full {
        tokens.cluster_gap
    } else {
        0.0
    };
    for other in stars.iter().filter(|star| star.settled) {
        let round = Pair {
            from: moving.centre,
            to: other.centre,
            keep: circle(moving) + circle(other) + gap,
        };
        if round.clears_at(along, gone).is_some() {
            each_pair(moving, other, room, tokens, &mut leave);
        }
    }
    let own = moving.stands();
    let walls = (keep.walls.iter()).filter_map(|&wall| leaves_wall_at(own, wall, along, gone));
    let past = walls.fold(None, |far: Option<f64>, at| {
        Some(far.map_or(at, |f| f.max(at)))
    });
    if let Some(hub) = keep.hub {
        let to = Point { x: 0.0, y: 0.0 };
        // The project's name grows with the zoom out; only its disc is drawn over.
        let hub = match room {
            Room::Bare => hub.min(tokens.domain_clearance),
            Room::Full => hub,
        };
        leave(Pair {
            from: moving.centre,
            to,
            keep: hub + tokens.domain_clearance,
        });
        for member in &moving.members {
            leave(Pair {
                from: Point {
                    x: moving.centre.x + member.offset.x,
                    y: moving.centre.y + member.offset.y,
                },
                to,
                keep: hub + member.r,
            });
        }
    }
    past.map_or(far, |past| Some(far.map_or(past, |f| f.max(past))))
}

/// Moves each star that is not settled off the ones that are, in order, as little as it must; one
/// that already stands clear, and every settled one, keeps its place. A star that has moved counts
/// as settled for those after it, so no two are left one over the other. O(moving stars · blockers left behind · `leaves_at`), asking `stop` once a star and
/// once a bearing.
pub(crate) fn clear_grown(
    stars: &mut [Star],
    keep: Keep<'_>,
    tokens: &LayoutTokens,
    stop: &Stop<'_>,
) {
    for k in 0..stars.len() {
        if stop.now() {
            return;
        }
        let Some(moving) = stars.get(k).filter(|star| !star.settled) else {
            continue;
        };
        let shift = (!moving.is_bare(stars, keep, tokens))
            .then(|| moving.least_clear(stars, keep, tokens, stop))
            .flatten();
        if let Some(star) = stars.get_mut(k) {
            if let Some(shift) = shift {
                star.centre.x += shift.x;
                star.centre.y += shift.y;
            }
            star.settled = true;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stop::tests::After;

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

    /// A star of eight members at `spread` from a centre at `x`.
    fn star(x: f64, spread: f64, settled: bool) -> Star {
        let members = (0..8)
            .map(|k| {
                let angle = PI * f64::from(k) / 4.0;
                Disc {
                    offset: Point {
                        x: libm::cos(angle) * spread,
                        y: libm::sin(angle) * spread,
                    },
                    r: 18.0,
                }
            })
            .collect();
        let title = Disc {
            offset: Point { x: 0.0, y: 40.0 },
            r: 20.0,
        };
        Star::new(Point { x, y: 0.0 }, settled, members, [title; 2], &tokens())
    }

    fn placed(stars: &[Star]) -> Vec<(f64, f64)> {
        stars.iter().map(|s| (s.centre.x, s.centre.y)).collect()
    }

    #[test]
    fn a_grown_star_that_still_has_its_room_stays_and_one_over_another_moves_alone() {
        let mut clear = [star(0.0, 100.0, true), star(240.0, 100.0, false)];
        clear_grown(&mut clear, Keep::default(), &tokens(), &Stop::never());
        assert_eq!(placed(&clear), vec![(0.0, 0.0), (240.0, 0.0)]);

        let mut over = [
            star(0.0, 100.0, true),
            star(150.0, 100.0, false),
            star(600.0, 100.0, true),
        ];
        clear_grown(&mut over, Keep::default(), &tokens(), &Stop::never());
        let at = placed(&over);
        assert_eq!(
            (at[0], at[2]),
            ((0.0, 0.0), (600.0, 0.0)),
            "the others stay"
        );
        assert_ne!(at[1], (150.0, 0.0));
        let still = Point { x: 1.0, y: 0.0 };
        for star in &mut over {
            star.settled = !star.settled;
        }
        assert_eq!(
            leaves_at(
                &over[0],
                &over,
                Keep::default(),
                Room::Full,
                &tokens(),
                still,
                0.0
            ),
            None,
            "it came clear with a first layout's room"
        );
    }

    #[test]
    fn two_stars_that_grew_at_once_are_not_left_over_each_other() {
        let mut stars = [star(0.0, 100.0, false), star(20.0, 100.0, false)];
        let hub = Some(110.0);
        clear_grown(
            &mut stars,
            Keep { hub, walls: &[] },
            &tokens(),
            &Stop::never(),
        );
        let at = placed(&stars);
        assert!(
            hypot(at[0].0 - at[1].0, at[0].1 - at[1].1) > 200.0,
            "{at:?}"
        );
        assert!(
            at.iter().all(|&(x, y)| hypot(x, y) > 58.0 + 110.0 - 0.01),
            "{at:?}"
        );
    }

    #[test]
    fn a_new_star_leaves_every_wall_and_no_farther_than_it_must() {
        let wall = Bounds {
            min_x: -400.0,
            min_y: -150.0,
            max_x: 400.0,
            max_y: 900.0,
        };
        let walls = [wall];
        let keep = Keep {
            hub: None,
            walls: &walls,
        };
        let mut stars = [star(0.0, 100.0, false)];
        clear_grown(&mut stars, keep, &tokens(), &Stop::never());
        let stands = stars[0].stands();
        assert!(
            (stands.max_y - wall.min_y).abs() < 1e-3,
            "just over it: {stands:?}"
        );
        assert!(stars[0].centre.x.abs() < 1e-3);
        let mut clear = [star(700.0, 100.0, false)];
        clear_grown(&mut clear, keep, &tokens(), &Stop::never());
        assert_eq!(placed(&clear), vec![(700.0, 0.0)]);
    }

    #[test]
    fn a_move_ends_where_no_step_changes_a_place_and_when_it_is_stopped() {
        let far = Pair {
            from: Point { x: 1e30, y: 1e30 },
            to: Point { x: 1e30, y: 1e30 },
            keep: 10.0,
        };
        let pushed = |along, gone| farthest([far].into_iter(), along, gone);
        least_move(pushed, &Stop::never());
        let endless = |_: Point, gone: f64| Some(gone);
        assert_eq!(least_move(endless, &Stop::never()), None);
        let after = After::new(2);
        let asked = || after.ask();
        assert_eq!(least_move(endless, &Stop::new(&asked)), None);
        assert_eq!(after.calls(), 2);
    }
}
