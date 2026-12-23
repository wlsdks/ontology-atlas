//! What a save does to the places a session showed before anything is laid out: a concept that comes
//! back takes the place it had while that is still clear, and a project written over domains already
//! on the map gets its mark among them, so none of them moves for it.

use std::borrow::Cow;
use std::collections::HashMap;

use super::arrange::{joined, moved, shown_in};
use super::held::{ELEMENT_APART, MEMBER_SLACK, grown_by};
use super::walls::Walls;
use super::{Grounds, ORIGIN, Part, shifted};
use crate::cluster::reach_with;
use crate::fit::FitFrame;
use crate::room::{least_move, leaves_wall_at};
use crate::seed::hypot;
use crate::{Bounds, Domain, Pins, Point, direct_item_id};

/// Side of the cells what stands is filed by, as a share of the clearance round a domain.
const CELL_OF_CLEARANCE: f64 = 4.0;

/// An item of a domain: its id and its elements.
type Member<'a> = (Cow<'a, str>, &'a [String]);

/// Every disc that stands, and what a mark keeps off: those discs and the names.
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
            let near = self.walls.near(round((at, r)));
            let mut near = near.iter().filter_map(|&(k, _)| self.discs.get(k));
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

    /// The nearest place to the middle of a new project's domains where its mark and name stand on
    /// nothing. O(domains + `least_move` over what is near).
    fn seat_mark(&self, part: &Part<'_>, mark: Bounds) -> Option<Point> {
        let ids = &part.ground.domain_ids;
        let own: Vec<Point> = ids
            .iter()
            .filter_map(|id| self.at.get(id).copied())
            .collect();
        let count = own.len() as f64;
        let sum = own.iter().fold(ORIGIN, |sum, &p| shifted(sum, p));
        let middle = (!own.is_empty()).then(|| Point {
            x: sum.x / count,
            y: sum.y / count,
        })?;
        let stands = moved(mark, middle);
        let blocked = |along: Point, gone: f64| {
            let by = Point {
                x: along.x * gone,
                y: along.y * gone,
            };
            (self.walls.near(moved(stands, by)).into_iter())
                .filter_map(|(_, wall)| leaves_wall_at(stands, wall, along, gone))
                .reduce(f64::max)
        };
        let by = least_move(blocked, self.grounds.stop).unwrap_or(ORIGIN);
        Some(shifted(middle, by))
    }
}

/// The pins a folder is laid out from: `pins`, with what the save brought back (its seeds) where it
/// stood and a place for the mark of each new project whose domains were on the map. The pins
/// themselves where a save did neither. O(concepts + new marks · `seat_mark`).
pub(super) fn stood<'p>(
    grounds: &Grounds<'_>,
    pins: &'p Pins,
    frame: FitFrame<'_>,
) -> Cow<'p, Pins> {
    let known = |id: &String| pins.positions.contains_key(id);
    let unmarked = |part: &Part<'_>| {
        let mark = part.ground.project_id.as_ref();
        mark.is_some_and(|id| !known(id)) && part.ground.domain_ids.iter().any(known)
    };
    if pins.seeds.is_empty() && !grounds.parts.iter().any(unmarked) {
        return Cow::Borrowed(pins);
    }
    let tokens = grounds.input.tokens;
    let places = pins.positions.values().map(|&at| round((at, 0.0)));
    let area = grounds.input.frame.and_then(|f| f.area_px);
    // Names are a fixed size on screen: as large in the world as the map now shows small.
    let scale =
        (area.zip(places.reduce(joined))).map_or(1.0, |(area, all)| shown_in(area, all).max(1.0));
    let mark_of = |part: &Part<'_>| {
        let mark = Grounds::mark(part, frame)?;
        let name = Bounds {
            min_x: -mark.half_width_px * scale,
            max_x: mark.half_width_px * scale,
            min_y: mark.top_px * scale,
            max_y: mark.bottom_px * scale,
        };
        Some((name, mark.bottom_px * scale))
    };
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
        let mark = at.copied().zip(mark_of(part)).map(|(at, (_, r))| (at, r));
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
            now.bring_back(part, mark_of(part).map(|(_, r)| r), &pins.seeds);
        }
        for id in &grounds.input.model.orphan_ids {
            if let Some(&at) = pins.seeds.get(id).filter(|_| !now.at.contains_key(id)) {
                let disc = (at, tokens.orphan_pitch / 2.0);
                now.take_back(std::iter::once(id), &[disc], &pins.seeds);
            }
        }
    }
    let new: Vec<&Part<'_>> = (grounds.parts.iter())
        .filter(|part| {
            let mark = part.ground.project_id.as_ref();
            mark.is_some_and(|id| !now.at.contains_key(id))
                && (part.ground.domain_ids.iter()).any(|id| now.at.contains_key(id))
        })
        .collect();
    if !new.is_empty() {
        // Only a mark keeps off names, so they are filed once every disc that comes back stands.
        for part in grounds.parts {
            let titled = part.ground.domain_ids.iter().filter_map(|id| {
                let at = *now.at.get(id)?;
                Some(moved(grounds.title_box(frame, id, scale), at))
            });
            let named = part.ground.project_id.as_ref().and_then(|id| {
                let at = *now.at.get(id)?;
                Some(moved(mark_of(part)?.0, at))
            });
            let boxes: Vec<Bounds> = titled.chain(named).collect();
            for b in boxes {
                now.walls.file(usize::MAX, b);
            }
        }
    }
    for part in new {
        let Some((name, _)) = mark_of(part) else {
            continue;
        };
        let air = grown_by(name, tokens.element_pitch);
        let (Some(id), Some(at)) = (&part.ground.project_id, now.seat_mark(part, air)) else {
            continue;
        };
        now.walls.file(usize::MAX, moved(name, at));
        now.at.insert(id.clone(), at);
    }
    Cow::Owned(Pins {
        positions: now.at,
        seeds: HashMap::new(),
        ..pins.clone()
    })
}
