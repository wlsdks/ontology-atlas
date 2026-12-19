//! The one rule for where a concept sits (`docs/ONTOLOGY-ATLAS-SPEC.md` §4, "Where a concept sits").
//! Several files may list one concept; one of them holds it, and every screen counts, draws and
//! names it there.
//!
//! * A concept's own `domain:` decides its domain, whichever other file lists it.
//! * Inside that domain the first capability or element that lists it holds it, else the domain
//!   itself.
//! * A concept that states no domain is held by the first capability or element that lists it, else
//!   by the first domain, else by the first other concept.
//!
//! "First" is the folder's own order. Nothing holds what holds it, through any number of steps.

/// What a concept may hold others as.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Holding {
    /// A capability or an element: the nearest a holder can be.
    Part,
    Domain,
    /// A project, or a kind the map does not draw.
    Other,
    /// A document describes and a README introduces; neither holds.
    Nothing,
}

impl Holding {
    pub fn of(kind: &str) -> Self {
        match kind {
            "capability" | "element" => Self::Part,
            "domain" => Self::Domain,
            "document" | "vault-readme" => Self::Nothing,
            _ => Self::Other,
        }
    }
}

/// Concepts hung under one another, which never close a circle.
struct Forest {
    holder: Vec<Option<u32>>,
    /// Towards the top of each concept's tree, shortened as it is read.
    top: Vec<u32>,
}

impl Forest {
    fn new(count: usize) -> Self {
        Self {
            holder: vec![None; count],
            top: (0u32..).take(count).collect(),
        }
    }

    fn top_of(&mut self, concept: u32) -> u32 {
        let mut at = concept;
        while let Some(&above) = self.top.get(at as usize).filter(|&&above| above != at) {
            let next = self.top.get(above as usize).copied().unwrap_or(above);
            if let Some(top) = self.top.get_mut(at as usize) {
                *top = next;
            }
            at = next;
        }
        at
    }

    /// Hangs `child`, which nothing holds yet, under `holder`; `false` when that would close a
    /// circle.
    fn hang(&mut self, child: u32, holder: u32) -> bool {
        let top = self.top_of(holder);
        if top == child {
            return false;
        }
        if let (Some(above), Some(held)) = (
            self.top.get_mut(child as usize),
            self.holder.get_mut(child as usize),
        ) {
            *above = top;
            *held = Some(holder);
        }
        true
    }
}

/// The concept that holds each one. `contains` are holder and held in the order the folder states
/// them, and `own_domain` what each concept's own `domain:` names. O(E log E).
pub(crate) fn holders(
    kinds: &[Holding],
    contains: &[(u32, u32)],
    own_domain: &[Option<u32>],
) -> Vec<Option<u32>> {
    let kind = |concept: u32| kinds.get(concept as usize).copied();
    let is_domain = |concept: u32| kind(concept) == Some(Holding::Domain);
    let own = |concept: u32| own_domain.get(concept as usize).copied().flatten();
    // Each concept's claimants together, the nearest kind first and then the folder's order.
    let mut claims: Vec<(u32, Holding, u32)> = contains
        .iter()
        .filter(|(holder, held)| holder != held)
        .filter_map(|&(holder, held)| Some((held, kind(holder)?, holder)))
        .filter(|(_, kind, _)| *kind != Holding::Nothing)
        .collect();
    claims.sort_by_key(|&(held, kind, _)| (held, kind));

    let mut by_domain = Forest::new(kinds.len());
    for (held, stated) in (0u32..).zip(own_domain) {
        if let Some(stated) = stated.filter(|&stated| kind(stated) != Some(Holding::Nothing)) {
            by_domain.hang(held, stated);
        }
    }
    for claimed in claims.chunk_by(|one, next| one.0 == next.0) {
        hang_under_the_first(&mut by_domain, claimed);
    }

    let domain_of = domains_above(kinds, &by_domain.holder);
    // What states a domain moves below the first part of that domain that lists it. Everything else
    // stays, so the domain of each concept does too.
    let moves = |held: u32| {
        !is_domain(held)
            && own(held).is_some_and(|stated| {
                is_domain(stated) && by_domain.holder.get(held as usize) == Some(&Some(stated))
            })
    };
    let mut settled = Forest::new(kinds.len());
    for (held, holder) in (0u32..).zip(&by_domain.holder) {
        if let Some(holder) = holder.filter(|_| !moves(held)) {
            settled.hang(held, holder);
        }
    }
    let mut claims = claims.as_slice();
    for (held, stated) in (0u32..).zip(own_domain) {
        let from = claims.partition_point(|claim| claim.0 < held);
        claims = claims.get(from..).unwrap_or_default();
        let Some(stated) = stated.filter(|_| moves(held)) else {
            continue;
        };
        let inside = claims
            .iter()
            .take_while(|&&(claimed, kind, _)| claimed == held && kind == Holding::Part)
            .filter(|&&(_, _, part)| domain_of.get(part as usize) == Some(&Some(stated)));
        if !inside
            .into_iter()
            .any(|&(_, _, part)| settled.hang(held, part))
        {
            settled.hang(held, stated);
        }
    }
    settled.holder
}

fn hang_under_the_first(forest: &mut Forest, claimed: &[(u32, Holding, u32)]) {
    for &(held, _, holder) in claimed {
        if forest.holder.get(held as usize) != Some(&None) || forest.hang(held, holder) {
            return;
        }
    }
}

/// The domain each concept is in, itself for a domain. O(concepts).
fn domains_above(kinds: &[Holding], holder: &[Option<u32>]) -> Vec<Option<u32>> {
    let mut domain: Vec<Option<Option<u32>>> = (0u32..)
        .zip(kinds)
        .map(|(at, kind)| (*kind == Holding::Domain).then_some(Some(at)))
        .collect();
    let mut passed = Vec::new();
    for start in (0u32..).take(kinds.len()) {
        let mut at = Some(start);
        let found = loop {
            let Some(concept) = at else { break None };
            if let Some(Some(known)) = domain.get(concept as usize) {
                break *known;
            }
            passed.push(concept);
            at = holder.get(concept as usize).copied().flatten();
        };
        for concept in passed.drain(..) {
            if let Some(known) = domain.get_mut(concept as usize) {
                *known = Some(found);
            }
        }
    }
    domain.into_iter().map(Option::flatten).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use Holding::{Domain, Nothing, Other, Part};

    /// The holders by concept for `kinds`, what contains what and what states a domain.
    fn held(kinds: &[Holding], contains: &[(u32, u32)], own: &[(u32, u32)]) -> Vec<Option<u32>> {
        let mut own_domain = vec![None; kinds.len()];
        let mut all = contains.to_vec();
        for &(held, domain) in own {
            own_domain[held as usize] = Some(domain);
            all.push((domain, held));
        }
        holders(kinds, &all, &own_domain)
    }

    #[test]
    fn a_files_own_domain_outranks_every_list() {
        // 0 and 1 are domains; 0 lists the capability 2 first, and 2 says it is in 1.
        assert_eq!(
            held(&[Domain, Domain, Part], &[(0, 2)], &[(2, 1)]),
            [None, None, Some(1)]
        );
    }

    #[test]
    fn an_own_domain_decides_the_domain_and_a_part_of_it_still_holds() {
        // The element 4 is in domain 1; the capabilities 2 (domain 0) and 3 (domain 1) list it.
        let holders = held(
            &[Domain, Domain, Part, Part, Part],
            &[(2, 4), (3, 4)],
            &[(2, 0), (3, 1), (4, 1)],
        );
        assert_eq!(holders[4], Some(3));
        // With no part of its own domain listing it, the domain holds it.
        let holders = held(&[Domain, Domain, Part, Part], &[(2, 3)], &[(2, 0), (3, 1)]);
        assert_eq!(holders[3], Some(1));
    }

    #[test]
    fn without_a_domain_the_nearest_kind_holds_then_the_folders_order() {
        let kinds = [Other, Domain, Domain, Part, Part];
        assert_eq!(held(&kinds, &[(0, 4), (1, 4), (3, 4)], &[])[4], Some(3));
        assert_eq!(held(&kinds, &[(0, 4), (2, 4), (1, 4)], &[])[4], Some(2));
        assert_eq!(held(&kinds, &[(0, 4)], &[])[4], Some(0));
    }

    #[test]
    fn a_document_holds_nothing() {
        assert_eq!(held(&[Nothing, Part], &[(0, 1)], &[]), [None, None]);
    }

    #[test]
    fn a_circle_is_left_open_and_still_hangs_from_its_domain() {
        // 1 and 2 list each other and both say domain 0.
        let holders = held(&[Domain, Part, Part], &[(1, 2), (2, 1)], &[(1, 0), (2, 0)]);
        assert_eq!(holders, [None, Some(2), Some(0)]);
        let holders = held(&[Part, Part], &[(0, 1), (1, 0)], &[]);
        assert_eq!(holders, [Some(1), None]);
        let holders = held(&[Domain, Domain], &[], &[(0, 1), (1, 0)]);
        assert_eq!(holders, [Some(1), None]);
    }

    #[test]
    fn a_long_chain_is_hung_once() {
        let count = 200_000;
        let kinds = vec![Part; count];
        let links: Vec<(u32, u32)> = (1u32..).take(count - 1).map(|at| (at - 1, at)).collect();
        let holders = held(&kinds, &links, &[]);
        assert_eq!(holders.last(), Some(&Some(199_998)));
    }
}
