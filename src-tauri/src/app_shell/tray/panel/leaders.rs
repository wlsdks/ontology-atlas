//! Who is named beside the bars of the panel: whoever takes the most of the cores and of the memory.

use crate::app_shell::this_mac::{Load, ThisMac};
use crate::work_status::overview::{By, Held};

/// By how much another has to lead before the name changes: a core, or a GB.
const LEADS_BY: f64 = 1.0;

/// This Mac, and who is named for each of its bars. Two that take about as much would else change places
/// at every reading.
#[derive(Debug, Clone, Default, PartialEq)]
pub(super) struct Figures {
    pub(super) mac: ThisMac,
    pub(super) of_cores: Option<By>,
    pub(super) of_memory: Option<By>,
}

impl Figures {
    pub(super) fn after(mac: ThisMac, before: Option<&Self>) -> Self {
        let holders: &[Held] = match &mac.load {
            Load::Read(overview) => &overview.holders,
            Load::NotYet | Load::Unread => &[],
        };
        let of_cores = leader(holders, before.and_then(|it| it.of_cores.as_ref()), cores);
        let of_memory = leader(
            holders,
            before.and_then(|it| it.of_memory.as_ref()),
            gigabytes,
        );
        Self {
            mac,
            of_cores,
            of_memory,
        }
    }
}

pub(super) fn cores(held: &Held) -> f64 {
    held.cores.unwrap_or_default()
}

pub(super) fn gigabytes(held: &Held) -> f64 {
    in_gigabytes(held.memory_bytes)
}

/// As macOS counts memory: a Mac of 64 GB reads 64.
#[expect(
    clippy::cast_precision_loss,
    reason = "no figure is finer than a tenth of a GB"
)]
pub(super) const fn in_gigabytes(bytes: u64) -> f64 {
    bytes as f64 / (1_u64 << 30) as f64
}

fn leader(holders: &[Held], before: Option<&By>, takes: fn(&Held) -> f64) -> Option<By> {
    let first = holders
        .iter()
        .max_by(|one, other| takes(one).total_cmp(&takes(other)))
        .filter(|first| takes(first) > 0.0)?;
    let named = holders.iter().find(|held| Some(&held.by) == before);
    let stays = named.filter(|named| takes(first) - takes(named) < LEADS_BY && takes(named) > 0.0);
    Some(stays.unwrap_or(first).by.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn held(pid: u32, cores: f64) -> Held {
        Held {
            by: By::Session(pid),
            cores: Some(cores),
            memory_bytes: 0,
        }
    }

    #[test]
    fn a_name_stays_until_another_leads_by_a_core() {
        let leads = |holders: &[Held], before: Option<u32>| {
            leader(holders, before.map(By::Session).as_ref(), cores)
        };
        let close = [held(1, 4.0), held(2, 4.9)];
        assert_eq!(leads(&close, None), Some(By::Session(2)));
        assert_eq!(leads(&close, Some(1)), Some(By::Session(1)));
        let clear = [held(1, 4.0), held(2, 5.1)];
        assert_eq!(leads(&clear, Some(1)), Some(By::Session(2)));
        assert_eq!(leads(&clear, Some(9)), Some(By::Session(2)), "it is gone");
        assert_eq!(leads(&[held(1, 0.0)], Some(1)), None, "it takes nothing");
        let ended = [held(1, 0.0), held(2, 0.5)];
        assert_eq!(leads(&ended, Some(1)), Some(By::Session(2)));
    }
}
