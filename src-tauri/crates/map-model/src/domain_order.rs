//! The order domains stand in round the circle: the one that keeps `Σ weight × ring distance` low,
//! so domains that depend on each other stand side by side. Up to [`EXHAUSTIVE_MAX`] domains every
//! order is tried; above it three starting orders are improved by a local search whose work is
//! bounded. Weights are whole or half, so every cost is exact.
#![expect(
    clippy::indexing_slicing,
    reason = "every index is a domain or a slot of the ring this module numbered itself"
)]

use answer_format::collation::compare_text;

const EXHAUSTIVE_MAX: usize = 9;
/// A kept order stands until another is at least this much cheaper.
const HYSTERESIS: f64 = 1.1;
/// What a pair joined by `related_to` alone pulls.
const RELATED_WEIGHT: f64 = 0.5;
const EPSILON: f64 = 1e-9;
/// Slot and pair terms the local search may evaluate per domain and pair of its input, so its work
/// is linear in n + P.
const SEARCH_WORK_PER_INPUT: u64 = 256;
/// Terms every search may spend, so a sparse ring of 80 domains still converges.
const SEARCH_WORK_FLOOR: u64 = 1 << 22;
/// Subspace iterations of the spectral start; 80 dense domains settle their ring cost by 100.
const SPECTRAL_ITERATIONS: u32 = 100;

/// Two joined domains, by place, and the dependencies between them; none when only `related_to`
/// joins them.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Joined {
    pub a: usize,
    pub b: usize,
    pub total: u32,
}

/// Domain pairs as a symmetric weighted adjacency list.
struct Adjacency {
    start: Vec<usize>,
    edges: Vec<(usize, f64)>,
    pairs: usize,
}

impl Adjacency {
    /// O(n + P log P). No pair is named twice.
    fn of(domains: usize, joined: &[Joined]) -> Self {
        let mut ends: Vec<(usize, usize, f64)> = Vec::with_capacity(joined.len() * 2);
        for pair in joined {
            let weight = match pair.total {
                0 => RELATED_WEIGHT,
                total => f64::from(total),
            };
            ends.push((pair.a, pair.b, weight));
            ends.push((pair.b, pair.a, weight));
        }
        ends.sort_unstable_by_key(|&(from, to, _)| (from, to));
        let mut start = vec![0; domains + 1];
        for &(from, _, _) in &ends {
            start[from + 1] += 1;
        }
        for domain in 0..domains {
            start[domain + 1] += start[domain];
        }
        Self {
            start,
            edges: ends
                .into_iter()
                .map(|(_, to, weight)| (to, weight))
                .collect(),
            pairs: joined.len(),
        }
    }

    fn len(&self) -> usize {
        self.start.len() - 1
    }

    fn of_domain(&self, domain: usize) -> &[(usize, f64)] {
        &self.edges[self.start[domain]..self.start[domain + 1]]
    }

    fn degree(&self, domain: usize) -> u64 {
        as_work(self.start[domain + 1] - self.start[domain])
    }
}

fn as_work(terms: usize) -> u64 {
    terms as u64
}

fn ring_distance(a: usize, b: usize, slots: usize) -> f64 {
    let along = a.abs_diff(b);
    // A ring holds at most as many slots as a folder has domains, far under 2^52.
    along.min(slots - along) as f64
}

/// A circular arrangement of every domain. Each move prices only the pairs that touch what moved
/// and charges them to `work`.
struct Ring<'a> {
    adjacency: &'a Adjacency,
    at: Vec<usize>,
    slot: Vec<usize>,
    work: u64,
}

impl<'a> Ring<'a> {
    fn new(adjacency: &'a Adjacency, order: &[usize]) -> Self {
        let mut slot = vec![0; order.len()];
        for (at, &domain) in order.iter().enumerate() {
            slot[domain] = at;
        }
        Self {
            adjacency,
            at: order.to_vec(),
            slot,
            work: 0,
        }
    }

    /// O(n + P).
    fn cost(&mut self) -> f64 {
        let slots = self.at.len();
        self.work += as_work(slots + self.adjacency.pairs);
        (0..slots)
            .flat_map(|from| {
                let slot = &self.slot;
                self.adjacency
                    .of_domain(from)
                    .iter()
                    .filter(move |&&(to, _)| to > from)
                    .map(move |&(to, weight)| weight * ring_distance(slot[from], slot[to], slots))
            })
            .sum()
    }

    /// Cost change of `domain` standing at `slot` instead, every other domain held. O(degree).
    fn shift(&mut self, domain: usize, slot: usize, skip: usize) -> f64 {
        let slots = self.at.len();
        let from = self.slot[domain];
        self.work += 1 + self.adjacency.degree(domain);
        self.adjacency
            .of_domain(domain)
            .iter()
            .filter(|&&(other, _)| other != skip)
            .map(|&(other, weight)| {
                let at = self.slot[other];
                weight * (ring_distance(slot, at, slots) - ring_distance(from, at, slots))
            })
            .sum()
    }

    fn place(&mut self, domain: usize, slot: usize) {
        self.at[slot] = domain;
        self.slot[domain] = slot;
    }

    /// Swaps the domain in `slot` with the next one; returns the cost change. O(their degrees).
    fn step_forward(&mut self, slot: usize) -> f64 {
        let next = (slot + 1) % self.at.len();
        let (one, other) = (self.at[slot], self.at[next]);
        let change = self.shift(one, next, other) + self.shift(other, slot, one);
        self.place(one, next);
        self.place(other, slot);
        change
    }

    /// Steps `domain` backward `steps` slots without pricing. O(steps).
    fn step_back(&mut self, domain: usize, steps: usize) {
        let slots = self.at.len();
        for _ in 0..steps {
            let slot = self.slot[domain];
            let before = (slot + slots - 1) % slots;
            let other = self.at[before];
            self.place(domain, before);
            self.place(other, slot);
        }
    }

    /// Cost change of reversing the arc of `length` slots from `from`: only the pairs that leave the
    /// arc change. O(the arc's degrees).
    fn reversal_change(&mut self, from: usize, length: usize) -> f64 {
        let slots = self.at.len();
        let mut change = 0.0;
        for step in 0..length {
            let was = (from + step) % slots;
            let now = (from + length - 1 - step) % slots;
            let domain = self.at[was];
            for &(other, weight) in self.adjacency.of_domain(domain) {
                let at = self.slot[other];
                if (at + slots - from) % slots >= length {
                    change +=
                        weight * (ring_distance(now, at, slots) - ring_distance(was, at, slots));
                }
            }
            self.work += 1 + self.adjacency.degree(domain);
        }
        change
    }

    fn reverse(&mut self, from: usize, length: usize) {
        let slots = self.at.len();
        for step in 0..length / 2 {
            let one = (from + step) % slots;
            let other = (from + length - 1 - step) % slots;
            let (first, last) = (self.at[one], self.at[other]);
            self.place(last, one);
            self.place(first, other);
        }
    }

    /// Moves `domain` to its best slot by stepping it once round the ring. O(n · degree + P).
    fn relocate(&mut self, domain: usize, limit: u64) -> bool {
        let (mut total, mut best, mut best_step, mut step) = (0.0, 0.0, 0, 0);
        while step < self.at.len() - 1 && self.work < limit {
            total += self.step_forward(self.slot[domain]);
            step += 1;
            if total < best - EPSILON {
                best = total;
                best_step = step;
            }
        }
        self.step_back(domain, step - best_step);
        best_step > 0
    }

    /// Reverses every arc up to half the ring once, keeping each reversal that lowers the cost.
    /// O(n² · degree).
    fn reverse_arcs(&mut self, limit: u64) -> bool {
        let slots = self.at.len();
        let mut improved = false;
        for length in 2..=slots / 2 {
            for from in 0..slots {
                if self.work >= limit {
                    return improved;
                }
                if self.reversal_change(from, length) < -EPSILON {
                    self.reverse(from, length);
                    improved = true;
                }
            }
        }
        improved
    }

    /// Relocation and arc-reversal sweeps until neither improves or `budget` terms are spent.
    fn search(&mut self, budget: u64) {
        let limit = self.work + budget;
        let mut improved = true;
        while improved && self.work < limit {
            improved = false;
            for domain in 0..self.at.len() {
                if self.work >= limit {
                    break;
                }
                improved |= self.relocate(domain, limit);
            }
            improved |= self.reverse_arcs(limit);
        }
    }
}

/// A cosine-like triangle wave of period `4n` at `quarter_slot`: whole steps and one division, so
/// every machine agrees.
fn triangle_wave(quarter_slot: usize, domains: usize) -> f64 {
    let half = 2 * domains;
    let from_half = (quarter_slot % (4 * domains)).abs_diff(half);
    (from_half as f64 - domains as f64) / domains as f64
}

/// Removes the constant vector and `against` from `y` under the degree inner product, then scales
/// it to unit length. O(n).
fn degree_orthonormalise(y: &mut [f64], against: Option<&[f64]>, degree: &[f64], total: f64) {
    let mut mean = 0.0;
    for (value, degree) in y.iter().zip(degree) {
        mean += degree * value;
    }
    mean /= total;
    y.iter_mut().for_each(|value| *value -= mean);
    if let Some(against) = against {
        let mut dot = 0.0;
        for ((value, other), degree) in y.iter().zip(against).zip(degree) {
            dot += degree * value * other;
        }
        for (value, other) in y.iter_mut().zip(against) {
            *value -= dot * other;
        }
    }
    let mut norm = 0.0;
    for (value, degree) in y.iter().zip(degree) {
        norm += degree * value * value;
    }
    norm = norm.sqrt();
    if norm == 0.0 {
        norm = 1.0;
    }
    y.iter_mut().for_each(|value| *value /= norm);
}

/// Orders domains by angle in the plane of the lazy random walk's two leading non-constant
/// eigenvectors, found by subspace iteration from `chain` laid round a circle. Angles compare by
/// half-plane, then by the sign of their cross product, never through a transcendental.
/// O([`SPECTRAL_ITERATIONS`] · (n + P) + n log n).
fn spectral_start(adjacency: &Adjacency, chain: &[usize]) -> (Vec<usize>, u64) {
    let domains = adjacency.len();
    let degree: Vec<f64> = (0..domains)
        .map(|domain| {
            adjacency
                .of_domain(domain)
                .iter()
                .map(|(_, weight)| weight)
                .sum()
        })
        .collect();
    let total: f64 = degree.iter().sum();
    if total == 0.0 {
        return (chain.to_vec(), 0);
    }
    let mut basis = [vec![0.0; domains], vec![0.0; domains]];
    let mut walked = basis.clone();
    for (slot, &domain) in chain.iter().enumerate() {
        basis[0][domain] = triangle_wave(4 * slot, domains);
        basis[1][domain] = triangle_wave(4 * slot + 3 * domains, domains);
    }
    for _ in 0..SPECTRAL_ITERATIONS {
        let [first, second] = &mut walked;
        for (x, y) in basis.iter().zip([&mut *first, &mut *second]) {
            for domain in 0..domains {
                let mut reach = 0.0;
                for &(to, weight) in adjacency.of_domain(domain) {
                    reach += weight * x[to];
                }
                y[domain] = if degree[domain] > 0.0 {
                    0.5 * (x[domain] + reach / degree[domain])
                } else {
                    x[domain]
                };
            }
        }
        degree_orthonormalise(first, None, &degree, total);
        degree_orthonormalise(second, Some(first), &degree, total);
        std::mem::swap(&mut basis, &mut walked);
    }
    let [x, y] = &basis;
    let half = |domain: usize| match (x[domain], y[domain]) {
        (across, up) if across == 0.0 && up == 0.0 => 2,
        (across, up) if up > 0.0 || (up == 0.0 && across > 0.0) => 0,
        _ => 1,
    };
    let stands_before = |one: usize, other: usize| match half(one).cmp(&half(other)) {
        std::cmp::Ordering::Equal => {
            let cross = x[other] * y[one] - y[other] * x[one];
            if cross == 0.0 {
                one < other
            } else {
                cross < 0.0
            }
        }
        order => order.is_lt(),
    };
    // Rounding can make three near-equal angles compare in a cycle, which `sort_by` may panic on;
    // an insertion takes any answer.
    let mut order: Vec<usize> = Vec::with_capacity(domains);
    for domain in 0..domains {
        let place = order.partition_point(|&placed| stands_before(placed, domain));
        order.insert(place, domain);
    }
    let work = u64::from(SPECTRAL_ITERATIONS) * 2 * as_work(domains + adjacency.edges.len());
    (order, work)
}

/// Chains each domain to its heaviest unplaced partner, else the lowest unplaced place. O(n + P).
fn greedy_chain(adjacency: &Adjacency, first: usize) -> Vec<usize> {
    let domains = adjacency.len();
    let mut placed = vec![false; domains];
    placed[first] = true;
    let mut order = vec![first];
    let mut tail = first;
    let mut lowest_free = 0;
    while order.len() < domains {
        let mut best: Option<(usize, f64)> = None;
        for &(to, weight) in adjacency.of_domain(tail) {
            if !placed[to] && best.is_none_or(|(_, heaviest)| weight > heaviest) {
                best = Some((to, weight));
            }
        }
        tail = match best {
            Some((to, _)) => to,
            None => {
                while placed[lowest_free] {
                    lowest_free += 1;
                }
                lowest_free
            }
        };
        placed[tail] = true;
        order.push(tail);
    }
    order
}

/// The cheapest order of all that start with `hub`, the first met of equals. O((n − 1)! · (n + P)).
fn cheapest_of_all(adjacency: &Adjacency, hub: usize) -> (Vec<usize>, u64) {
    let mut ring = Ring::new(
        adjacency,
        &std::iter::once(hub)
            .chain((0..adjacency.len()).filter(|&domain| domain != hub))
            .collect::<Vec<_>>(),
    );
    let mut best = ring.at.clone();
    let mut best_cost = ring.cost();
    // Heap's algorithm over the slots after the hub.
    let moving = adjacency.len() - 1;
    let mut swaps = vec![0; moving];
    let mut level = 1;
    while level < moving {
        if swaps[level] < level {
            let (one, other) = (if level % 2 == 0 { 1 } else { 1 + swaps[level] }, 1 + level);
            let (first, last) = (ring.at[one], ring.at[other]);
            ring.place(last, one);
            ring.place(first, other);
            let cost = ring.cost();
            if cost < best_cost - EPSILON {
                best_cost = cost;
                best.copy_from_slice(&ring.at);
            }
            swaps[level] += 1;
            level = 1;
        } else {
            swaps[level] = 0;
            level += 1;
        }
    }
    (best, ring.work)
}

/// The names with every run of digits padded to the longest run among them, so a text comparison
/// reads the runs as numbers.
fn numbered(names: &[&str]) -> Vec<String> {
    let runs = |name: &str| -> usize {
        name.split(|character: char| !character.is_ascii_digit())
            .map(|run| run.trim_start_matches('0').len())
            .max()
            .unwrap_or(0)
    };
    let width = names
        .iter()
        .map(|name| runs(name))
        .max()
        .unwrap_or(0)
        .max(1);
    let padded = |name: &&str| {
        let mut text = String::with_capacity(name.len() + width);
        let mut rest = *name;
        while let Some(digits) = rest.find(|character: char| character.is_ascii_digit()) {
            let (before, run) = rest.split_at(digits);
            let end = run
                .find(|character: char| !character.is_ascii_digit())
                .unwrap_or(run.len());
            let (run, after) = run.split_at(end);
            let value = run.trim_start_matches('0');
            text.push_str(before);
            text.extend(std::iter::repeat_n('0', width - value.len()));
            text.push_str(value);
            rest = after;
        }
        text.push_str(rest);
        text
    };
    names.iter().map(padded).collect()
}

/// The order of the names, numbers in them read as numbers; equal names keep their places' order.
fn by_name(names: &[&str]) -> Vec<usize> {
    let read = numbered(names);
    let mut order: Vec<usize> = (0..names.len()).collect();
    order.sort_by(|&one, &other| compare_text(&read[one], &read[other]));
    order
}

/// The best of three starts, searched within one budget and turned so that `hub` stands first.
fn cheapest_found(
    adjacency: &Adjacency,
    hub: usize,
    names: &[&str],
    budget: u64,
) -> (Vec<usize>, u64) {
    let chain = greedy_chain(adjacency, hub);
    let (spectral, mut work) = spectral_start(adjacency, &chain);
    let natural = by_name(names);
    let mut rings: Vec<(f64, Ring<'_>)> = [&spectral, &chain, &natural]
        .into_iter()
        .map(|start| {
            let mut ring = Ring::new(adjacency, start);
            (ring.cost(), ring)
        })
        .collect();
    rings.sort_by(|(one, _), (other, _)| one.total_cmp(other));
    let mut best = natural;
    let mut best_cost = f64::INFINITY;
    let mut spent = 0;
    for (_, mut ring) in rings {
        let before = ring.work;
        if adjacency.pairs > 0 {
            ring.search(budget.saturating_sub(spent));
        }
        spent += ring.work - before;
        let cost = ring.cost();
        work += ring.work;
        if cost < best_cost - EPSILON {
            best_cost = cost;
            best = ring.at;
        }
    }
    let first = best.iter().position(|&domain| domain == hub).unwrap_or(0);
    best.rotate_left(first);
    (best, work)
}

/// Prices orders that hold some of the domains, over the pairs with both ends placed.
struct PartialCost<'a> {
    adjacency: &'a Adjacency,
    slot: Vec<Option<usize>>,
}

impl PartialCost<'_> {
    /// O(n + P).
    fn of(&mut self, order: &[usize]) -> f64 {
        self.slot.fill(None);
        for (at, &domain) in order.iter().enumerate() {
            self.slot[domain] = Some(at);
        }
        let mut total = 0.0;
        for (at, &domain) in order.iter().enumerate() {
            for &(to, weight) in self.adjacency.of_domain(domain) {
                if let Some(other) = self.slot[to].filter(|_| to > domain) {
                    total += weight * ring_distance(at, other, order.len());
                }
            }
        }
        total
    }
}

/// `kept` with each missing domain put where the placed pairs cost least, in place order; each
/// trial is O(n + P). Nothing past `budget` terms.
fn with_missing(
    cost: &mut PartialCost<'_>,
    kept: &[usize],
    budget: u64,
    work: &mut u64,
) -> Option<Vec<usize>> {
    let mut order = kept.to_vec();
    let mut spent = 0;
    for domain in (0..cost.adjacency.len()).filter(|domain| !kept.contains(domain)) {
        order.insert(0, domain);
        let mut best = (order.len() - 1, f64::INFINITY);
        for at in 0..order.len() {
            if spent >= budget {
                *work += spent;
                return None;
            }
            if at > 0 {
                order.swap(at - 1, at);
            }
            let value = cost.of(&order);
            spent += as_work(order.len() + cost.adjacency.pairs);
            if value < best.1 - EPSILON {
                best = (at, value);
            }
        }
        order.pop();
        order.insert(best.0, domain);
    }
    *work += spent;
    Some(order)
}

/// Orders the domains round a circle. `names` are the domains' names in id order, `joined` every
/// joined pair once, and `previous` the order a session already showed, which stands, its missing
/// domains put in, until another is [`HYSTERESIS`] times cheaper. O(n log n + P log P) beside a
/// search of at most [`SEARCH_WORK_FLOOR`] + [`SEARCH_WORK_PER_INPUT`] · (n + P) terms.
pub(crate) fn order_domains(
    names: &[&str],
    joined: &[Joined],
    previous: Option<&[usize]>,
) -> Vec<usize> {
    counted_order(names, joined, previous).0
}

/// [`order_domains`], and the slot and pair terms it evaluated, the unit its bound is stated in.
fn counted_order(
    names: &[&str],
    joined: &[Joined],
    previous: Option<&[usize]>,
) -> (Vec<usize>, u64) {
    let domains = names.len();
    if domains == 0 {
        return (Vec::new(), 0);
    }
    let adjacency = Adjacency::of(domains, joined);
    let budget = SEARCH_WORK_FLOOR + SEARCH_WORK_PER_INPUT * as_work(domains + adjacency.pairs);
    let mut strength = vec![0_u64; domains];
    for pair in joined {
        strength[pair.a] += u64::from(pair.total);
        strength[pair.b] += u64::from(pair.total);
    }
    let hub = (1..domains).fold(0, |hub, domain| {
        if strength[domain] > strength[hub] {
            domain
        } else {
            hub
        }
    });
    let (mut order, mut work) = if domains <= EXHAUSTIVE_MAX {
        cheapest_of_all(&adjacency, hub)
    } else {
        cheapest_found(&adjacency, hub, names, budget)
    };
    // A ring reads the same both ways round; the lower place comes first.
    if domains > 2 && order[1] > order[domains - 1] {
        order[1..].reverse();
    }
    if let Some(previous) = previous {
        let mut cost = PartialCost {
            adjacency: &adjacency,
            slot: vec![None; domains],
        };
        if let Some(kept) = with_missing(&mut cost, previous, budget, &mut work) {
            work += 2 * as_work(adjacency.pairs);
            if cost.of(&kept) <= HYSTERESIS * cost.of(&order) + EPSILON {
                order = kept;
            }
        }
    }
    (order, work)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every domain joined to every other: the densest ring `domains` can make.
    fn dense(domains: usize) -> Vec<Joined> {
        (0..domains)
            .flat_map(|a| {
                (a + 1..domains).map(move |b| Joined {
                    a,
                    b,
                    total: 1 + ((a * 31 + b * 17) % 5) as u32,
                })
            })
            .collect()
    }

    #[test]
    fn numbers_in_names_order_as_numbers() {
        assert_eq!(
            by_name(&["order 10", "order 2", "a", "order 010", "order"]),
            [2, 4, 1, 0, 3]
        );
    }

    #[test]
    fn the_search_stays_inside_its_bound() {
        for domains in [10, 80, 200] {
            let joined = dense(domains);
            let names = vec!["same"; domains];
            let (mut places, work) = counted_order(&names, &joined, None);
            let input = as_work(domains + joined.len());
            // One sweep may finish past the budget, and the three starts are priced twice.
            let bound = SEARCH_WORK_FLOOR + 3 * SEARCH_WORK_PER_INPUT * input;
            assert!(work <= bound, "{domains} domains: {work} > {bound}");
            places.sort_unstable();
            assert!(places.into_iter().eq(0..domains));
        }
    }
}
