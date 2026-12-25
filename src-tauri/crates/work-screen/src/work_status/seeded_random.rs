/// The same numbers for the same seed, for scripts a failing test names by it.
pub(super) struct SeededRandom(u64);

impl SeededRandom {
    pub(super) const fn of(seed: u64) -> Self {
        Self(seed)
    }

    /// Knuth's MMIX generator; its low bits repeat, so only the high ones are used.
    pub(super) const fn below(&mut self, limit: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (self.0 >> 33) as usize % limit
    }
}
