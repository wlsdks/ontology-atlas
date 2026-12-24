//! What a save does to the places a session showed before anything is laid out: a concept that comes
//! back takes the place it had while that is still clear, and a project written over domains already
//! on the map gets its mark among them, so none of them moves for it.

use std::borrow::Cow;
use std::collections::HashMap;

use super::arrange::moved;
use super::held::{ELEMENT_APART, MEMBER_SLACK};
use super::walls::Walls;
use super::{Grounds, ORIGIN, Part, shifted};
use crate::cluster::reach_with;
use crate::fit::FitFrame;
use crate::room::{Pair, least_move, leaves_wall_at};
use crate::seed::hypot;
use crate::stop::Stop;
use crate::{Bounds, Domain, Pins, Point, direct_item_id};

/// Side of the cells what stands is filed by, as a share of the clearance round a domain.
const CELL_OF_CLEARANCE: f64 = 4.0;
/// The same side at least in px of the map shown, whose names are what a new mark is filed among.
const CELL_PX: f64 = 80.0;
/// The px a new mark's disc keeps from every other disc.
pub(super) const MARK_AIR_PX: f64 = 4.0;

/// An item of a domain: its id and its elements.
type Member<'a> = (Cow<'a, str>, &'a [String]);

/// Every disc that stands.
struct Standing<'a> {
    grounds: &'a Grounds<'a>,
    /// How many elements each capability holds.
    fans: HashMap<&'a str, &'a [String]>,
    at: HashMap<String, Point>,
    discs: Vec<(Point, f64)>,
    walls: Walls,
}

fn round((at, r): (Point, f64)) -> Bounds {
    Bounds {
        min_x: at.x - r,
        min_y: at.y - r,
        max_x: at.x + r,
        max_y: at.y + r,
    }
}

impl<'a> Standing<'a> {
    fn members(&self, domain: &'a Domain) -> Vec<Member<'a>> {
        let direct = (!domain.direct_element_ids.is_empty()).then(|| {
            (
                Cow::Owned(direct_item_id(&domain.id)),
                domain.direct_element_ids.as_slice(),
            )
        });
        let capabilities = domain.capability_ids.iter().map(|id| {
            let fan = self.fans.get(id.as_str()).copied().unwrap_or_default();
            (Cow::Borrowed(id.as_str()), fan)
        });
        capabilities.chain(direct).collect()
    }

    /// The disc of an item, in `places`.
    fn disc_of(
        &self,
        member: &Member<'_>,
        places: &HashMap<String, Point>,
    ) -> Option<(Point, f64)> {
        let at = *places.get(member.0.as_ref())?;
        Some((at, reach_with(member.1.len(), self.grounds.input.tokens)))
    }

    /// The discs of a domain and its items that `places` has.
    fn discs_of(&self, domain: &'a Domain, places: &HashMap<String, Point>) -> Vec<(Point, f64)> {
        let r = self.grounds.input.tokens.domain_clearance / 2.0;
        let members = self.members(domain);
        let own = places.get(&domain.id).map(|&at| (at, r));
        let items = members.iter().filter_map(|m| self.disc_of(m, places));
        own.into_iter().chain(items).collect()
    }

    /// Whether nothing that stands is drawn under any of `discs`. O(what is near them).
    fn clear(&self, discs: &[(Point, f64)]) -> bool {
        discs.iter().all(|&(at, r)| {
            let near = self.walls.over(round((at, r)));
            let mut near = near.filter_map(|(k, _)| self.discs.get(k));
            at.x.is_finite()
                && at.y.is_finite()
                && near.all(|&(other, of)| {
                    hypot(other.x - at.x, other.y - at.y) >= r + of - MEMBER_SLACK
                })
        })
    }

    fn stand(&mut self, discs: &[(Point, f64)]) {
        for &disc in discs {
            self.walls.file(self.discs.len(), round(disc));
            self.discs.push(disc);
        }
    }

    /// Takes the places `from` has for `ids`, which draw `discs`, when all of them are clear.
    fn take_back(
        &mut self,
        ids: impl Iterator<Item = &'a String>,
        discs: &[(Point, f64)],
        from: &HashMap<String, Point>,
    ) {
        if discs.is_empty() || !self.clear(discs) {
            return;
        }
        self.stand(discs);
        self.at
            .extend(ids.filter_map(|id| Some((id.clone(), *from.get(id)?))));
    }

    /// The concepts of `part` a save brought back stand where `from` says they stood, while nothing
    /// has taken the place: a project and a domain as a whole, or not at all.
    fn bring_back(&mut self, part: &'a Part<'a>, mark: Option<f64>, from: &HashMap<String, Point>) {
        let project = part.ground.project_id.as_ref();
        let mark_disc = (project.and_then(|id| from.get(id)).zip(mark)).map(|(&at, r)| (at, r));
        let known = part
            .held
            .iter()
            .chain(project)
            .any(|id| self.at.contains_key(id));
        if !known {
            let mut discs: Vec<(Point, f64)> = mark_disc.into_iter().collect();
            for domain in &part.model.domains {
                discs.extend(self.discs_of(domain, from));
            }
            self.take_back(part.held.iter().chain(project), &discs, from);
            return;
        }
        if let Some(disc) = mark_disc {
            self.take_back(project.into_iter(), &[disc], from);
        }
        for domain in &part.model.domains {
            let members = self.members(domain);
            let elements = |member: &Member<'a>| member.1.iter();
            if !self.at.contains_key(&domain.id) {
                let discs = self.discs_of(domain, from);
                if from.contains_key(&domain.id) {
                    let ids = std::iter::once(&domain.id)
                        .chain(&domain.capability_ids)
                        .chain(members.iter().flat_map(elements));
                    self.take_back(ids, &discs, from);
                    self.take_direct(domain, from);
                }
                continue;
            }
            for member in &members {
                let id = member.0.as_ref();
                if self.at.contains_key(id) {
                    self.take_elements(member, from);
                } else if let Some(disc) = self.disc_of(member, from) {
                    let own = domain.capability_ids.iter().filter(|one| *one == id);
                    self.take_back(own.chain(elements(member)), &[disc], from);
                    self.take_direct(domain, from);
                }
            }
        }
    }

    /// A domain's elements outside any capability stand round an item no list of concepts names.
    fn take_direct(&mut self, domain: &Domain, from: &HashMap<String, Point>) {
        let id = direct_item_id(&domain.id);
        let first = domain.direct_element_ids.first();
        if first.is_some_and(|element| self.at.contains_key(element))
            && let Some(&at) = from.get(&id)
        {
            self.at.entry(id).or_insert(at);
        }
    }

    /// Elements back in the fan of an item that stayed, each unless another has its place.
    fn take_elements(&mut self, member: &Member<'_>, from: &HashMap<String, Point>) {
        let apart = self.grounds.input.tokens.element_pitch * ELEMENT_APART;
        for id in member.1 {
            let Some(&at) = from.get(id).filter(|_| !self.at.contains_key(id)) else {
                continue;
            };
            let mut held = member.1.iter().filter_map(|other| self.at.get(other));
            if held.all(|p| hypot(p.x - at.x, p.y - at.y) >= apart) {
                self.at.insert(id.clone(), at);
            }
        }
    }

    /// Everything that stands, at the size a map of `shown` world units per px draws it: a disc
    /// keeps its px there, so on a large map it covers more than the room its domain was given.
    /// O(concepts).
    fn seats(&self, names: &[Bounds], frame: FitFrame<'_>, shown: f64) -> Seats {
        let tokens = self.grounds.input.tokens;
        let mut seats = Seats {
            discs: Vec::new(),
            walls: Walls::new((tokens.domain_clearance * CELL_OF_CLEARANCE).max(shown * CELL_PX)),
        };
        let name = |seats: &mut Seats, b: Bounds| seats.walls.file(NAME, b);
        for part in self.grounds.parts {
            let project = part
                .ground
                .project_id
                .as_ref()
                .and_then(|id| self.at.get(id));
            if let Some((&at, mark)) = project.zip(Mark::of(part, frame, shown, 0.0)) {
                seats.stand((at, mark.r));
                name(&mut seats, moved(mark.name, at));
            }
            for domain in &part.model.domains {
                for (k, (at, r)) in self.discs_of(domain, &self.at).into_iter().enumerate() {
                    let own = k == 0 && self.at.contains_key(&domain.id);
                    let title = self.grounds.title_box(frame, &domain.id, shown);
                    // A title starts under its domain's disc.
                    let drawn = if own {
                        title.min_y
                    } else {
                        frame.cap_disc_px * shown
                    };
                    seats.stand((at, r.max(drawn)));
                    if own {
                        name(&mut seats, moved(title, at));
                    }
                }
            }
        }
        for id in &self.grounds.input.model.orphan_ids {
            if let Some(&at) = self.at.get(id) {
                seats.stand((at, tokens.orphan_pitch / 2.0));
            }
        }
        for &b in names {
            name(&mut seats, b);
        }
        seats
    }

    /// Gives the mark of each project that is new over domains already here the clear place nearest
    /// to their middle. Whether there was one. O(concepts + new marks · `seat`).
    fn seat_new(&mut self, pins: &Pins, frame: FitFrame<'_>, shown: f64) -> bool {
        let grounds = self.grounds;
        let mut seats: Option<Seats> = None;
        for part in grounds.parts {
            let Some(id) = part
                .ground
                .project_id
                .as_ref()
                .filter(|id| !self.at.contains_key(*id))
            else {
                continue;
            };
            let own: Vec<Point> = (part.ground.domain_ids.iter())
                .filter_map(|id| self.at.get(id).copied())
                .collect();
            let Some(mark) = Mark::of(part, frame, shown, grounds.input.tokens.element_pitch)
                .filter(|_| !own.is_empty())
            else {
                continue;
            };
            let count = own.len() as f64;
            let sum = own.iter().fold(ORIGIN, |sum, &p| shifted(sum, p));
            let middle = Point {
                x: sum.x / count,
                y: sum.y / count,
            };
            let seats = seats.get_or_insert_with(|| self.seats(&pins.names, frame, shown));
            let farther = grounds.input.tokens.project_channel_px * shown;
            let at = seats.seat(middle, &mark, farther, grounds.stop);
            seats.stand((at, mark.r));
            seats.walls.file(NAME, moved(mark.name, at));
            self.at.insert(id.clone(), at);
        }
        seats.is_some()
    }
}

/// A new project's mark in world units about its centre: its disc, and the name over it.
struct Mark {
    r: f64,
    name: Bounds,
}

/// What a new mark keeps off, each as large as the map shows it: every disc that stands, and the
/// names, filed under [`NAME`].
struct Seats {
    discs: Vec<(Point, f64)>,
    walls: Walls,
}

const NAME: usize = usize::MAX;

impl Mark {
    /// The mark of `part` where a px is `shown` world units, its disc with at least `air` round it.
    fn of(part: &Part<'_>, frame: FitFrame<'_>, shown: f64, air: f64) -> Option<Self> {
        let title = Grounds::mark(part, frame)?;
        let r = title.bottom_px * shown + air.max(MARK_AIR_PX * shown);
        Some(Self {
            r,
            name: Bounds {
                min_x: -title.half_width_px * shown,
                max_x: title.half_width_px * shown,
                min_y: title.top_px * shown,
                max_y: (-r).max(title.top_px * shown),
            },
        })
    }
}

impl Seats {
    fn stand(&mut self, disc: (Point, f64)) {
        self.walls.file(self.discs.len(), round(disc));
        self.discs.push(disc);
    }

    /// How far `mark` must go along `along` from `from`, having gone `gone`, to leave what it stands
    /// on there: every disc and name, or for its disc alone (`bare`) every disc. O(what is near).
    fn blocks(&self, mark: &Mark, bare: bool, from: Point, along: Point, gone: f64) -> Option<f64> {
        let by = Point {
            x: along.x * gone,
            y: along.y * gone,
        };
        let disc = round((from, mark.r));
        let near = self.walls.over(moved(disc, by)).filter_map(|(k, wall)| {
            if let Some(&(to, r)) = self.discs.get(k) {
                let keep = mark.r + r;
                return Pair { from, to, keep }.clears_at(along, gone);
            }
            leaves_wall_at(disc, wall, along, gone).filter(|_| !bare)
        });
        let name = moved(mark.name, from);
        let named = (!bare).then(|| self.walls.over(moved(name, by)));
        near.chain(
            (named.into_iter().flatten())
                .filter_map(|(_, wall)| leaves_wall_at(name, wall, along, gone)),
        )
        .reduce(f64::max)
    }

    /// The place nearest to `middle` where the mark and its name stand on nothing. Where that is
    /// more than `farther` past the nearest one clear of every disc, the mark takes that one and the
    /// page finds its name a side. Above all that stands when no way from the middle comes clear.
    fn seat(&self, middle: Point, mark: &Mark, farther: f64, stop: &Stop<'_>) -> Point {
        let nearest = |bare: bool| {
            least_move(
                |along, gone| self.blocks(mark, bare, middle, along, gone),
                stop,
            )
        };
        let far = |by: Point| hypot(by.x, by.y);
        let by = match (nearest(false), nearest(true)) {
            (Some(whole), Some(bare)) if far(whole) > far(bare) + farther => Some(bare),
            (whole, bare) => whole.or(bare),
        };
        by.map_or_else(
            || {
                let top = (self.discs.iter()).fold(middle.y, |top, (at, r)| top.min(at.y - r));
                Point {
                    x: middle.x,
                    y: top - mark.r,
                }
            },
            |by| shifted(middle, by),
        )
    }
}

/// The pins a folder is laid out from: `pins`, with what the save brought back (its seeds) where it
/// stood and a place for the mark of each new project whose domains were on the map, clear of what
/// stands as large as a map of `shown` world units per px draws it. The pins themselves where a save
/// did neither. The second answer is whether a mark got a place. O(concepts + new marks · `seat`).
pub(super) fn stood<'p>(
    grounds: &Grounds<'_>,
    pins: &'p Pins,
    frame: FitFrame<'_>,
    shown: f64,
) -> (Cow<'p, Pins>, bool) {
    let known = |id: &String| pins.positions.contains_key(id);
    let unmarked = |part: &Part<'_>| {
        let mark = part.ground.project_id.as_ref();
        mark.is_some_and(|id| !known(id)) && part.ground.domain_ids.iter().any(known)
    };
    if pins.seeds.is_empty() && !grounds.parts.iter().any(unmarked) {
        return (Cow::Borrowed(pins), false);
    }
    let tokens = grounds.input.tokens;
    let scale = grounds.reserve(frame);
    let mark_of = |part: &Part<'_>| Some(Grounds::mark(part, frame)?.bottom_px * scale);
    let mut now = Standing {
        grounds,
        fans: (grounds.input.model.capabilities.iter())
            .map(|c| (c.id.as_str(), c.element_ids.as_slice()))
            .collect(),
        at: pins.positions.clone(),
        discs: Vec::new(),
        walls: Walls::new(tokens.domain_clearance * CELL_OF_CLEARANCE),
    };
    for part in grounds.parts {
        let at = part
            .ground
            .project_id
            .as_ref()
            .and_then(|id| now.at.get(id));
        let mark = at.copied().zip(mark_of(part));
        let mut discs: Vec<(Point, f64)> = mark.into_iter().collect();
        for domain in &part.model.domains {
            discs.extend(now.discs_of(domain, &pins.positions));
        }
        now.stand(&discs);
    }
    for id in &grounds.input.model.orphan_ids {
        if let Some(&at) = pins.positions.get(id) {
            now.stand(&[(at, tokens.orphan_pitch / 2.0)]);
        }
    }
    if !pins.seeds.is_empty() {
        for part in grounds.parts {
            now.bring_back(part, mark_of(part), &pins.seeds);
        }
        for id in &grounds.input.model.orphan_ids {
            if let Some(&at) = pins.seeds.get(id).filter(|_| !now.at.contains_key(id)) {
                let disc = (at, tokens.orphan_pitch / 2.0);
                now.take_back(std::iter::once(id), &[disc], &pins.seeds);
            }
        }
    }
    let seated = now.seat_new(pins, frame, shown);
    let stood = Pins {
        positions: now.at,
        seeds: HashMap::new(),
        ..pins.clone()
    };
    (Cow::Owned(stood), seated)
}
