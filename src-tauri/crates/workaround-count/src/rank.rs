//! The places in rank order: count down, then place id; the first five carry ranks 1-5. Mapped and
//! off-map places rank together, so a map that covers little still shows where the workarounds are.

use std::cmp::Reverse;

use crate::WorkaroundPlace;

/// How many places carry a rank.
pub const RANKED: usize = 5;

/// Every place with a workaround, ordered and ranked; a place without one is left out.
pub fn rank(mut places: Vec<WorkaroundPlace>) -> Vec<WorkaroundPlace> {
    places.retain(|place| place.count > 0);
    places.sort_by(|one, other| {
        Reverse(one.count)
            .cmp(&Reverse(other.count))
            .then_with(|| one.id.cmp(&other.id))
    });
    for (index, place) in places.iter_mut().enumerate() {
        place.rank = (index < RANKED)
            .then(|| u8::try_from(index + 1).ok())
            .flatten();
    }
    places
}

#[cfg(test)]
mod tests {
    use super::*;

    fn place(id: &str, count: u32) -> WorkaroundPlace {
        WorkaroundPlace {
            id: id.to_string(),
            concept_id: id.strip_prefix("concept:").map(str::to_string),
            folder: String::new(),
            count,
            count_eight_weeks_ago: None,
            rank: Some(9),
            shapes: Vec::new(),
            files: Vec::new(),
        }
    }

    #[test]
    fn places_rank_by_count_then_id_mapped_and_off_map_together_and_only_five_carry_a_rank() {
        let ranked = rank(vec![
            place("concept:b", 3),
            place("folder:src/views/change-briefing", 37),
            place("concept:a", 3),
            place("folder:empty", 0),
            place("concept:c", 12),
            place("folder:x", 1),
            place("folder:y", 2),
            place("folder:z", 2),
        ]);
        let order: Vec<(&str, Option<u8>)> = ranked
            .iter()
            .map(|place| (place.id.as_str(), place.rank))
            .collect();
        assert_eq!(
            order,
            [
                ("folder:src/views/change-briefing", Some(1)),
                ("concept:c", Some(2)),
                ("concept:a", Some(3)),
                ("concept:b", Some(4)),
                ("folder:y", Some(5)),
                ("folder:z", None),
                ("folder:x", None),
            ]
        );
    }

    #[test]
    fn one_place_is_rank_one_alone_and_none_ranks_nothing() {
        assert_eq!(rank(vec![place("concept:a", 1)])[0].rank, Some(1));
        assert!(rank(vec![place("concept:a", 0)]).is_empty());
    }
}
