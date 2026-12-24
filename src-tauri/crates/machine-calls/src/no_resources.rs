//! A system on which Atlas does not measure what a process or the computer uses.

use crate::resources::{ComputerUse, Unmeasured, Usage};

pub(crate) const fn usage(_pid: u32) -> Option<Usage> {
    None
}

pub(crate) const fn listening_ports(_pid: u32) -> Option<Vec<u16>> {
    None
}

pub(crate) const fn arguments(_pid: u32, _block: &mut [u8]) -> Option<usize> {
    None
}

pub(crate) const fn computer() -> Result<ComputerUse, Unmeasured> {
    Err(Unmeasured::NoSource)
}
