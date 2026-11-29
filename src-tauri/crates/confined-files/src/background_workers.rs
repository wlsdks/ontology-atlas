//! How many threads background work over many files may take.

/// The threads background work runs on: two cores are left to the interface and whatever else
/// the machine is doing, and never more than six are taken, however many cores there are.
pub fn background_worker_count() -> usize {
    std::thread::available_parallelism()
        .map(|cores| cores.get().saturating_sub(2))
        .unwrap_or(1)
        .clamp(1, 6)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn background_work_takes_one_to_six_threads() {
        assert!((1..=6).contains(&background_worker_count()));
    }
}
